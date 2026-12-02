# Shared builder overhaul: contract and verification plan

Current consolidated baseline and final coach approvals: [Automatic movement baseline](automatic-movement-baseline.md). Historical entries below retain earlier verification/review states.

Status: Phases 1–4 delivered; all six reference Boards and timing stress examples reviewed. Phase 5 navigation/editing delivered. Phase 6 expanded training is implemented and verified; coach review is pending.
Date: 2026-11-30. This document describes the new seven-phase overhaul, not the historical Phase 01/02/03 animation milestones.

## Scope and implementation phases

One builder serves private Coach Boards and published training Situations. Common plays use a short guided path; optional events and advanced timing reveal detail as needed. Saving purpose changes completeness requirements, not the meaning of an action. Existing records must remain readable without automatic rewriting.

| Phase | Deliverable | Status |
| --- | --- | --- |
| 1 | Play contract and reference examples | Complete |
| 2 | Verification toolkit and baseline | Complete: model/browser checks passed; coach visual review confirmed |
| 3 | Safe editing and preservation | Implemented; automated checks passed; coach manual review pending |
| 4 | Shared events and playback | Complete: reference Boards and timing stress set reviewed |
| 5 | Simplified shared builder | Complete |
| 6 | Expanded training support | Implemented; automated checks passed; coach review pending |
| 7 | Coach acceptance and release checks | Remaining |

## Contract: intended behavior

These are semantic requirements, not a new persisted schema. Phase 4 must choose versioning/adapters after Phase 2 establishes the baseline. Preserve supported legacy behavior explicitly; do not silently reinterpret existing timing.

- Starting state: nine defenders, batter and occupied-base runners, outs, positions, and initial ball possession. Actors retain identity throughout a play; a runner starting at first remains that actor after reaching second. Roster identity is outside this overhaul.
- Event: a meaningful cue, such as delivery start, pitch receipt, contact, catch/pickup, or throw release/receipt. Names and navigation groups alone must not create events or timing barriers.
- Action: movement or ball transfer with a start cue and completion. Actors may act concurrently. An actor's next movement begins from its preceding endpoint; later events inherit positions and possession. Intentionally sequential groups must be explicit.
- Triggers: preserve existing cues, including previous movement, contact, fielding, and numbered throw cues. Stable references are required when actions are inserted/deleted. A general trigger for another actor's break/arrival is proposed, not already supported; add only if required by reference examples. Phase 4 must define how a break is recognized, not infer it from arbitrary geometry.
- Ball: delivery and receipt must work without contact. A physical sequence has coherent possession and one active ball; disconnected assessment stages need explicit boundaries, not an implied teleport. One batted ball remains sufficient for this scope; multiple pitches, counts, walks, strikeouts, wild pitches and passed balls are deferred.
- Running: distinguish automatic suggested running from custom running. Preserve early routes when transitioning to automatic running at contact. Explain when custom running replaces suggestions. A no-contact play can leave the batter at bat; never invent a batter out or advancement to satisfy a schema.
- Outcome: explicit final baseball state, separate from demonstration geometry. Preserve outs, out order/type, tag-up and force validation. Do not infer safe/out solely from animation arrival times. Steals need a structured runner result with the batter remaining at bat.
- Assessment: defenders' positions and primary then optional secondary throw order. Targets can use a saved point, final movement endpoint, or selected intermediate endpoint. Resolve links consistently. This is not continuous timing assessment; batter/runner timing scoring is deferred. Coaches explicitly select the assessed moment and participating defenders.
- Playback: full-play previews must agree across authoring and player solution consumers. Deliberately partial previews (opening, positioning, throws) must be labeled and derived from the same play. Playback must never mutate the draft or record a player attempt during author preview.
- Editing: delete/replace operations identify dependent actions and target links. Never silently relocate actions or change triggers. Provide repair/cancel and undo. Preserve unrelated routes, notes, tolerances, identity, revision, and permissions.
- Persistence: incomplete Boards can be saved. Training publication requires valid play, instructions/assessment as applicable, and confirmed outcomes. Board saving is not Situation publication. Existing session handoffs are not durable draft recovery.

## Current behavior versus planned support

Verified by code inspection, not browser execution:

| Capability | Current boundary | Planned disposition |
| --- | --- | --- |
| Contact-first hits, routes, relays, outcomes | Existing Situation flow | Preserve |
| Before/during-pitch movement and pickoffs | Coach Board tools; editor blocks Situation publication | Preserve Boards; enable selected training events in Phase 6 |
| Pre-contact validation | UI prohibition is not identical to shared server validation | Align authoring, server validation and playback |
| Pitch | Implicit delivery tied to batted ball | Explicit no-contact delivery/receipt in Phase 4 |
| Batter remains at bat | Not a supported structured batter outcome | Add for no-contact training in Phase 6 |
| Step timing | Authored steps impose barriers; some generated legacy groups do not | Distinguish grouping from sequencing; retain legacy timing |
| Secondary sequence | Follows primary in assessment and playback | Preserve; not an alternative answer or branch |
| Route/throw editing | Reconnects geometry or resets dependent cues in several operations | Make consequences explicit in Phase 3 |
| Player solution | Can split positioning/throws; pre-pitch cues map to contact | Preserve intentional stages, unify event meanings |
| Situation draft recovery | Session transfer only; Board storage separate | Proposed durable draft feature; storage design remains open |

## Reference acceptance examples

These are acceptance specifications, not executable fixtures and not claims that future behavior exists. Phase 2 will create reusable fixtures: executable current-model data for supported cases, and explicitly pending semantic expectations for unsupported cases. Coordinates and timing expectations must be chosen together; no production-library edits.

### R1 — Groundout to first (existing)
- Setup: zero outs, bases empty, batter at home, ball with pitcher.
- Sequence: contact ground ball to SS; SS fields; SS throws to 1B while other defenders cover/back up.
- Outcome: batter out at first, one out recorded, bases empty.
- Assessment: selected defensive targets and SS → 1B.
- Check: routes overlap ball flight; throw follows pickup/readiness; final state survives reopening.

### R2 — Outfield cutoff (existing)
- Setup: zero outs, bases empty.
- Sequence: single to LF; LF fields; LF → SS → 2B; batter finishes first.
- Outcome: single, zero outs, runner on first.
- Assessment: defensive targets and three-position primary sequence. Variant: split into primary LF → SS and secondary SS → 2B; both are required stages, not alternatives.
- Check: intermediate SS target can remain at cutoff point even if a later SS route continues elsewhere.

### R3 — Catch and tag-up (existing)
- Setup: zero outs, runner on third.
- Sequence: fly to CF; catch; runner tags and scores; CF → C.
- Outcome: sacrifice fly, batter out on catch, one out, runner scores with taggedUp true.
- Assessment: defense/throw order, not a timed race against the runner.
- Check: automatic advance begins after catch; a custom return-to-tag route must preserve its intended cue and continuity.

### R4 — Adjustment then pitch/contact (Board existing; training extension)
- Setup: zero outs, runner on first; SS/2B adjust before delivery.
- Sequence: adjustment completes; delivery; contact; defense fields and throws to first; runner advances to second.
- Outcome: groundout, batter out, one out; starting-first actor finishes second.
- Assessment: contact-response defensive targets; early adjustment provides context.
- Check: adjustment is not reset at delivery/contact; full preview includes it consistently.

### R5 — Runner breaks during delivery then contact (Board building blocks; training extension)
- Setup: zero outs, runner on first.
- Sequence: runner breaks during delivery; batter singles to RF; runner continues to third, batter finishes first; RF → 3B.
- Outcome: single, zero outs, runners first/third.
- Assessment: selected defensive targets and RF → 3B.
- Check: no runner reset at contact; automatic/custom choice is explicit; concurrent delivery and running remain concurrent.

### R6 — Steal without contact (new end-to-end capability)
- Setup: zero outs, runner on first, batter remains at bat.
- Sequence: delivery begins; runner breaks; catcher receives; C → SS at second; runner safe.
- Outcome: zero outs, runner second, first empty, batter remains at bat. Variant: runner tagged out, one out, bases empty.
- Assessment: defensive targets and C → SS; runner timing supplies context, not correctness.
- Check: no fabricated batted ball; pitch receipt precedes throw; batter is neither retired nor advanced; storage/player preview agree.

### R7 — Pickoff/rundown (preserve Board; training deferred)
- Setup: runner leads off first, pitcher holds ball.
- Sequence: P → 1B; runner breaks toward second; 1B → SS → 1B as runner changes direction.
- Finish: explicit demonstration endpoint; no training outcome required to save Board.
- Check: continuous runner segments, repeated throw participants, possession, undo and reopen. Variants: adjustment before pickoff; runner break before pickoff.
- Boundary: do not claim generalized runner-break triggers, ball-possession validation, or publishable pickoff assessment already exist. Preserve current representable routes while defining intended timing explicitly.

## Compatibility cases attached to the examples

- R1: positioning-only assessment (no expected throws) and legacy record without animation; both remain supported. A positioning-only example may omit the demonstrated throw too.
- R2: primary/secondary stages, repeated positions, intermediate target, disabled target, retained notes/tolerances.
- R3/R5: automatic and custom routes, occupied bases and actor identity.
- R4/R7: multiple pre-contact actions with explicit order versus overlap.
- All: load/save round trip, preview without mutation, stale revision handling, authorized publisher versus proposal permissions.

## Verification toolkit specification (Phase 2)

Proposed commands: `npm run verify:builder:phaseN` and `npm run verify:builder:all`; not yet available. Keep fast model checks distinct from browser/API checks. Completed-phase regressions run cumulatively; full browser runs remain a deliberate separate command.

- Reuse existing Node test and Playwright infrastructure; deterministic clocks/snapshots for engine behavior, browser tests for critical coach journeys.
- Explicit states: passed, failed, pending capability, not run. A phase claiming completion cannot hide required tests as pending. Record pre-existing failures separately without treating them as success.
- Refuse remote BASE_URL targets and use dedicated local test state/accounts. Inspect scripts/test-server.mjs and storage isolation before claiming database safety; localhost alone does not establish isolation. No production or preview data mutation.
- Capture browser failure traces/screenshots; report fixture and expected versus actual behavior.
- Each phase gets prerequisites, numbered manual steps, expected results, cleanup, and independent coach sign-off.
- Do not run browser/server checks without user authorization. Existing checks have not been executed during Phase 1.

## Phase 1 manual review (no app changes expected)

1. Read the contract. Confirm one builder, two uses, with advanced controls optional.
2. Walk R1–R3 on paper: identify each starting state, action order, final outcome and assessed task. Confirm these match intended coaching examples.
3. Walk R4–R6: confirm adjustments and steals belong in Situations, and no-contact steals keep the batter at bat.
4. Review R7: confirm pickoffs/rundowns remain Board-capable and full training support is deferred.
5. Review compatibility cases: confirm secondary sequences are consecutive stages, intermediate targets remain available, and positioning-only training remains possible.
6. Choose draft policy: recommendation is durable private Situation drafts with explicit Publish/Submit; storage, recovery, and permission design are pending, not included by relabeling Save Board.
7. Record approval or corrections below. No records need creating or cleanup in Phase 1.

Expected result: an agreed scope and example set; no visible UI change. Automation cannot establish baseball suitability or coach understanding.

Coach review: completed through discussion; final decisions below supersede earlier proposals.
Draft decision: durable private Situation drafts deferred; retain Board saving and unsaved-change protection.
Other deferred work: branching responses, alternate correct answers, continuous timing scoring, roster-specific actors, multi-pitch plate appearances, full pickoff training.

## Audit source map

- src/routes/coach-board/+page.svelte: current mode restrictions, action editing, targets, conversion/publication.
- src/lib/plays/{board,steps,segments,running,animation,authoring}.js: model, dependencies, playback, adapters and validation.
- src/lib/domain/{models,situation-outcomes}.ts: persisted types and baseball outcome validation.
- src/lib/server/repositories/situations.ts: shared server validation.
- src/game/engine.js and src/features/player-coach.js: player positioning, staged sequences and solution playback.
- package.json, playwright.config.js: existing test entry points; BASE_URL bypasses the managed local test-server path.

Historical docs/play-animation-contract.md and docs/coach-board.md contain superseded limits/UI descriptions. This specification does not rewrite those historical milestones or claim their text is current implementation evidence.

## Coach review updates (supersede conflicting proposals above)

- Catch/pickup feedback: use “Caught by CF” versus “Fielded by CF” (actual fielder). Avoid player-chip collisions; use the field-status area when nearby placement is crowded.
- R4: one groundout; batter out at first, starting-first runner safe at second. Not a double play.
- R5: reference relay is RF → 1B → 3B, with 1B as cutoff for this example.
- Intermediate scoring targets: not required in the redesigned workflow. Existing endpoint-link code exists; no usage found in checked-in situations, seeds, migrations, fixtures or examples. Live database usage is unverified; inspect before removing persisted compatibility.
- Secondary throw stages: retain as an optional authoring feature. Consecutive required stages, not alternative answers. Positioning-only training remains supported.
- Durable Situation drafts: deferred. Preserve Board saving and unsaved-change protection. Clearly state unpublished Situation edits are not durably saved; keep serialization and save/publication boundaries suitable for later draft storage.
- R6: no tag simulation. Proposed teaching convention compares runner arrival with ball receipt by a defender at the destination base. Near-simultaneous arrivals require review; threshold and interaction remain to be specified. Current outcomes are authored, not calculated from the race. Existing automatic double-running playback can shorten a runner route's duration to arrive before a throw; this presentation rule is not safe/out adjudication and must be considered before adopting arrival-based outcomes.

## Confirmed outcome-animation policy

Coach-selected safe/out remains authoritative. Automatically adjust batter/runner movement speed so safe arrivals precede the relevant throw receipt at the destination base, and out arrivals follow that receipt. Preserve drawn route geometry and defensive throw timing. This supersedes the earlier suggestion to only warn on custom-route conflicts and the proposal to calculate outcomes from arrival races.

Phase 4 must define a visible arrival margin and identify the relevant base/throw per actor, including multiple runners, relay legs and repeated throws. Do not compare against unrelated throws. Out movement that ends short of a base needs an explicit representation of attempted arrival; do not infer base arrival from that route's endpoint. Catches, holds, scoring with no throw to the destination and plays without a relevant base throw retain appropriate authored behavior rather than inventing a throw. Where cue dependencies make the requested order impossible through speed adjustment alone, report a specific conflict rather than use negative duration, change cues silently, or claim consistency. No tag simulation. Phase 2 fixtures and Phase 4 verification must cover safe/out automatic and custom routes and confirm authored geometry/outcomes remain unchanged by playback compilation.

Intermediate scoring targets are excluded from the redesigned authoring and main player workflow. One positioning assessment remains, with optional consecutive secondary throw-answer stages. Inspect existing persisted usage before retiring compatibility; no multi-checkpoint positioning assessment is planned.

## Correction: timing may adjust on both sides

This supersedes the confirmed outcome-animation policy's restriction to runner-speed adjustment and preservation of defensive throw timing. Preserve authored route geometry, throw participants/order, and coach-selected outcomes. Automatically reconcile movement speeds, throw flight, and gather/transfer timing as needed so a safe batter/runner reaches the destination before the relevant throw receipt, and an out batter/runner reaches it after receipt. Preserve causal constraints (possession, pitch/contact/fielding prerequisites and ordered movements); never silently change baseball actions or safe/out results. Multiple runners and shared throws must be reconciled together. Custom timing is a preference subject to this consistency policy, not an immutable constraint; the future UI must make automatic corrections clear. Impossible structural conflicts still require a targeted repair message. Actual timing algorithm, margins and bounds are Phase 4 implementation decisions verified using Phase 2 fixtures. No runtime code changed by this specification correction.

## Phase 1 final agreed scope

- One shared builder; simple normal flow with optional advanced events.
- Preserve existing contact plays and Board capabilities; add pre-pitch adjustments and steals to training in the planned phases. Full pickoff/rundown training remains deferred.
- Coach-selected safe/out drives automatic reconciliation of movement and throw timing. Preserve routes and throw participants/order, with causal consistency and targeted handling of impossible sequences.
- Initial batted-ball feedback uses only “Caught” or “Fielded”; avoid chip overlap and use field-status fallback. No glove indicator; the ball already conveys possession. Relay receipts do not display the airborne-catch outcome label.
- One positioning assessment; no intermediate or pre-pitch scoring targets in the redesigned workflow. Check persisted compatibility before removal.
- Positioning-only training and optional consecutive secondary throw stages remain supported.
- Durable Situation drafts deferred. Preserve Board saving, unsaved-change protection, and explicit notice that unpublished Situation edits are not durably saved.
- Reference examples R1–R7 remain the verification basis, with the R4/R5 corrections above. They are semantic acceptance specifications; executable fixtures and baseline reports belong to Phase 2.

Phase 1 delivered documentation and agreed requirements only. No application tests were run and no runtime functionality was implemented. Phase 2 is next; later phases remain unstarted.

## Phase 2 delivery

Verification commands, fresh reference Board factories, model baseline and guard tests are implemented; see shared-builder-verification.md. Model baseline: 56 passed, R6 explicitly pending (one skipped capability). Svelte check: zero errors/warnings. Browser/API baseline not run; manual sign-off pending. Approved clipped off-white/red/near-black SVG now supplies shared .ball artwork in builder and player rendering. Existing editor changes are preserved. No new safe/out timing, labels, or guided UI behavior is included.

## Phase 2 browser-baseline resolution

Coach confirmed all five visual/manual checks and supplied the failing initial browser run. Updated the existing 26 tests and shared helpers to navigate Editor stages, Details, Starting setup, Build the play, Player challenge and Review; explicitly expand action/scoring sections and scope status messages. Preserved identity, revision/conflict, route geometry, saved values, ownership, publication and player assessment assertions. Replaced retired presentation step-button interaction with controlled-clock playback checking the actual fielding event.

Rejected legacy fixture requests were incomplete: current seeds all have animation, so searches for an animation-free source returned undefined. Tests now explicitly construct animation-free fixtures from valid source records, and creation assertions include server response bodies. The server validation was not relaxed.

Found and fixed one runtime regression: player-preview Return to editor used /coach-board, which redirects to the library. It now uses /coach-board?edit=1, allowing the training-review handoff to restore the unpublished draft. Regression assertions verify the return URL, draft title, review stage and unchanged published record.

Final guarded command: npm run verify:builder:phase2 -- --browser. Result: 56 model checks passed, R6 explicitly pending, 26/26 browser/API tests passed. Production build completed in the isolated browser harness. Syntax and diff whitespace checks passed. Browser database was .wrangler/test-state; no preview/production data changed. This is the selected builder baseline, not the entire application test suite. Phase 2 complete; Phase 3 not started.

## Phase 3 delivery — safe editing

- Added pure edit planning on a clone, followed by a single undoable application. The original draft is untouched during review/cancellation or rejected plans.
- Step removal explicitly chooses moving all actions to a named step versus deleting its actions. No implicit hit/throw relocation. Stranded ball-dependent actions and impossible dependency graphs block application with a repair message. The old unreviewed multi-step removeStep path now rejects use.
- Throw deletion names receiver reconnections and dependent movement cue repairs. Later numbered references are remapped; self-throws are blocked. Endpoint and template replacement disclose sequence changes, with existing dependency protections retained.
- Earlier route/alignment changes disclose reconnection; later curves remain intact. Linked scoring targets retain tolerance/notes; missing links freeze saved coordinates, including disabled-target compatibility. This adds no new scoring stage.
- Automatic running replacement and runner removal explicitly disclose removed custom routes/settings. Early lead routes and destinations survive switching to automatic running; cancellation and undo preserve the complete state.
- Added cumulative phase3 verification, 14 focused model checks and four browser journeys alongside the 26 baseline journeys. Final result: 70 model checks passed, R6 intentionally pending, 30/30 browser/API tests passed. Browser harness builds production and uses isolated test-state only. See shared-builder-phase3-manual.md and examples/phase3-safe-editing.board.json. Coach manual review pending. No Phase 4 speed correction, catch/pickup labels, schema migration or durable draft saving introduced.

## Phase 4 delivery

Versioned event playback removes unrelated step barriers; reconciles coach-authored safe/out timing without rewriting routes or stored preferences; shares full and partial playback across consumers; adds explicit no-contact delivery metadata and short collision-aware Caught/Fielded feedback. Older plays require an explicit undoable upgrade. See shared-builder-playback-contract.md and shared-builder-phase4-manual.md. Expanded training publication remains Phase 6; menu simplification remains Phase 5.

Final Phase 4 verification: 89 model checks passed, R6 publishable no-contact training explicitly pending; all 36 browser/API tests passed. Production build completed in the isolated harness; Svelte check reported zero errors/warnings. Both importable Phase 4 samples validate without timing warnings. No remote data changed. Phase 5 not started.

### Phase 4 coach-feedback correction

Reception labels are suppressed during opening/positioning practice, anchored to the original fielder during full playback, and removed at first release. Uncontested advances are paced closer to the last main throw while preserving saved routes/timing and relevant-base safe/out rules. Follow-up verification passed 91 model checks and 36 browser/API tests; Svelte check had zero errors/warnings. Phase 5 remains next.

Coach sample clarification: the first-to-third example now explicitly holds at second until SS releases a direct throw to first. This replaces that example’s SS → 2B → 1B relay, using existing event cues rather than a new global running rule. Second-base display separation moves toward the infield. Follow-up checks: 92 model checks, 37 browser journeys across full/focused runs, and zero static diagnostics. Reimport the revised sample; existing saved Boards are not rewritten.

## Six-scenario coach review pack

Created six importable private Boards under docs/examples/phase4-review, with intent, suggested editing tasks and known no-contact UI limitations in its README. Automated import/preview/edit/save/export and scenario checks pass (101 cumulative model checks, 43 browser journeys). These are starting references for coach review, not approved universal timing standards. Phase 5 remains unstarted; feedback will distinguish example changes, shared playback rules and editing/workflow requirements.

## Approved baseline and automatic-duration stress extension

Coach approved Review Boards 01–06 individually for speed, timing and flow. They are the preserved baseline, not proof of universal automatic defaults. At the coach’s request, Boards 07–14 now test longer travel, three connected approach segments, simultaneous runners, follow-up backup movement, repeated receivers, two tag-ups and two explicit conflicts. All movement durations use existing automatic defaults. 109 cumulative model checks and all eight new browser journeys pass; coach review is pending. Phase 5 remains next after this focused default-duration review.

### Stress review status

07 approved; 08 retained as an accepted artificial stress test. 09 lead-runner pacing corrected and awaiting replay. 10 is a technical follow-up movement/backup sequencing example; coaching approval not inferred. 11 approved with only the lead runner out; 12 approved; 13–14 conflict warnings accepted. The 09 correction passed 110 model checks and 51 browser journeys, with zero static diagnostics. Approved baseline 01–06 timings and 07–08 timings are unchanged.

Final coach sign-off: Timing 09 corrected pace approved; Timing 10 approved as a stress example. Together with earlier approvals, the six basic reference Boards and all stress checks 07–14 are reviewed. 13–14 approval concerns expected warnings, not successful playback of contradictory instructions. See automatic-movement-baseline.md for current scope and limitations.

## Phase 5 — desktop navigation and editing (2026-12-01)

Implemented a compact stage guide, pinned current-step picker/summary and Done editing action, task-based action groups with optional start-cue organization, visible routine start cues and resolved durations, and a Details → setup → Contact creation path. Switching stages remembers the current step. Routes and playback rules are unchanged. Small/portrait windows show the existing unsupported-screen notice rather than a phone builder. Existing unsaved-edit protection remains; an unopened editor does not trigger a discard prompt.

Verification: 110 model checks passed; all 55 browser/API journeys passed across the cumulative run (54) and the corrected creation-selector rerun (1), with identical final application code. Svelte reported zero errors/warnings; production compilation and diff whitespace checks passed. Browser builds now freeze generated output in a temporary directory so development rebuilds cannot replace test assets mid-run. Coach review: shared-builder-phase5-manual.md (two tasks). Phases 6 and 7 remain unimplemented.

## Phase 6 — expanded training (2026-12-01)

Pre-pitch adjustments and explicit no-contact pitches/steals now publish through the shared builder. Structured pitch, stolen-base and caught-stealing outcomes preserve a batter at bat; coach-selected safe/out still guides teaching timing. Opening/player solution/assessment use coherent pitch/runner context without fabricated contact or reception labels. Optional secondary throw stages and positioning-only training remain supported; pickoffs/rundowns stay Board-only. Pitch step moves/deletes preserve or explicitly repair dependencies.

Verification: 121 cumulative model checks passed, including R6 (no longer pending), ten Phase 6 regressions and a data-preserving migration/foreign-key check. All 60 cumulative browser/API journeys passed; the final five expanded-training journeys passed again after the last display/validation refinements. Svelte found zero errors/warnings and production builds succeeded. Migration 0053 was applied to the local development database without reset/reseed; remote databases and published libraries were unchanged. Two coach tasks/examples are in shared-builder-phase6-manual.md. Phase 7 remains.
