import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { databaseFor } from '$lib/server/database/context';
import { requirePracticeAssignmentManager } from '$lib/server/security/authorization';
import { parseAttemptReportFilters } from '$lib/server/results/reporting';
import { SqliteAttemptRepository } from '$lib/server/repositories/attempts';

export const GET: RequestHandler = async event => {
  await requirePracticeAssignmentManager(event,event.params.teamId);
  const filters=parseAttemptReportFilters(event.url.searchParams);
  const latestPerPlayer=!filters.playerId && event.url.searchParams.get('view')!=='all';
  const ids=await new SqliteAttemptRepository(databaseFor(event)).selectableReportAttemptIds(event.params.teamId,filters,latestPerPlayer);
  return json({ids,total:ids.length},{headers:{'Cache-Control':'private, no-store'}});
};
