import { isHttpError, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { databaseFor } from '$lib/server/database/context';
import { assertSameOrigin, requireUser, requirePracticeAssignmentManager } from '$lib/server/security/authorization';
import { repositoryErrorResponse } from '$lib/server/repositories/http-errors';

export const POST: RequestHandler = async event => {
  assertSameOrigin(event);
  const user = await requireUser(event, ['coach', 'admin']);
  try {
    const body = await event.request.json();
    if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 100 || body.ids.some((id: unknown) => typeof id !== 'string' || !id))
      return json({ error: 'Select between 1 and 100 assignments.' }, { status: 400 });
    const ids = [...new Set<string>(body.ids)];
    if (body.confirmation !== 'DELETE') return json({ error: 'Confirm permanent deletion.' }, { status: 400 });
    const results = body.results ?? 'keep';
    if (!['keep', 'delete'].includes(results)) return json({ error: 'Choose whether to keep or delete associated results.' }, { status: 400 });
    const db = databaseFor(event);
    const slots = ids.map((_, i) => `?${i + 1}`).join(',');
    const eligible = "(status='archived' OR cancelled_at IS NOT NULL)";
    const records = await db.all<{id:string;title:string;teamId:string;attemptCount:number}>(
      `SELECT id,title,team_id AS teamId,(SELECT COUNT(*) FROM attempts WHERE assignment_id=practice_assignments.id) AS attemptCount FROM practice_assignments WHERE id IN (${slots})`, ids);
    if (records.length !== ids.length) return json({ error: 'One or more assignments no longer exist. Refresh the list and try again.' }, { status: 409 });
    for (const teamId of new Set(records.map(record => record.teamId))) await requirePracticeAssignmentManager(event, teamId);
    const auditId = crypto.randomUUID();
    // The batch is atomic. A guarded audit insert authorizes the subsequent
    // deletes only when every selected assignment is still eligible.
    const commands = [{
      sql: `INSERT INTO audit_log(id,actor_user_id,action,entity_type,entity_id,before_json,after_json,created_at)
            SELECT ?1,?2,?3,?4,?5,?6,?7,?8
            WHERE (SELECT COUNT(*) FROM practice_assignments WHERE id IN (${ids.map((_, i) => `?${i + 9}`).join(',')}) AND ${eligible})=${ids.length}`,
      params: [auditId,user.id,'delete_permanently','assignments',ids.join(','),JSON.stringify(records),JSON.stringify({results,deletedAssignments:ids.length}),new Date().toISOString(),...ids]
    }];
    if (results === 'delete') commands.push({
      sql: `DELETE FROM attempts WHERE assignment_id IN (${slots}) AND EXISTS (SELECT 1 FROM audit_log WHERE id=?${ids.length + 1})`, params: [...ids,auditId]
    });
    commands.push({
      sql: `DELETE FROM practice_assignments WHERE id IN (${slots}) AND EXISTS (SELECT 1 FROM audit_log WHERE id=?${ids.length + 1})`, params: [...ids,auditId]
    });
    const executed = await db.batch(commands);
    if (!executed[0].changes) return json({ error: 'Only canceled or archived assignments can be deleted. Refresh the list and try again.' }, { status: 409 });
    return json({ ok: true, deleted: ids.length, results });
  } catch(error) { if (isHttpError(error)) throw error; return repositoryErrorResponse(error); }
};
