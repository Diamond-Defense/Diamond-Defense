# Deleting selected attempts

Training → Attempt history allows assignment managers to select individual attempts or all eligible attempts on the current page and choose **Delete selected attempts…**. The situation name still opens review; clicking the row background toggles selection. In-progress attempts cannot be selected or deleted. Use **Select all matching attempts across all pages** to capture all eligible results in the current report view and filters. The count shows the full selection, which is retained while paging. Changing the team, account, view, or filters clears it. Individual rows may be deselected, and Clear selection removes the entire selection. New attempts arriving after the selection are not added automatically. The ordinary header checkbox still selects only the current page.

The server checks existing practice-management permissions for every selected attempt's team. Players and staff without management permission cannot delete results. Administrators retain access. Deletion is permanent and requires explicit confirmation.

## Progress policy

Deletion rebuilds affected player/situation progress from remaining attempts, following the existing one-run completion rule. Completed attempts and normal abandoned attempts count as finalized runs; incomplete runs ended by a coach archiving or canceling a practice do not qualify. Passed counts are based on remaining passed runs. Last-attempt references and one-run claims are updated, or cleared when no attempt remains.

If no qualifying result remains, the situation becomes pending again. Recipient completion and practice completion are recalculated. A previously completed practice can return to active if it was not closed, canceled, or archived. Existing active locks are preserved where applicable; no new competing player lock is created. Players may need to start/continue the practice again from Assignments.

Closed, canceled, archived practices and withdrawn recipients remain outside player queues. Their displayed progress is corrected without reactivating them. Other players' and other situations' progress is unchanged.

Audit logging, deletion, and progress recalculation execute in a single database batch. A changed or in-progress selection fails without partial deletion. The audit stores selected attempt IDs, players, teams, assignment references, and the recalculation policy. Current reports are reloaded after success.

No migration is required. Implementation does not delete any actual results; manual verification should use disposable data.
