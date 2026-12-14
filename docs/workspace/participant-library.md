# Participant Library

The Participant Library renames, reorders and joins participants, and keeps [participant selections](#participant-selections). It works like [every library](/docs/workspace/#how-every-library-works). Renaming changes only the displayed name; the name in your file is kept.

## Opening the library

1. Select a plot to open its [Pane](/docs/visualizations/#visualization-configuration-pane).
2. In the **Participant** or **Participants** section, click **Edit participants & selections**. It opens in a large dialog; the plots behind it follow every edit.

Or click **Prepare** in the header and pick **Participants**. **Close** (`×`) or `Esc` closes it; see [Closing a library](/docs/workspace/#closing-a-library).

## The list and a participant's page

Each row is a participant, in plot order. Beside the list, row for row with it, is who was recorded on what: a column per stimulus, each with its own time scale from 0 to its latest recording end, written under the stimulus name. Each recording is a grey band from where it started to where it ended, so a late start, a short recording or a missing one shows; *not recorded* where there is none. Pointing at a band names its length. With many stimuli the columns scroll sideways.

Click a row: the participant's page opens on the left. The right shows their recordings, one row per stimulus in the same order as the columns, on one time axis, with every fixation drawn at its true length; the gaps between fixations are saccades, blinks and lost tracking. **Fixations** counts them; a recording without any is in bold.

- **Recorded on**: on how many of the stimuli they were recorded. **Recorded for**: all their recordings together.
- **Name**: type to rename; a name another participant has offers **Join**.
- **Name in your file**, when renamed, and **In selections**, the selections that hold them.
- **Made from N names in your file**, for a joined participant: **Show** lists them, each with **Make it its own**.
- **Join into another participant…**: tap the one it joins into; the right shows what the join makes, each stimulus with the one recording it would hold, in amber where both were recorded.

## Joining participants

Join participants recorded as two or more files, such as `P07` and `P07 retake`: **Actions**, **Join several…**, or a participant's page. Their recordings are read as one participant, and **Make it its own** splits one off again; the recordings themselves never move. A join is refused when the recordings overlap on a stimulus; the reason shows beside the join button. On import, two participants whose names differ only in case or in the spaces around them are joined when their recordings do not overlap; otherwise the later one gets a number, such as `p01 (2)`. Each such join or number is listed as a note in the import's details (**Import**, **Current data**), for example `Joined p01 into P01` or `p01 and P01 both recorded Shelf, kept apart as p01 (2)`. A selection that holds any of the joined participants holds the joined one.

## Participant selections

Named participant subsets let each plot show *All participants* or one selection. The button at the top of the list (**All 15 participants**) lists them, with how many plots use each:

- **New selection…**: name it, tick the participants, check, **Create**.
- Open a selection to see its members; **Change members…** ticks them in or out. Its name is renamed in place.
  - A selection may hold no participants: untick them all, or create one with none ticked. Plots that use it show no participants.
  - A participant the selection holds who is no longer in the study stays in it, greyed at the bottom as *Not in this study*. No plot counts them. Untick one in **Change members…** to take it out.
- **Delete** at the end of its page removes the selection at once (the participants stay); plots that used it show all participants again. **Undo** brings it back.
