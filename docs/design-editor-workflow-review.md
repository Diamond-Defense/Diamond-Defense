# Design editor workflow review

## Original review items (now implemented)

The three follow-up items below have now been implemented.

- Temporary suggested-pickup preview: persistent banner above the field saying “Suggested pickup preview — draft unchanged”, with Stop preview beside it. Keep the distinction between preview and authored draft clear.
- Route redraw mode: prominent “Redrawing 2B route” (using the selected defender), highlight that defender, and keep Cancel redraw beside the instruction.
- Informative timeline rows: compact summaries such as “Contact · Batted ball + 9 movements” and “Relay · LF → SS → 2B”, derived from the actual step actions.

## Completed

- Restored shared app header with Design active, situation identity, destination library, and Back to Library.
- Pinned editor navigation and compact timeline above scrolling action controls.
- Rebalanced field and editing-panel widths and viewport height.
- One action editor at a time, with advanced controls collapsed.
- Combined Categories & divisions and moved the library card preview into Review.
- Compact upper controls: name in Details; status, Review changes and More in one row; tabs alongside Undo/Redo in the next row.


## Single-sidebar guided layout

The editor now has one left workspace sidebar and the field on the right. Stages are Details, Starting setup, Build the play, Player challenge (situations only), and Review & publish. Direct stage navigation and Back/Next preserve the authored play. New scoped situations begin at Details.

Starting setup uses the existing position, outs, and runner controls. Build the play opens a compact timeline list; choosing a step replaces the list with its controls, and All steps returns to the list. Player challenge contains the existing scoring targets and expected throws; clicking a defender selects its target. Review retains existing validation, preview, outcome confirmation, and publish permissions. Presentation remains a separate full-field mode. No new draft-save API or automatic publishing has been introduced.

Validation: Svelte check and production build pass. Browser interaction and visual review remain for the user; no browser or local server was started.

Timeline summaries now derive batted-ball presence, defensive and batter/runner movement counts, and throw chains from each step. Disconnected throws remain separate chains. Empty steps show No actions yet. The selected step retains its name and summary beside All steps.

## Phase 5 navigation and editing

The single left sidebar now uses a compact stage grid. A pinned current-step area provides All steps, a Play step picker, the step summary, and Done editing action. Switching stages remembers the selected play step. The footer advances to the next play step or returns to the overview.

Actions default to task groups: Ball and outcome, Defense, Batter & runner movements, and Throws. Start-cue grouping remains under Step options → Organize actions. Only one action editor opens at a time. Start movement is visible in the routine editor, alongside the resolved preview duration; custom duration stays under Timing options. Navigation does not change authored timing or routes.

New Boards begin at Details and offer Start with contact in an empty play. Existing blank/before-pitch presets remain available. Unsupported small or portrait screens show the existing size notice; the builder is designed for supported desktop/landscape layouts. Timing conflict alerts use warning styling.

Coach review: shared-builder-phase5-manual.md. Automated results are recorded in shared-builder-verification.md.
