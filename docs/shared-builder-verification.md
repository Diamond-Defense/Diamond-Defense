# Shared builder verification guide

Current consolidated baseline and final coach approvals: [Automatic movement baseline](automatic-movement-baseline.md). Historical entries below retain earlier verification/review states.

Phase 2 delivers a model baseline, reference fixtures, guarded runner and manual procedures. It does not implement later phases. Browser/API baseline has now passed (26/26); coach confirmed the five artwork/save manual checks.

## Commands (run from the repository root)

```sh
npm run verify:builder:phase1
npm run verify:builder:phase2
npm run verify:builder:phase4 -- --browser
```

Phase 1 prints the specification location; it does not automate coach approval. Phase 2 runs reference examples plus existing model regression tests. It starts no server/browser and writes a timestamped JSON report to an OS temporary directory; the exact path is printed. Keep a copy if needed long-term.

```sh
npm run verify:builder:phase2 -- --browser
```

This explicitly opts into Playwright and its managed local server. The existing harness deletes/recreates `.wrangler/test-state`, migrates/seeds the test D1 database, builds and starts a local Worker. It is separate from development `.wrangler/state`. BASE_URL must be unset; even localhost overrides are refused. Run without another test job using that test state. Existing seeded test accounts are isolated, and tests remain single-worker. Browser failures retain traces/screenshots in test-results. This browser baseline uses existing tests, which may expose outdated UI expectations; failures must be reported rather than silently changing expectations. No remote targets are supported.

`verify:builder:all` runs available checks but exits 2 (incomplete) while Phases 5–7 are pending. Phase 5–7 commands currently exit 2 without running tests, rather than claim success for unfinished work. Exit 1 means an executed check failed. Exit 0 means available checks for the selected implemented phase passed; it does not mean manual review or future capabilities passed.

Use `npm run check` for static validation and `npm run build` for production compilation. The toolkit does not replace release verification or the complete application suite.

## Coverage and known gaps

- R1–R5/R7 provide fresh current-model Boards. Checks cover validation, JSON round trip (not database storage), compilation without authored-state mutation, throw order, route endpoints, early movement and tag-up cues.
- R4/R5/R7 are Board-only building blocks; passing does not claim publication support or identical player playback.
- R6 explicitly skips with a reason. There is no-contact pitch/at-bat/outcome work outstanding.
- Existing tests cover adapter preservation, history, dependency rejection, repeated throws, curved routes, automatic running and legacy fallback.
- Automatic outcome-consistent timing, short Caught/Fielded text, new workflow and durable Situation drafts are not implemented by Phase 2. Drafts remain deferred.
- Approved SVG replaces the global CSS ball artwork, including builder and normal gameplay. Ball position, scaling, interaction and timing are unchanged. Fine seams may merge at the smallest size; check actual field size visually.
- Baseline failures are failures, not expected passes. Record original-checkout evidence before classifying any as pre-existing; none were observed in the selected model baseline.

## Phase 2 manual acceptance

No server/browser is started by the agent. Use your usual development/preview environment for visual review; use only disposable Boards. Do not publish into normal libraries for these checks.

### A. Verification utility
1. Run `npm run verify:builder:phase2`. Expect reference cases and the existing model baseline to pass, R6 to be explicitly pending, and Browser/API baseline to be “not run.”
2. Open the printed report.json. Expect separate check results, pending capabilities and manualReview “not run.”
3. Run `npm run verify:builder:phase6`. Expect NOT IMPLEMENTED and exit 2. No browser or server should start.
4. Optionally run the browser command above when ready. Expect fresh isolated test state; record failures and trace paths. This is additional verification, not a prerequisite for visually reviewing the SVG.

### B. Approved baseball in Coach Board
1. Open a disposable Board; add a batted ball using the existing controls. Expect off-white fill, near-black outline and red seams fully inside the outline; no old CSS seam overlays.
2. Preview the play. Expect the same ball throughout flight, pickup/catch and throws. Expect existing motion/possession behavior; new Caught/Fielded labels and corrected safe/out timing are not yet present.
3. Resize your window using supported sizes. Expect the ball to scale and remain visible against grass/dirt without clipping.
4. Edit/drag the ball destination where the current editor permits it. Expect unchanged interaction and the same artwork.

### C. Player experience
1. Open an existing published situation as a player or use the existing player-preview flow without publishing edits.
2. Observe the opening hit and available solution/throw playback. Expect the same ball design as Coach Board.
3. Check a ground ball and an airborne hit. Expect the existing bounce/scale behavior, with only artwork changed.
4. Return to the editor. Expect existing unsaved-change protection; no durable draft-saving promise.

### D. Saving preservation smoke check
1. Save a disposable private Board with a simple hit/throw.
2. Reopen it. Expect the same routes, sequence and new artwork. Phase 2 does not alter save semantics.
3. If you changed any unpublished Situation, discard intentionally or retain the open session; do not assume it is durably saved.
4. Remove only disposable test Boards if desired using existing library controls. No cleanup is needed for pure model checks; temporary reports may be deleted after review.

Record: command/result, environment, reference play, action, expected/actual behavior and screenshot if visual. Coach sign-off: five requested artwork/save checks confirmed. Browser baseline subsequently passed all 26 tests.

## Remaining manual guides

Phase 3: implemented; detailed procedures and importable fixture are in shared-builder-phase3-manual.md. Coach review pending.
Phase 4: implemented; brief visual review in shared-builder-phase4-manual.md.
Phase 5: basic create/update workflow and overflow/accessibility.
Phase 6: pre-pitch and steal publication/player assessment in test libraries.
Phase 7: unfamiliar-coach tasks, compatibility and release approval.

Detailed numbered procedures will be written with each implementation; these future checks have not passed yet.

## Recorded baseline result

After correcting obsolete test navigation, explicitly constructing legacy fixtures and fixing player-preview return routing, the guarded Phase 2 command passed: 56 model checks, 26 browser/API tests, R6 explicitly pending. Runtime fix: Return to editor now reaches /coach-board?edit=1 instead of redirecting to the library. No publication rules or data-preservation assertions were relaxed. Existing build chunk-size and devalue side-effect warnings remain non-failing.

Optional manual spot-check of the fix: edit a disposable Situation without publishing, choose Review → Preview as player, then Return to editor. Expect the edited title and Review & publish stage to be restored; the published record should remain unchanged. Unpublished edits are still not durably saved. No repeat of the five accepted ball checks is necessary.

## Phase 3 cumulative verification

`npm run verify:builder:phase3 -- --browser` passed 70 model checks and all 30 browser/API tests (26 baseline + four edit-preservation journeys). R6 remains explicitly pending. Phase 3 provides clone-based edit reviews, cancellation, cue/reference repair, preserved geometry/target metadata and atomic undo. Use shared-builder-phase3-manual.md for coach sign-off; no remote data or published libraries need modification.

## Phase 4 cumulative verification

`npm run verify:builder:phase4 -- --browser` runs 89 passing model checks (plus the explicitly pending R6 training-publication case) and 36 browser/API journeys. Coverage includes concurrent running/fielding, multiple runner outcomes and repeated throws, timing bounds/conflicts, unchanged stored geometry and duration preferences, explicit legacy upgrade/undo, no-contact private Board round trips, builder/presentation labels, actual player opening/solution playback, resize persistence and return to the unpublished draft. The harness builds production and uses isolated `.wrangler/test-state`; no remote libraries are changed. Final run passed all 89 model checks and 36 browser/API tests; Svelte check found zero errors/warnings. Production compilation succeeded with the existing non-failing bundle warnings.

Use shared-builder-phase4-manual.md for just two visual previews; no additional command is required from the coach. Phase 5 owns left-menu/workflow simplification. Phase 6 owns expanded training authoring/publication; Phase 7 owns coach acceptance/release checks.

## Phase 4 coach-feedback corrections

The coach recording exposed a fielding cue following the ball from SS toward 2B and lingering during player positioning, plus an uncontested first-to-third run trailing the final throw. Reception labels now anchor to the original fielder and end at first release; opening/positioning views suppress them. Uncontested advances use bounded runtime pacing toward the last main receipt plus one teaching-clock second, preserving custom routes and saved timing. Two added model regressions cover reception scope and the recorded sample; the cutoff regression now explicitly verifies an unrelated receipt is not treated as a safe/out race. The player browser journey asserts no outcome label during positioning or after resize. Final follow-up results: all 91 model checks passed (R6 publication remains explicitly pending), all 36 browser/API tests passed, and Svelte check found zero errors/warnings. The browser harness production build passed. An older reception test used an instantaneous release; it now supplies an explicit gather interval and additionally asserts absence at release/relay receipt. A first browser attempt was interrupted after concurrent static generation produced mismatched build artifacts; a fresh build passed. No remote data changed.

## Coach-directed second-base hold example

The revised Phase 4 example uses SS → 1B with the batter out and the starting-first runner safe at third. Its contact route ends at second; a separate advance begins on throw_started:1. Tests assert arrival before release, an exact held position at second, departure on release, a short finishing interval, and unchanged input data. Occupied-second display separation uses the infield side. Existing imported copies are unchanged; import the revised fixture.

Verification: all 92 cumulative model checks passed, Svelte check reported zero errors/warnings, and 36 existing browser journeys passed. The new browser journey initially failed because Replay resets to paused; after explicitly pressing Preview it passed separately, covering both the hold and the departure. All 37 browser journeys therefore passed across the full and focused runs; product code was unchanged between them. Production build passed. Phase 5 remains next.

## Six review Boards before Phase 5

`docs/examples/phase4-review/` contains six portable JSON Boards and a brief README. The ZIP bundle is `docs/examples/phase4-review-boards.zip`. These replace ad hoc tuning of a single example with separate routine-groundout, lead-runner read, double-play, cutoff, catch/tag-up and no-contact steal references. Board 02 deliberately has the runner near, rather than already stopped at, second at pickup. Board 06 is a private prototype; explicit pitch/at-bat editing and training publication remain incomplete.

Added six scenario model checks in scripts/builder-review-boards.test.mjs and six actual import/preview/edit/private-save/export browser journeys in tests/builder-review-boards.spec.js to cumulative Phase 4 verification. Final command `npm run verify:builder:phase4 -- --browser` passed all 101 model checks and 43 browser/API journeys, with R6 expanded publication explicitly pending. Production build passed in isolated test state. No application runtime changed for this review pack. Coach review remains pending and starts with Boards 01 and 02; no command is required from the coach.

## Automatic-duration stress set 07–14

The coach approved the original six Boards’ speed/timing/flow. Those files remain unchanged. Added six valid stress plays and two expected-conflict examples under docs/examples/timing-stress, bundled in timing-stress-review-boards.zip with separate valid-plays and expected-conflicts folders. Every movement omits durationMs; no automatic-timing runtime behavior was changed to make these pass.

Cumulative Phase 4 model verification passed all 109 checks, with expanded no-contact publication still explicitly pending. The eight new browser journeys passed, exercising import, automatic preview for valid plays, conflict alerts for negative cases, private saving and export preservation. Production build passed. The entire earlier browser baseline was not repeated for this data/test-only addition; its 43 journeys previously passed. New tests are included in future cumulative browser verification (51 journeys).

Known finding: the impossible safe-after-receipt cue remains importable but the current solver can stretch its preview to roughly 35 seconds. Review its warning/repair workflow instead of watching the unresolved animation. Circular dependencies are not included as user-editable imports because they are rejected before opening. These negative examples are not approved timing behavior or publication-ready Situations. Start coach review with 07–08.

## Timing 09 common-pace correction and coach feedback

Coach observed the two lead runners in 09 moving more slowly than the batter. After outcome reconciliation, simultaneous automatic safe advances over the same base count now share the fastest resolved pace, without altering routes or stored timing. In 09 lead travel falls from about 6.85 to 5.44 seconds. Compared before/after compiler output: all six approved baseline Boards retain identical track starts/durations, throws and total duration; 07–08 total timings also remain identical. Added a regression for the common pace and retained safe margin.

Final verification: all 110 model checks and all 51 browser/API journeys passed; Svelte check found zero errors/warnings, production build passed in isolated test state, and diff whitespace check passed. No remote records changed.

Coach feedback: 07 approved; 08 accepted unchanged as an artificial stress test; 09 requires re-review after this fix; 10 purpose explained as chained coverage/backup sequencing, not a standard defense, with no coaching approval inferred; 11 approved with only the lead runner out at second and batter safe at first (final return to second adds no out); 12 approved; 13–14 accepted for their expected conflict warnings, not as valid completed plays.

Final coach sign-off: Timing 09 corrected pace approved; Timing 10 approved as a stress example. Together with earlier approvals, the six basic reference Boards and all stress checks 07–14 are reviewed. 13–14 approval concerns expected warnings, not successful playback of contradictory instructions. See automatic-movement-baseline.md for current scope and limitations.

## Phase 5 — desktop workflow

Run `npm run verify:builder:phase5 -- --browser` for the cumulative 110 model checks and 55 browser/API journeys. Four new workflows cover guided private creation, task editing and pinned context, navigation/export/timing preservation, advanced duration/undo, and desktop keyboard selection. The retired phone authoring test now checks the explicitly required unsupported-screen boundary; it no longer claims phone support.

Final results (2026-12-01): all 110 model checks passed, R6 expanded training publication remains pending. The cumulative browser run passed 54 journeys; its new creation test used getByLabel for a select whose label included option text. Corrected it to the established exact combobox role/name selector, preserving every creation/data assertion; that journey passed separately with identical application code. Thus all 55 journeys passed across those runs. Svelte check found zero errors/warnings; production builds succeeded and diff whitespace checks passed. Five existing workflow-helper tests also passed.

The isolated server freezes `.svelte-kit` output into a temporary snapshot with dependency resolution and its own local config, retaining `.wrangler/test-state`. This prevents unrelated live development rebuilds from deleting modules/assets during browser verification. Production/remote data and `.wrangler/state` are not reset.

Use shared-builder-phase5-manual.md for two short coach tasks. Coach acceptance is pending; Phase 6 expanded training and Phase 7 release checks are not verified by Phase 5.

## Phase 6 — expanded training

`npm run verify:builder:phase6 -- --browser` runs cumulative reference/model tests and 60 isolated browser/API journeys. R6 is executable, not skipped. Results: 121 model checks passed (ten Phase 6 checks), all 60 cumulative browser journeys passed, and the final five expanded-training journeys passed separately after the last display/validation refinements. Svelte check reported zero errors/warnings, production builds passed, and diff whitespace checks passed.

New checks cover at-bat outcomes, safe/out arrival demonstration, preserved pre-pitch and pitch cues, no fabricated contact/fielding label, automatic no-contact running, positioning-only assessment, optional secondary sequences, edit dependencies, API negative cases, authoring→conversion without publication, real player opening/Watch Solution/return, and migration preservation of current/history outcome rows and foreign keys. Server permissions/revisions remain covered by the cumulative baseline.

Migration 0053 expands constrained outcome values; it was applied only to local development after isolated testing. No reset/reseed or remote mutation occurred. Production deployment will require applying the migration before publishing no-contact records; deployment is not part of this phase. Unpublished Situation drafts remain non-durable.

Coach review: shared-builder-phase6-manual.md, using two portable examples. Phase 7 acceptance/release remains unimplemented.

## End-only token spacing

Updated shared rendering to retain exact chip coordinates while a full play runs, then hold 250 ms and separate overlapping chips over 200 ms. Replay resets spacing and positions together. Model tests cover exact coordinates through movement/hold, unchanged serialized Board data, collision-only final offsets, pause/seek/restart and reduced motion. Browser tests check exact rendered coordinates before settlement and direct Replay reset in builder and presentation. Player full-solution completion now waits for all actors instead of ending before a trailing movement.

Verification: 124 cumulative model checks passed; 61 browser journeys passed in the cumulative run, and the final hold/release journey passed separately after replacing its obsolete mid-play spacing assertions with exact authored-coordinate assertions. All 62 journeys therefore passed with identical application code. Static checks reported zero errors/warnings, production build passed, and whitespace check passed. No Board/Situation JSON, database records, paths or action timing changed. Manual spot-check: refresh and Replay the existing steal Board; SS should remain planted when his route ends, then separate only after all play actions finish.

## Lucide runner outcome badges

Added four model regressions and six browser journeys covering safe/out cue boundaries, airborne batter outs, no badges on holds/at-bat, suppression for contradictory timing, no mutation, exact Lucide Check/X SVGs, Safe/Out tooltip/accessibility labels, attachment through final spacing, and Replay/reset cleanup. Actual player opening and solution checks assert badge persistence for safe/out steals; two new contact-opening checks cover the legacy renderer. Retired chips remain available in the final view to carry their X. No-contact opening no longer also starts legacy runner animations.

Verification: all 128 cumulative model checks passed; 66 cumulative browser journeys passed before the final legacy-player refinements, followed by all 11 focused outcome/training journeys (including the two new contact cases) on final application code. This covers all 68 distinct journeys. Static checks reported zero errors/warnings, production builds passed, and the builder badge screenshot was visually inspected. Saved plays, routes, scoring and database schemas are unchanged.

## Preview field-click protection

Fixed implicit field editing that could stop/reset a Board preview when a defender was clicked. Playing, paused and completed frames are read-only: pointer/keyboard token handlers, ball placement and drag entry ignore preview clicks. Pointer cancellation without an active drag no longer clears the frame. Cursors and accessibility-disabled state reflect read-only preview; badge hover tooltips remain active. Explicit sidebar action selection still exits preview for editing.

Verification: all 15 relevant desktop browser journeys passed (new running/paused/completed preview regression, existing edit preservation/navigation, and Lucide badge/replay/player journeys). The new test uses actual mouse clicks plus keyboard and cancellation events, verifies stable paused/final positions and unchanged exported paths/throws, then explicitly reopens a movement editor. Static check found zero errors/warnings, production build passed and whitespace checks passed. No Board data updates or action-timing changes. This regression is included in cumulative Phase 5/6 browser commands.
