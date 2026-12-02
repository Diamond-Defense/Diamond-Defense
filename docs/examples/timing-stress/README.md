# Automatic movement timing — stress review Boards 07–14

These are review drafts, not new baseball strategies or approved timing rules. Boards 01–06 remain unchanged and approved. Every movement here omits custom `durationMs`: playback must use the current automatic defaults and outcome corrections. Only pitch duration is supplied to keep setup short.

## Start small

Start with **07 and 08**. Import through Coach Board → Library → Import Board, preview once, and tell us whether the timing looks natural. Review 09–12 afterward when convenient. No commands or Situation publication are required. Save privately only if you want to keep your edits.

For each Board, report **number, what looked wrong, what you tried to change, and whether the current controls let you express it**. If you edit, use the extra actions menu → Export Board and send the JSON back. Don't struggle to work around missing controls. We need to distinguish bad default pacing from an awkward editor.

## Valid play previews

| File | Setup and intended sequence | Main question |
|---|---|---|
| 07-long-outfield-route | RF travels a longer route to a grounded line drive, then RF → 2B cutoff → 3B. Starting-first runner safe at third; batter safe at first. | Do the long approach, running and relay overlap naturally? |
| 08-connected-approach | SS has three connected approach segments before pickup, then throws to first for the batter out. | Do connected segments feel like one movement, or does the automatic minimum per segment make short pieces too slow? |
| 09-simultaneous-runners | Runners start first and second. Gap double: batter reaches second, R1 third, R2 home. CF → SS → 2B. | Do all three runners progress together without unnecessary waits or apparent overtaking? |
| 10-connected-backup | Routine SS → 1B groundout. 2B initially covers second, then repositions on release and continues along another connected backup route; RF also backs up. | Does a later backup make the entire play drag after the main out is complete? The extra follow-up travel is deliberate stress, not a required standard defense. |
| 11-repeated-receivers | SS → 2B → 1B → 2B. Lead runner out at second; batter safe at first; final throw is a return to second. | Does outcome timing use the relevant receipt rather than confusing repeated receivers? The return is not another out. |
| 12-two-tagging-runners | Runners start second and third. CF catches, both tag; R2 advances to third and R3 scores safely before CF → C reaches home. | Do the longer catch route and two post-catch runs remain clear? |

All six compile without fielding/timing warnings. That verifies mechanics, not coaching realism or fluidity; those are the questions for your review. Rough current normal-speed lengths are 6–11 seconds.

## Expected-conflict checks — don't judge these as normal play previews

**13-conflict-late-safe-start:** Batter is marked safe at first but its route starts only after the SS → 1B throw has already arrived. No speed can satisfy that order. Expect a warning explaining the cue/outcome conflict. **Do not wait through its unresolved preview**: the current solver can stretch it to roughly 35 seconds. That behavior is a known review finding, not an approved automatic duration. If you want to try repairing it, change the batter movement's start to contact, then preview/export. The warning should disappear.

**14-conflict-route-misses-base:** Batter is marked safe at first, but its custom path ends short and away from first. Expect a warning saying the route does not reach first. If you want to repair it, redraw/connect the endpoint to first, then preview/export. Timing must not silently move the endpoint for you.

Both conflict files intentionally remain importable/saveable private Boards so you can inspect and repair them. They are not ready for Situation publication. No circular-dependency file is included because such a file would be rejected before you could edit it.

## What this review determines

- Whether route-length defaults work beyond the approved examples.
- Whether several connected segments retain a natural overall pace.
- Whether runner/coverage/backup timing remains coherent with more simultaneous actions.
- Whether conflict warnings and available repair controls are understandable.

This pack adds no runtime timing changes. Automated checks cover portable import/export, finite playback, route continuity, actor destinations, relevant events, intended warnings and successful repairs. Browser checks verify real file import, valid-play preview, conflict alert visibility, private saving and export preservation.

### Timing 09 follow-up

Coach reported the two lead runners looking slow. Automatic same-cue, same-base-count advances now share the fastest resolved pace in their group, subject to existing movement-speed bounds. In 09, all three actors advance two bases from contact: the leads now take about 5.44 seconds of travel, compared with about 6.85 previously, while the batter remains about 5.35. Different route lengths can still produce slightly different arrival times. Native routes and stored durations are unchanged; explicit holds/custom routes are excluded from this new grouping. This is an app timing convention, not a claim about real athlete speed.

Use your existing imported 09 after reloading the updated app; no replacement JSON is required for this correction. Approved Boards 01–06 and reviewed stress Boards 07–08 retain their earlier compiled timings. Coach re-review of 09 is pending.

### Coach review status

07 approved; 08 retained unchanged as an artificial stress test. 09 awaits replay after the automatic common-pace correction. 10 is a technical chained-movement test, not a required defensive rotation: 2B covers second, starts another segment on SS’s throw release, then continues to a backup location. Its route is not coach-approved standard strategy. 11 is approved with **only the lead runner out at second**; batter safe at first, final return to second adds no out. 12 approved. 13–14 warnings accepted; the conflicting plays themselves are not valid completed scenarios.
