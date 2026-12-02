# Phase 4 shared playback contract

Current consolidated baseline and final coach approvals: [Automatic movement baseline](automatic-movement-baseline.md). Historical entries below retain earlier verification/review states.

New plays use `playbackPolicy: events-v1`. Existing plays retain legacy timing until the coach selects **Use shared event playback** in Review. This is undoable and persisted only by the existing Save/Publish action; no bulk migration runs.

## Events and concurrent actions

Navigation steps group actions; they no longer force every preceding runner movement to finish. Contact, pickup, possession, numbered throw release/receipt and each actor's preceding movement provide causal boundaries. A runner can continue toward third while fielding and relays progress. Full builder, presentation and player solutions use the same compiler. Opening-hit and positioning-only views are explicit projections, rather than deleting step references and recompiling a different play.

Optional `delivery` metadata represents a no-contact pitch and `pitch_received` cue. Before-delivery throws must return possession to P; after receipt a no-contact throw starts at C. No fabricated contact, pickup or batter run is added. Phase 6 adds authoring and training publication for pitch/steal cases. Pickoff/rundown publication remains deferred.

## Coach-authored outcomes

Safe/out remains the coach's decision, with no tag simulation or arrival-based adjudication. Runtime corrections reconcile runner durations, throw flight and gather delays against the relevant receipt near the destination base, jointly for all actors. The minimum margin is 125 native milliseconds (0.5 seconds at the teaching clock). Unrelated cutoff receipts are excluded. Holds, catches and destinations without a relevant throw do not fabricate a race.

Route geometry, throw order/participants, outcomes and saved timing preferences remain unchanged. Custom routes use a detected base crossing; a short out route uses its visible approach endpoint conservatively, without claiming physical base arrival. Corrections are bounded: movement up to 30 seconds native, flight 50–5000 milliseconds, gather 0–2000 milliseconds; runner minimum duration also depends on route length. Impossible causal or bounded conflicts produce targeted review warnings. Publication validation rejects unresolved conflicts; a private Board may retain incomplete work. Review exposes effective corrections.

Uncontested advances that would lag behind the last main throw are accelerated toward an ending within about one teaching-clock second of that receipt, subject to movement-speed bounds. This does not treat an unrelated cutoff as a safe/out contest; destination throws still use the outcome solver. Throw-triggered later movements and no-contact plays retain explicit sequencing. Saved routes and duration preferences remain unchanged.

## Field feedback

During full playback, initial airborne reception shows **Caught** and ground pickup shows **Fielded**, anchored to the original fielder. The cue ends when that fielder releases the first throw (or its short display window ends), so it never follows a relay receiver. Opening-hit and positioning-only exercises suppress the cue because no defender has demonstrated the reception. Placement checks rendered chips and projected positions; crowded fields fall back to the field-status area. Resizing does not reintroduce a cue during positioning. The ball continues to show possession. Consecutive secondary assessment sequences retain a visible sequence transition and brief boundary pause.

No new scoring checkpoints or durable Situation drafts are introduced. Existing Board saving and unpublished-edit protection remain.

## Authored hold at a base

A runner reaching second and later advancing on SS’s throw is two explicit movement segments: contact → second, then throw_started → third. The sample demonstrates a direct SS → 1B throw and a batter out, with the starting-first runner holding second until release. The compiler already supports this event dependency; it is not a new global rule for all runners. Playback retains the runner’s exact route through second; the completed diagram may separate overlapping chips after the full play ends. Existing saved records are not rewritten; reimport the revised example to review its new sequence.

## Fluid sample and shared bag layout

The updated example shortens the lead and pitch to 250 native milliseconds each, aligns SS’s single 800-millisecond approach exactly with the pickup point/time, and has the runner arrive at second shortly before release. The unnecessary trailing C movement is removed. These are example changes, not automatic rewrites of saved Boards.

Full-play playback now keeps defender and runner chips on their exact native paths, allowing temporary overlap. After every movement and throw finishes, it holds the final frame for 250 ms and eases overlapping bag occupants apart over 200 ms. Only colliding chips receive display spacing: defender above, runner below. Native positions, paths, timing, scoring and persisted Boards/Situations are unchanged. The possession ball follows the final display arrangement. Replay clears spacing and resets directly to original starting positions. Pausing midway does not separate chips; opening/positioning partial previews do not perform the final full-play arrangement. Reduced motion uses the completed layout immediately.

## Consistent simultaneous automatic running

After safe/out reconciliation, automatic advances from the same resolved start cue/time over the same number of bases share the fastest resolved pace in their group. Only slower actors are accelerated, subject to existing bounds. Routes, cues and saved preferences remain unchanged. Out/hold results and custom routes are excluded; distinct start cues and different base counts form separate groups. This prevents a safe-result correction from leaving otherwise comparable lead runners visibly slower than the batter. Final outcome warnings are evaluated after the adjustment. Coach timing review 09 prompted this change; 01–08 compiled timings remain unchanged.

Final coach sign-off: Timing 09 corrected pace approved; Timing 10 approved as a stress example. Together with earlier approvals, the six basic reference Boards and all stress checks 07–14 are reviewed. 13–14 approval concerns expected warnings, not successful playback of contradictory instructions. See automatic-movement-baseline.md for current scope and limitations.

## Phase 6 training representation

`playKind: no_contact` explicitly identifies a pitch without contact. `boardAnimation.battedBall` is null; `delivery` has a valid step and duration; shared event playback preserves pre-pitch/pitch-start/pitch-receipt cues. `batterResult: at_bat` maps to a stationary runtime batter, never an out or invented run. New structured results are pitch, stolen_base and caught_stealing. The existing required `hit` point remains a compatibility anchor for old metadata consumers; it is not a batted ball, location description or rendered hit in a no-contact play.

The player opening shows pitch/runner context without defensive solution paths or relay answers. Watch Solution uses shared event playback; existing positioning assessment and optional consecutive secondary throws remain. No new intermediate scoring checkpoint is introduced. The coach specifies safe/out; playback adjusts timing without simulating tags.

The same publication boundary runs in the builder and API. Pre-delivery throws/pickoffs remain private Board content; malformed pitch references, batter running in a no-contact play, fabricated contact and inconsistent outcomes cannot publish. Legacy contact playback remains readable without forced upgrades. Migration 0053 expands outcome enum constraints while preserving current/history rows and foreign keys.

## Runner outcome badges

Small Lucide Check/X badges attach above runner chips, with native Safe/Out hover tooltips and accessible labels; no extra visible text or person icon. Badges reflect coach-authored outcomes, not tag simulation or automatic adjudication. Safe advances reveal at arrival, outs at the relevant receipt, and a caught-out batter at the airborne catch. Held runners and stationary at-bat batters get no badge. Plays with unresolved timing warnings suppress badges.

Shared runtime cues keep partial/full view timing consistent. Badges follow the runner through final display spacing, persist on completed safe/out chips, and clear on Replay/reset. Existing contact openings use their authored outcome on completion; no-contact openings use a single shared-clock runner animation rather than also launching legacy runners. No Board/Situation data changes are required.

## Read-only field during preview

A displayed preview frame—playing, paused or completed—does not accept field editing. Clicking a token, empty field or ball cannot stop/reset playback or modify the draft; unowned pointer-cancel events are ignored. Hovering outcome badges still exposes their tooltips. Replay/preview controls retain their explicit behavior. Selecting a sidebar action or starting an explicit editing task exits preview and opens that editor. This avoids treating an exploratory field click as an implicit edit command.
