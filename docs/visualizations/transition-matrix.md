# Transition Matrix: gaze transitions between AOIs

A transition matrix shows how often gaze moves from one Area of Interest (AOI) to another. Each row is the AOI that gaze leaves, each column the AOI it arrives at. A transition is a step from one fixation to the next. Each cell gives the metric as a color and a number: by default, the count of transitions of all participants together.

On this page: [Reading the plot](#reading-the-plot), [0 and empty cells](#0-and-empty-cells), [Settings](#settings), [How it is computed](#how-it-is-computed), [Report](#report).

![Transition Matrix of the Yarbus Remember clothes stimulus: counts of gaze transitions between AOIs, with a color bar under the grid.](/docs/images/transition-matrix.webp)

| | |
| --- | --- |
| Answers | Where does gaze go next from this AOI? Which AOIs are never connected? |
| Shows | One stimulus; all participants, a selection or a group, combined into one matrix |
| Metric | One with a value per pair of AOIs; *Transitions* by default, counted from fixation to fixation and summed over participants |
| Left out | Participants with no fixation on the stimulus, or without the event that the time range counts from. In one cell, also the participants [without a value in that cell](#0-and-empty-cells) |
| Not drawn when | Two shown AOIs [share a fixation](#one-aoi-per-fixation). No metric is picked. There is no AOI to show. With no participant left, the grid stays empty, without a message |

## Reading the plot

| Mark | Meaning |
| --- | --- |
| Row, **From AOI** | The AOI gaze leaves |
| Column, **To AOI** | The AOI gaze arrives at |
| Diagonal | From an AOI to itself: two fixations in a row on the same AOI. A metric counted by visits has no such steps. Its diagonal shows 0, or no value with *Mean transition dwell time* |
| Palest color, no number | 0: the transition could have happened and did not |
| White, no color | No value: there was nothing to measure, or no participant is left |
| Number | The value, where it fits. Values and AOI names that do not fit are left out: hover a cell to read them |

*No AOI* and *Outside the stimulus* have rows and columns of their own after the AOIs, unless the metric skips them (see [Settings](#settings)).

### 0 and empty cells

| Metric | 0 means | No value means |
| --- | --- | --- |
| *Transitions*, *Returns*, *Transition dwell sum* (added in the metric library) | Nobody made this transition or return | The AOI cannot be known, for example an AOI outlined only on other participants' videos |
| *Transition probability* | Gaze left the row's AOI, but never to this column | Nobody left the row's AOI, so the whole row is empty |
| *Transition relative frequency* | Nobody made this transition | Nobody made any transition |
| *Mean transition dwell time* | The transitions followed fixations of 0 ms | Nobody made this transition |

A mean is over the participants who have a value, and the figure does not say how many they are. In the demo study, *Transition probability* on *Yarbus Remember clothes* shows 50% twice in the row *Pictures & map*: to *Room details* and to *No AOI*. Both rest on the one participant of 13 who looked at *Pictures & map*. **Download data** gives every participant's value.

### One AOI per fixation

Each fixation counts for the AOI it was [on longest](/docs/methods/counting/#which-aoi-a-fixation-counts-on). If two shown AOIs share a fixation, the plot names them instead of drawing: *Legend and Visualization share 6 fixations. This plot needs one AOI per fixation.* The check covers every participant over the whole recording, whichever participants and time range the plot shows. Pick an AOI selection with only one of the two, or show them in separate plots.

### Two groups

Pick one group in **Participants**, click **Duplicate**, and pick the other group in the copy. Groups come from a [table of your participants](/docs/workspace/participant-library/#add-a-table).

A sum grows with the number of participants. For groups of different size, pick *Transition relative frequency* or *Transition probability*, or set **Across participants** of *Transitions* to the mean. GazePlotter does not test the difference: see [what you may claim](/docs/guide/compare-groups/#what-you-may-claim).

Exported figures do not [share a color range](/docs/visualizations/#shared-scales), even when the matrices on the board do. Before you export, type the same **Scale max** into both.

### Clicking

Click an AOI's name to highlight the cells from and to it; the other cells turn gray. Click again to undo. Transition Matrix takes no part in [linked hovering](/docs/visualizations/#linked-hovering).

## Settings

- **Metric**: the ready-made [transition metrics](/docs/metrics/transitions/).
  - *Transitions* (default): from fixation to fixation, or between visits. A visit is a run of consecutive fixations on one AOI.
  - *Transition probability*: of the transitions that leave the row's AOI, the percentage that go to the column's AOI.
  - *Transition relative frequency*: the pair's percentage of all transitions.
  - *Mean transition dwell time*: how long gaze stayed on the row's AOI before this transition, by fixation or by visit.
  - *Returns*: how often gaze went from the row's AOI to the column's AOI and came straight back, counted by visits.
  - **Edit metric library** changes a metric or adds one. There, **Fixations in no AOI** decides whether fixations on no AOI and outside the stimulus [are steps of the sequence](/docs/metrics/#fixations-in-no-aoi). By default they are.
- **Areas of Interest**: *All* (default) or a saved selection. Fixations on AOIs left out of the selection count as *No AOI*: a path from A to B through a left-out AOI becomes A to No AOI to B.
  - **AOIs only** (off): hides the rows and columns *No AOI* and *Outside the stimulus*. No value changes, so the visible percentages need not add up to 100%. To take these fixations out of the values, set **Fixations in no AOI** to *Skip* instead.
- **Scale min** (0) and **Scale max** (*Auto*: the largest cell), then **Color scale**, kept for each stimulus. Cells beyond the range are gray, without a number. To change this, set:
  - **Below min color** and **Below min text**, while **Scale min** is above 0.
  - **Above max color** and **Above max text**, while **Scale max** is set.

To see only some AOIs, click **Edit AOIs & selections**, make a selection with them, pick it and tick **AOIs only**.

**Stimulus**, [**Participants**](/docs/visualizations/#participants) and the [time range](/docs/visualizations/#time-range) work as in every plot.

## How it is computed

GazePlotter computes the metric for each participant, then combines them: a sum for *Transitions*, *Transition dwell sum* and *Returns*, a mean for the others.

- The time between the two fixations does not matter, and neither does a blink between them.
- A transition is in a time range only if both of its fixations are, at least in part.
- With *Every* occurrence of an event, no transition runs from one occurrence into the next.

## Report

Give the metric, whether it counts fixations or visits, what happens to fixations in no AOI, sum or mean over participants, the AOIs, the time range and n. With probabilities, also say how many participants left each AOI. A sentence to adapt:

> The 13 participants made 375 transitions between consecutive fixations, including those within one AOI and those from or to no AOI. The most frequent one between two different AOIs led from Women faces to Women bodies (27, made by all 13 participants).

See [what to report](/docs/guide/paper/#what-to-report) for the rest.
