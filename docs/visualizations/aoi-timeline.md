# AOI Timeline: attention to each AOI over time

An AOI Timeline shows how the time that participants spent on each Area of Interest (AOI) of one stimulus changes over the course of the recording. Time is cut into bins, equal steps of 500 ms by default. Each AOI is a colored band. By default, its thickness is the time all participants together spent on that AOI in that bin.

On this page: [Reading the plot](#reading-the-plot), [Settings](#settings), [How it is computed](#how-it-is-computed), [Report](#report).

![AOI Timeline of the Yarbus Remember clothes stimulus: time on each AOI in 500 ms bins, summed over participants and drawn as a stream.](/docs/images/aoi-timeline.webp)

| | |
| --- | --- |
| Answers | When was each AOI looked at most? When does attention move from one AOI to another? |
| Shows | One stimulus; all participants, a selection or a group, combined |
| Metric | One with a value per AOI in time bins; *Time on AOI* by default, summed over participants |
| Left out | Participants with no fixation on the stimulus, or without the event that the time range counts from. In late bins, also participants [whose recording has ended](#fewer-participants-in-later-bins) |
| Not drawn when | The AOIs [cannot be stacked](#when-aois-cannot-be-stacked). No participant is left, for example because nobody has the event of the time range. No metric is picked. The plot is too low |

## Reading the plot

| Layout | What to read |
| --- | --- |
| *Stream* | The thickness of a band. How high a band lies means nothing |
| *Distribution* | The height of a block. Each bin puts its largest AOI at the bottom, so the order of the AOIs can change from bin to bin |
| *Ridgeline* | The height of a curve above its own baseline, against the scale bar at the left |
| *Heatmap* | The color of a cell, against the color bar. Each AOI is one row |

- *No AOI* and *Outside the stimulus* come after the AOIs, if they have a value in any bin.
- *Stream* and *Ridgeline* have one value per bin, at the bin's center. The curve between two centers only joins them; it is not measured.
- 0 and no value look the same: no thickness, or a gray cell in *Heatmap*.

### Fewer participants in later bins

A participant counts in a bin only if their recording covers the whole bin. Recordings often end at different times, so the last bins hold fewer people:

- A sum falls toward the end, even if the people who remain look just as much.
- A mean is over the participants still recorded. The last bins can rest on one or two people.

The figure does not show how many are left. In the demo study, all 13 participants are recorded in the first 3500 ms of *Yarbus Remember clothes*, but only 7 in the bin from 10000 to 10500 ms.

To have the same people in every bin, set **End** to a time that all recordings reach.

### Two groups

Pick one group in **Participants**, click **Duplicate**, and pick the other group in the copy. Groups come from a [table of your participants](/docs/workspace/participant-library/#add-a-table).

A sum grows with the size of the group. If your groups differ in size, pick *Relative time on AOI*, or set **Across participants** of *Time on AOI* to the mean. GazePlotter does not test the difference: see [what you may claim](/docs/guide/compare-groups/#what-you-may-claim).

Exported figures do not [share their scales](/docs/visualizations/#shared-scales), even when the plots on the board do. Before you export, type the same **End** into both, so that the time axes match. To match the values too, use **Layout** *Heatmap* and type the same **Scale max**; the other layouts have no **Scale max**.

### Hovering and clicking

- Hovering marks the moment in other plots of the same stimulus, and the other way round: see [linked hovering](/docs/visualizations/#linked-hovering). This does not work when the time axis counts from an event.
- Click an AOI in the legend to highlight it, and click again to undo. *Heatmap* has no legend.

## Settings

- **Metric**, each with bins of 500 ms:
  - *Time on AOI* (default): [dwell time](/docs/metrics/durations/) in the bin, summed over participants.
  - *Relative time on AOI*: the AOI's percentage of the fixation time in the bin, averaged over the participants who have a fixation in that bin.
  - *Fixation count per AOI* and *Visit count per AOI*: summed over participants.
  - **Edit metric library** sets the bins, or adds a metric. **Bin (ms)** is the length of a bin. **Step (ms)** is the distance from the start of one bin to the start of the next.
- **Layout**: *Stream* (default), *Distribution*, *Ridgeline* or *Heatmap*.
  - With *Ridgeline*:
    - **Ridge scale** (1 to 10, default 2.5): the height of the curves.
  - With *Heatmap*:
    - **Scale min** (0) and **Scale max** (*Auto*: the largest value), saved for each stimulus.
      - **Below min color** (gray), if **Scale min** is above 0.
      - **Above max color** (gray), if **Scale max** is set.
    - **Color scale**.
- **Areas of Interest**: *All* (default) or a saved selection. Fixations on AOIs left out of the selection count as *No AOI*.
  - **AOIs only** (off): hides *No AOI* and *Outside the stimulus*. The values of the AOIs stay the same.

A step shorter than the bin makes the bins overlap. One fixation then counts in several bins, and the bins no longer add up to the total.

To show one AOI, click **Edit AOIs & selections** and make a selection with only that AOI. Then pick the selection and tick **AOIs only**.

**Stimulus**, [**Participants**](/docs/visualizations/#participants) and the [time range](/docs/visualizations/#time-range) work as in every plot. If the time range starts at an event, time 0 on the axis is that event in each recording.

### When AOIs cannot be stacked

*Stream* and *Distribution* stack the AOIs, so the values of one bin must add up. They add up only when both of these are true:

- The metric is a dwell time, absolute or relative.
- No fixation lies on two of the shown AOIs.

Counts never add up, because a fixation that passes from one AOI to another counts on both.

When the plot cannot stack the AOIs, set **Layout** to *Ridgeline* or *Heatmap*. If AOIs overlap, you can instead pick an AOI selection without the overlap.

## How it is computed

GazePlotter computes the metric for each participant in each bin, then sums or averages over participants.

- A fixation that crosses the edge of a bin adds to the dwell time of each bin the part inside it. In a fixation count, it belongs to the bin that holds its midpoint. See [fixations at the edge of a time range](/docs/methods/counting/#fixations-at-the-edge-of-a-time-range).
- Bins start at time 0, or at the start of the time range. Only full bins are computed: in a recording of 15232 ms, the last 500 ms bin runs from 14500 to 15000 ms.
- With *Every* occurrence of an event, the occurrences are joined, without the time between them. A tick marks each join.
- If there are more bins than the plot is pixels wide, some bins are not drawn. Make the plot wider or the bins longer.

## Report

Give the metric, the bin and the step, sum or mean over participants, the AOIs, the time range and n. Also say how many people were still recorded in the bins you discuss. A sentence to adapt:

> Time on the AOI Women bodies was longest between 2500 and 3000 ms (3407 ms, summed over all 13 participants in 500 ms bins). From 10000 ms on, at most 7 participants were still recorded.

See [what to report](/docs/guide/paper/#what-to-report) for the rest.
