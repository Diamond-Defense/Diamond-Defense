# Phase 3 — Brief coach review

Only the three checks below are requested. Detailed dependency, persistence, target, automatic-running and undo/redo combinations are covered by automated tests; you do not need to reproduce them all.

## Start with the corrected sample

Open Coach Board → Import Board and select `docs/examples/phase3-safe-editing.board.json`.

The corrected title includes “base-path example.” Use the newly imported copy: an earlier saved copy retains its earlier custom route. This example sends the runner from first through second to third; the batter runs to first. The earlier sample incorrectly ended the custom runner route at an arbitrary infield point. This correction changes sample data, not authored routes in other Boards or the playback engine.

## Three short checks

1. **Preview the sample.** Expect the runner to take a small lead, then pass second and finish at third. The batter finishes at first. Does the route look understandable? Timing/safe-out corrections are still Phase 4 work.
2. **Cancel one edit.** Stop playback. Open Build the play → Cover → step options (⋯) → Delete Step. Read the explanation, then Cancel edit. Expect Cover and its movement still present. Is the explanation clear?
3. **Apply and undo one edit.** Repeat Delete Step, leave Move all actions selected and choose Contact. Apply edit, then Undo. Expect Cover to return with its original movement. Does the result match what you expected?

That is sufficient manual review for this phase. No Situation publication, complex runner settings, scoring-target configuration or further commands are needed. You can discard the imported sample afterward, or save it as a disposable private Board.

If something differs, report the check number and what happened. Manual sign-off: pending.

## Automated verification reference

`npm run verify:builder:phase3` runs cumulative model checks. Adding `-- --browser` includes the isolated browser/API tests. These were already run by the agent: 70 model checks and 30 browser/API tests passed before the sample correction; the sample's corrected base waypoints are now explicitly checked by the model regression.
