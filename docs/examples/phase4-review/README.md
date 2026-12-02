# Coach Board review set — Phase 4

These six disposable private Boards are starting examples for reviewing playback AND the existing editing tools. They are not published Situations, approved timing standards, or a claim that expanded training publication is complete. No live records were created or changed to make these files.

## Short review path

Start with 01 and 02. Review the other files when ready; no need to do all six in one session.

1. Coach Board → Library → Import Board: select one `.board.json` file (unzip the bundle first).
2. Preview it once and compare it with the intent below.
3. Try one change you would naturally make with the current tools. Rename the Board if you want to keep the original beside it. Save Board is optional and private.
4. Use the extra actions menu → Export Board. Send back that JSON and a short note: **Board number; intended change; what you could/couldn't do; expected versus actual playback.** A recording is optional.

If a control is confusing, missing, or requires too many steps, stop and report that. Do not spend time inventing workarounds. That is evidence for Phase 5, not a failed review. You do not need to run any commands or publish a Situation.

## 01 — Routine groundout

**Intent:** Bases empty, no outs. SS makes one approach to a ground ball and throws directly to 1B; batter is out. 1B covers the bag while SS fields. The batter approaches first after the throw arrives. Other defenders remain at their starting positions to keep this first example simple.

**Try:** Change the pickup location or SS approach. Can you find and change it without losing the throw or outcome?

## 02 — Lead runner near second; throw to first

**Intent:** Starting-first runner is still approaching second when SS picks up the ball. Their proximity explains taking the out at first. SS throws directly to 1B; batter is out. The lead runner passes second and continues to third after SS commits to the throw. No artificial stop is required: the two connected route segments are scheduled so arrival at second follows release and flows straight into the next segment.

**Difference from the earlier demo:** Replaces the mandatory second-base hold with a near-second read at pickup; no lead/pitch setup step or SS → 2B relay.

**Try:** Change when the lead runner continues, or their final destination. Can the tools express your intention clearly? If changing the destination leaves an unwanted custom route, report that interaction.

## 03 — Double-play attempt

**Intent:** Runner on first, no outs. SS → 2B → 1B. The starting-first runner is out at second, and the batter is out at first. Covering defenders move while the runners advance. The second throw follows receipt at second; navigation steps add no extra wait.

**Try:** Change a covering movement or change one of the two outcomes. Check that both throws and both runners remain understandable.

## 04 — Outfield hit with cutoff

**Intent:** Runner on first. RF fields a line drive after ground contact. RF → 1B → 3B; 1B acts as cutoff between the outfield and third, not at first base. SS covers second, and 3B covers third. The lead runner is safe at third; batter is safe at first. The two runners and defensive coverage overlap the relay.

**Try:** Move the cutoff position or a relay destination. Can you understand which routes and throw dependencies need updating?

## 05 — Airborne catch and tag-up

**Intent:** Runner on third, no outs. CF catches the airborne ball, retiring the batter. The runner leaves third only after the catch and scores safely before the CF → C throw reaches home. C covers home. No tag simulation is involved.

**Try:** Change the catch location, or change the runner from scoring to holding at third. Can you distinguish the catch outcome from the runner outcome?

## 06 — Pre-pitch adjustment, pitch and steal

**Intent:** Private Board prototype. SS first adjusts position; the pitch then begins. Runner breaks from first during delivery as SS covers second. After receiving the pitch, C throws to SS. Runner is safe at second, and the batter remains at home with no contact.

**Current limitation:** The JSON/playback model supports explicit delivery and pitch receipt, but current controls do not fully expose pitch duration or a structured “batter remains at bat” outcome. Expanded no-contact Situation publication is Phase 6. The generic result field may still show a batted-play choice; it does not mean a hit occurred. Keep this example as a private Board and do not add a batted ball to work around the UI.

**Try:** Find and edit the pre-pitch defensive adjustment or runner route. Note any pitch, trigger or outcome setting that is unavailable. Missing controls are expected review findings.

## Automated checks

Each file is validated, imported/exported and compiled without changing its authored data. Scenario checks cover intended throws, runner progress near second, both double-play outs, tag-up departure, safe/out arrival ordering, and no fabricated contact/batter run during the steal. Browser checks exercise real file import, preview, a title edit, private saving and JSON export. These checks supplement your coaching review; they do not approve the baseball decisions or timing defaults.

Your feedback will become either (a) a correction to these examples, (b) a shared playback requirement, or (c) a Phase 5 editing/workflow requirement. We will keep those three kinds of change separate when explaining the returned JSON.
