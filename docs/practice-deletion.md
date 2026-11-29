# Practice deletion

In Training → Practices, archive or cancel a published practice before deleting it. In History, open an archived or canceled practice’s three-dot menu and select **Delete practice…**. For multiple practices, select their checkboxes and use **Delete selected practices…** in the toolbar. The confirmation dialog offers:

- **Delete practice, keep results:** remove assignments, recipients, situation references, and assignment progress. Saved player attempts remain, with their assignment link cleared.
- **Delete practice and its results:** also delete attempts whose assignment ID matches the selected practices. Other assignments and free-practice results remain.

Both actions require confirmation and cannot be undone. Coaches can delete only practices in teams they are authorized to manage under the existing assignment-management permissions. Administrators retain access; regional directors retain their existing assignment-management scope. Unused draft deletion is unchanged.

The server checks each selected team's permissions and validates that every selected practice is still archived or canceled. The selected results policy, practice IDs, titles, team IDs, and pre-deletion attempt counts are recorded in the audit log. The audit insert and database deletions execute in one atomic batch. If any selected practice is ineligible, none are deleted.

No actual practices or results are deleted by implementing this feature. Browser verification and destructive data checks must use disposable assignments.
