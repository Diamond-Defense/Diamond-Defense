import { isHttpError, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { databaseFor } from '$lib/server/database/context';
import { assertSameOrigin, requirePracticeAssignmentManager, requireUser } from '$lib/server/security/authorization';
import { repositoryErrorResponse } from '$lib/server/repositories/http-errors';

export const POST: RequestHandler = async event => {
  assertSameOrigin(event);
  const user = await requireUser(event, ['coach', 'admin']);
  try {
    const body = await event.request.json();
    if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 100000 || body.ids.some((id: unknown) => typeof id !== 'string' || !id))
      return json({ error: 'Select between 1 and 100,000 attempts.' }, { status: 400 });
    if (body.confirmation !== 'DELETE') return json({ error: 'Confirm permanent deletion.' }, { status: 400 });
    const ids = [...new Set<string>(body.ids)];
    const selection = JSON.stringify(ids);
    const slots = 'SELECT value FROM json_each(?1)';
    const db = databaseFor(event);
    const records = await db.all<{id:string;teamId:string;assignmentId:string|null;playerId:string;situationKey:string;lifecycleStatus:string}>(
      `SELECT id,team_id AS teamId,assignment_id AS assignmentId,player_id AS playerId,situation_key AS situationKey,lifecycle_status AS lifecycleStatus FROM attempts WHERE id IN (${slots})`, [selection]);
    if (records.length !== ids.length) return json({ error: 'Some attempts no longer exist. Refresh Attempt history.' }, { status: 409 });
    for (const teamId of new Set(records.map(record => record.teamId))) await requirePracticeAssignmentManager(event, teamId);
    if (records.some(record => record.lifecycleStatus === 'incomplete')) return json({ error: 'In-progress attempts cannot be deleted. Refresh Attempt history after they finish.' }, { status: 409 });
    const auditId = crypto.randomUUID(), now = new Date().toISOString();
    const affected = JSON.stringify(records.filter(record => record.assignmentId));
    const audit = 'EXISTS (SELECT 1 FROM audit_log WHERE id=?2)';
    const tuple = `EXISTS (SELECT 1 FROM json_each(?1) r WHERE json_extract(r.value,'$.assignmentId')=ap.assignment_id AND json_extract(r.value,'$.playerId')=ap.player_id AND json_extract(r.value,'$.situationKey')=ap.situation_key)`;
    const related = 'a.assignment_id=ap.assignment_id AND a.player_id=ap.player_id AND a.situation_key=ap.situation_key';
    // Normal abandoned attempts also complete one assigned run in the existing
    // workflow. Coach-ended incomplete runs do not count toward completion.
    const qualifying = `${related} AND a.lifecycle_status IN ('completed','abandoned') AND COALESCE(a.abandon_reason,'') NOT IN ('assignment_archived','assignment_cancelled')`;
    const done = `EXISTS (SELECT 1 FROM attempts a WHERE ${qualifying})`;
    const recipient = `EXISTS (SELECT 1 FROM json_each(?1) r WHERE json_extract(r.value,'$.assignmentId')=ar.assignment_id AND json_extract(r.value,'$.playerId')=ar.player_id)`;
    const remaining = "EXISTS (SELECT 1 FROM assignment_progress ap WHERE ap.assignment_id=ar.assignment_id AND ap.player_id=ar.player_id AND ap.progress_status<>'completed')";
    const allComplete = "NOT EXISTS (SELECT 1 FROM assignment_recipients ar WHERE ar.assignment_id=pa.id AND ar.withdrawn_at IS NULL AND ar.status<>'completed')";
    const executed = await db.batch([
      {
        sql: `INSERT INTO audit_log(id,actor_user_id,action,entity_type,entity_id,before_json,after_json,created_at)
              SELECT ?1,?2,'delete_permanently','attempts',?3,?4,?5,?6
              WHERE (SELECT COUNT(*) FROM attempts WHERE id IN (SELECT value FROM json_each(?7)) AND lifecycle_status<>'incomplete')=${ids.length}`,
        params: [auditId,user.id,ids.join(','),JSON.stringify(records),JSON.stringify({deletedAttempts:ids.length,progressPolicy:'recalculate',inactivePracticesRemainInactive:true}),now,selection]
      },
      { sql: `DELETE FROM attempts WHERE id IN (${slots}) AND EXISTS (SELECT 1 FROM audit_log WHERE id=?2)`, params: [selection,auditId] },
      {
        sql: `UPDATE assignment_progress AS ap SET
          completed_repetitions=CASE WHEN ${done} THEN 1 ELSE 0 END,
          passed_repetitions=CASE WHEN EXISTS (SELECT 1 FROM attempts a WHERE ${qualifying} AND a.outcome='passed') THEN 1 ELSE 0 END,
          progress_status=CASE WHEN ${done} THEN 'completed' WHEN EXISTS (SELECT 1 FROM attempts a WHERE ${related}) THEN 'incomplete' ELSE 'not_started' END,
          started_at=(SELECT MIN(COALESCE(a.started_at,a.created_at)) FROM attempts a WHERE ${related}),
          completed_at=(SELECT MAX(COALESCE(a.completed_at,a.created_at)) FROM attempts a WHERE ${qualifying}),
          last_attempt_id=(SELECT a.id FROM attempts a WHERE ${related} ORDER BY COALESCE(a.completed_at,a.started_at,a.created_at) DESC,a.id DESC LIMIT 1),
          attempt_run_id=(SELECT a.run_id FROM attempts a WHERE ${related} ORDER BY COALESCE(a.completed_at,a.started_at,a.created_at) DESC,a.id DESC LIMIT 1),
          updated_at=?3 WHERE ${tuple} AND ${audit}`,
        params: [affected,auditId,now]
      },
      {
        sql: `UPDATE assignment_recipients AS ar SET
          status=CASE WHEN NOT ${remaining} THEN 'completed' WHEN EXISTS (SELECT 1 FROM assignment_progress ap WHERE ap.assignment_id=ar.assignment_id AND ap.player_id=ar.player_id AND ap.started_at IS NOT NULL) THEN 'in_progress' ELSE 'assigned' END,
          started_at=(SELECT MIN(ap.started_at) FROM assignment_progress ap WHERE ap.assignment_id=ar.assignment_id AND ap.player_id=ar.player_id),
          completed_at=CASE WHEN NOT ${remaining} THEN (SELECT MAX(ap.completed_at) FROM assignment_progress ap WHERE ap.assignment_id=ar.assignment_id AND ap.player_id=ar.player_id) ELSE NULL END,
          lock_active=CASE WHEN NOT ${remaining} OR withdrawn_at IS NOT NULL OR EXISTS (SELECT 1 FROM practice_assignments pa WHERE pa.id=ar.assignment_id AND (pa.status='archived' OR pa.closed_at IS NOT NULL OR pa.cancelled_at IS NOT NULL)) THEN 0 ELSE lock_active END,
          released_at=CASE WHEN ${remaining} AND EXISTS (SELECT 1 FROM practice_assignments pa WHERE pa.id=ar.assignment_id AND pa.status<>'archived' AND pa.closed_at IS NULL AND pa.cancelled_at IS NULL) THEN NULL ELSE released_at END
          WHERE ${recipient} AND ${audit}`,
        params: [affected,auditId]
      },
      {
        sql: `UPDATE practice_assignments AS pa SET
          status=CASE WHEN status IN ('active','completed') AND closed_at IS NULL AND cancelled_at IS NULL THEN CASE WHEN ${allComplete} THEN 'completed' ELSE 'active' END ELSE status END,
          archived_from_status=CASE WHEN status='archived' THEN CASE WHEN ${allComplete} THEN 'completed' ELSE 'active' END ELSE archived_from_status END,
          completed_at=CASE WHEN ${allComplete} THEN (SELECT MAX(ar.completed_at) FROM assignment_recipients ar WHERE ar.assignment_id=pa.id AND ar.withdrawn_at IS NULL) ELSE NULL END,
          updated_at=?3 WHERE EXISTS (SELECT 1 FROM json_each(?1) r WHERE json_extract(r.value,'$.assignmentId')=pa.id) AND ${audit}`,
        params: [affected,auditId,now]
      }
    ]);
    if (!executed[0].changes) return json({ error: 'Attempts changed. Refresh Attempt history and review your selection again.' }, { status: 409 });
    return json({ ok:true,deleted:ids.length,progressRecalculated:true });
  } catch (error) { if (isHttpError(error)) throw error; return repositoryErrorResponse(error); }
};
