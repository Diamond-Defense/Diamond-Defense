# Automatic movement baseline

Status: coach-approved reference set before Phase 5. Updated 2026-11-30.

This is the current baseline index. It consolidates the playback contract, source defaults, automated checks and coach reviews. It is an app teaching-playback convention, not a measured model of real baseball athlete speeds, and not a guarantee for every possible authored combination.

## Approved reference coverage

| Set | Coverage | Review result |
| --- | --- | --- |
| [Boards 01–06](examples/phase4-review/README.md) | Routine groundout; lead runner near second; double play; RF cutoff; catch/tag-up; pre-pitch adjustment/steal | All approved for speed, timing and flow. Some movements contain authored durations; these are playback references, not evidence that every route used an automatic duration. |
| [07](examples/timing-stress/07-long-outfield-route.board.json) | Longer RF approach and cutoff | Approved |
| [08](examples/timing-stress/08-connected-approach.board.json) | Three connected SS approach segments | Accepted unchanged as an artificial stress test, not a standard coaching route |
| [09](examples/timing-stress/09-simultaneous-runners.board.json) | Three runners advancing two bases together | Approved after common-pace correction |
| [10](examples/timing-stress/10-connected-backup.board.json) | Coverage followed by two connected backup segments | Approved as a technical stress example |
| [11](examples/timing-stress/11-repeated-receivers.board.json) | SS → 2B → 1B → 2B | Approved: only lead runner out; batter safe; return throw adds no out |
| [12](examples/timing-stress/12-two-tagging-runners.board.json) | Long catch route and two tag-ups | Approved |
| [13–14](examples/timing-stress/README.md) | Impossible safe start cue; custom route misses destination | Expected warnings accepted. The conflicting animations themselves are not approved valid plays. |

Every movement in stress Boards 07–14 omits `durationMs` and therefore exercises the current defaults. Their start cues and routes are still authored. Original review JSON files are preserved; the 09 correction was shared playback code, not a hand-tuned JSON replacement.

## Implemented automatic rules

1. **Travel follows route length.** Measure the entire polyline, including bends. A saved duration is an authored preference; otherwise derive an initial duration automatically.
2. **Start follows a baseball event.** Supported anchors include pre-pitch, pitch start/receipt, contact, pickup, prior movement and numbered throw release/receipt. Navigation steps group actions and do not serialize independent actors.
3. **Connected routes remain connected.** A later segment cannot start before the same actor's preceding segment ends. Explicit cues can cause a hold; slow travel should not be used to represent a wait.
4. **Possession and readiness remain causal.** The compiler resolves pickup, connected movement and throw dependencies. Speed correction cannot make a throw happen before the ball is available.
5. **Coach-selected safe/out is authoritative.** Reconcile runner duration, flight and gather against the relevant receipt near the destination. Safe arrives before receipt; out approaches after receipt. Do not calculate an outcome from a race or simulate a tag.
6. **Comparable automatic runners share pace.** Following outcome reconciliation, automatic safe advances from the same resolved cue/time over the same number of bases share their fastest resolved pace, subject to existing bounds. Only slower actors are accelerated. Different cues/base counts form separate groups; out, hold and custom routes are excluded from this grouping.
7. **Uncontested running should not trail excessively.** Eligible advances are accelerated toward the last main throw's receipt plus about one visible second, within bounds. An unrelated cutoff is not treated as a throw contesting the runner's destination. Explicit throw-triggered later movement retains its sequencing.
8. **Preserve the authored play.** Runtime corrections do not rewrite route geometry, throw participants/order, outcomes or stored timing preferences. Impossible dependencies or missing arrival geometry produce a specific warning rather than an invented outcome.

## Current numerical defaults

These describe the implemented code, not newly proposed timing values. At normal teaching speed, 250 native milliseconds equals one visible second (`TEACHING_PLAYBACK_RATE = 0.25`). Route length L uses the field's native drawing coordinates, not feet.

| Component | Initial/default behavior |
| --- | --- |
| Drawn movement without an explicit duration | `clamp(1.5 × L, 500, 2400)` native ms; zero-length path is zero. This is 2–9.6 visible seconds before dependency/outcome corrections. |
| Generated automatic running | `max(500, 1.5 × L)` native ms, then outcome, uncontested-advance and comparable-runner corrections as applicable. It does not use the drawn-movement 2400-ms initial cap. |
| Pitch delivery | 500 native ms (2 visible seconds) unless authored `delivery.durationMs` overrides it. |
| Throw flight | Distance interpolation: roughly 0.3–2.2 visible seconds before outcome corrections. |
| First ground-pickup gather | 0.36 visible seconds by default. |
| Other throw transfers | 0.28 visible seconds by default. |
| Safe/out separation | 125 native ms: 0.5 visible seconds at normal speed. |
| Eligible uncontested finishing allowance | 250 native ms: approximately one visible second after the last main receipt. |

A landing bounce, pickup readiness, receiver movement and other dependencies can affect the resolved times. The formulas are starting values; they do not assign a single fixed duration to every movement. Current source does not contain separately calibrated real-world speed profiles for different player roles.

## Verified preservation and checks

The 09 common-pace correction reduced lead-runner travel from about 6.85 to 5.44 visible seconds, with the batter about 5.35 seconds over a slightly shorter route. The six approved baseline Boards retained identical compiled track starts/durations, throws and total duration; 07–08 timing also stayed unchanged.

Latest implementation verification: **110 model checks and 51 browser/API journeys passed**, production build passed, and Svelte check found zero errors/warnings. Subsequent 09/10 approvals were coach review updates, not runtime changes. No tests were repeated for this documentation-only consolidation.

Run `npm run verify:builder:phase4` for cumulative model checks. Add `-- --browser` for the isolated browser/API suite. Coach approval is recorded separately and is never inferred from a green test.

## Limits and remaining work

- Passing the reference set does not establish correct timing for every possible combination or an unlimited number of segments. Current model/editor limits still apply.
- A separate minimum per drawn segment can affect overall pace when a route is split into many short pieces. Board 08 is an accepted stress example, not proof that arbitrary segmentation is perfectly normalized.
- Conflict Board 13 can still stretch its unresolved preview to roughly 35 seconds. Its warning was accepted; that long conflicting playback is not an approved default or a resolved defect.
- Legacy plays retain legacy timing until explicitly upgraded to `events-v1`.
- Private no-contact Board playback is covered, but complete pitch/at-bat editing and expanded Situation publication remain Phase 6 work.
- Phase 5 should expose automatic duration clearly, keep manual duration advanced, and explain cue/route conflicts. Those UX changes are planned, not already implemented by this document.

## Supporting references

- [Playback contract](shared-builder-playback-contract.md)
- [Verification results and commands](shared-builder-verification.md)
- [Seven-phase plan](shared-builder-plan.md)
- Source: `src/lib/plays/animation.js`, `outcome-timing.js`, `timing.js`, and `segments.js`
- Tests: `scripts/builder-playback.test.mjs`, `builder-review-boards.test.mjs`, `builder-timing-stress.test.mjs`, and corresponding browser journeys

## Final diagram spacing (2026-12-01)

Player chips stay on exact saved/model coordinates throughout animated playback, including at shared bases. Full-play views hold for 250 ms after the final action, then separate overlapping chips over 200 ms using display-only offsets. Replay resets directly to native starts. This replaces proximity-based separation during movement; no example JSON or saved Board requires updating. Authored extra movements remain unchanged.
