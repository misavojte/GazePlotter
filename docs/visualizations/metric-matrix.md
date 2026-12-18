# Metric Matrix: one value per participant and stimulus

Metric Matrix is a plot of one metric for every recording: a row per participant, a column per stimulus, and the value in the cell. Nothing is averaged over participants. A blank cell has no value, and hovering it says why. This makes it the plot that shows who is missing from a study.

On this page: [reading the plot](#reading-the-plot), [why a cell is blank](#why-a-cell-is-blank), [a 0 that was not observed](#a-0-that-was-not-observed), [settings](#settings), [how it is computed](#how-it-is-computed), [report](#report).

![Metric Matrix of mean fixation duration in the demo study: 13 participants in rows, 4 stimuli in columns, each cell with its value in ms and colored from yellow for 0 to dark red for the longest.](/docs/images/metric-matrix.webp)

| | |
| --- | --- |
| Answers | Who has no usable recording on a stimulus, and why? Whose value stands out? |
| Shows | All stimuli or a selection of them, or the events of one stimulus; all participants, a selection or a group |
| Metric | One with one number per participant; *Fixation duration* of the whole stimulus by default |
| Left out | Participants outside the chosen group or selection. With **Hide empty** on, also participants not recorded on any shown stimulus. Everyone else has a row, with a [blank cell](#why-a-cell-is-blank) where there is no value. A recording that ended before the time range starts is not blank: counts and dwell time [show 0](#a-0-that-was-not-observed) |
| Not drawn when | No metric is picked; no cell has a value; nobody is in the selection; **Columns** is *Events* and the stimulus has no event with a duration |

## Reading the plot

- Rows and columns: participants and stimuli, in the order of their libraries.
- Color: the value. The scale runs from 0 to the largest value in the plot.
- Number: the same value, where there is room. If the numbers are missing, make the plot larger or hover.
- Blank cell: no value. A measured 0 is not blank: it has the first color of the scale and the number 0.
- Gray cell: a value outside the scale you set, see [Settings](#settings).

Numbers in the cells and in the tooltip are rounded to whole numbers from 100 up, to one decimal from 1 to 100, and to two significant digits below 1. **Download data** has more digits.

Hover a cell to see the participant, the stimulus and the value. A blank cell shows its **Status** instead of a value. **Fixations** is the number of the participant's fixations on the stimulus within the time range. Look at it before you trust a value. In the demo study, with the time range starting at 14000 ms, the highest value is 1167 ms, for Joost on *Yarbus Remember clothes*, and it rests on 1 fixation.

## Why a cell is blank

| Status in the tooltip | What it means | What you can do |
| --- | --- | --- |
| *No recording* | No eye movements of this participant on this stimulus: not shown, not imported, or the gaze could not be classified | Look under **Not imported** in **Import**, and see [missing data](/docs/guide/missing-data/) |
| *Recording present, no fixations (capture failure)* | The recording has other eye movements, such as saccades or lost gaze, but no fixation. GazePlotter has not checked the cause | Look at the participant's row in a [Scarf Plot](/docs/visualizations/scarf-plot/) |
| *No time range in this recording* | The event of the time range or of the column is missing, or the range ends before it starts. **Why** says which, such as *no Task 5* | Check the event in the [event library](/docs/workspace/event-library/) |
| *AOI not defined on this stimulus* | The metric is set to one AOI, eye-movement type or event, and this stimulus does not have it | Give AOIs that mean the same thing one name on every stimulus, or pick another metric |
| *Present with fixations, value not computable* | The recording has fixations, but none gives a value: for example none on the AOI whose fixation duration is asked for, or none within the time range | None needed: [empty is the correct value](/docs/methods/counting/#empty-and-0) |
| *Not computed: this metric needs one AOI per fixation* | A transition or recurrence metric, on a stimulus where two AOIs share fixations. The whole column is blank. **Why** names the AOIs and the number of fixations | See [Metrics that are not computed](/docs/metrics/#metrics-that-are-not-computed) |
| *Not computed: this metric needs to know when each AOI is visible* | [Visible time](/docs/metrics/durations/#visible-time), or Time to first fixation counted from when the AOI is visible, on a video with an AOI that counts by [marks from your file](/docs/methods/counting/#which-aoi-a-fixation-counts-on). The whole column is blank | See [Metrics that are not computed](/docs/metrics/#metrics-that-are-not-computed) |

*No recording* and *Recording present, no fixations* make a cell blank for every metric. A count is then blank too, not 0. Most other plots leave these participants out without naming them.

To see only who is missing, keep the default metric and the whole recording. In the demo study no cell is blank: all 13 participants have fixations on all 4 stimuli.

### A 0 that was not observed

With a time range, a recording that ended before the range starts has 0 for counts and dwell time. In the demo study, Margot's recording on *Yarbus Remember clothes* ends at 3750 ms. With **Start** at 5000, her Fixation count there is 0, the same as for someone who was recorded and made no fixation.

To tell the two apart, pick [Trial duration](/docs/metrics/durations/#trial-duration) as the metric. Without an **End**, it is 0 for a recording that had ended. If Trial duration is not in the list, as in the demo study, [add it](/docs/metrics/#add-or-change-a-metric) with **Edit metric library**.

## Settings

- **Metric**: any metric with one number per participant. A metric with one value per AOI or in time bins is not offered. For one AOI, click **Edit metric library** and add the metric [as **One AOI**](/docs/metrics/#one-value-per-aoi-or-one-number).
- **Columns**:
  - *Stimuli* (default): a column per stimulus, over the plot's [time range](/docs/visualizations/#time-range).
    - **Stimuli**: *All* (default) or a saved selection. To show only some stimuli, click **Edit stimuli & selections** and make a selection of them.
  - *Events*: a column per event of one stimulus, such as a task, over the time the event lasts. Only events with a duration become columns. The time range setting is hidden.
    - **Stimulus**: the stimulus whose events are the columns; the first by default.
    - **Events**: *All* (default) or a saved [event selection](/docs/workspace/event-library/).
    - **Occurrence**:
      - *Every* (default): all occurrences, without the time between them.
      - *1st*, *2nd* and so on, up to the 20th at most.
      - *Last*.
- **Scale min** (0) and **Scale max** (*Auto*: the largest value in the plot).
  - With **Scale min** above 0: **Below min color** (gray) for lower values, and **Below min text** (off) to print them.
  - With **Scale max** set: **Above max color** (gray) for higher values, and **Above max text** (off) to print them.
- **Color scale** (*Yellow to red*).
- **Participants**: *All* (default), a selection or a group. To show only some people, make a selection with **Edit participants & selections**.
  - **Hide empty** (off): removes participants not recorded on any shown stimulus. A participant whose recordings have no fixation keeps their row.

[**Participants**](/docs/visualizations/#participants) works as in every plot. When some recordings have no time range, the title under the figure says how many have one, as the smallest and the largest number over the columns: *N = 28 to 30 of 30*.

This plot has no AOI setting: all AOIs of each stimulus count. For a selection of AOIs, use the [metric export](/docs/export/metric-data/).

### Which metric to compare across stimuli

*Fixation duration* is a mean and does not grow with the length of the recording, so it compares stimuli shown for different lengths of time. Counts and dwell time add up: a stimulus shown longer gets higher values in the whole column. Compare them only between stimuli shown equally long, or set one time range for all.

### Two groups

For two groups from a [table of your participants](/docs/workspace/participant-library/#add-a-table), pick one group in **Participants**, click **Duplicate**, and pick the other group in the copy. Two Metric Matrices do not share a scale. Type the same **Scale max** into both before you compare colors. For the mean of each group, use [Stimulus Comparison](/docs/visualizations/stimulus-comparison/). GazePlotter does not test the difference: see [what you may claim](/docs/guide/compare-groups/#what-you-may-claim).

## How it is computed

A cell is the participant's own value of the [metric](/docs/metrics/). For *Fixation duration* it is the mean of their fixations; **Edit metric library** can change it to the median, maximum or minimum.

**Fixations** in the tooltip counts every fixation with any part in the time range. [Fixation count](/docs/metrics/counts-latency/#fixation-count) counts only those whose midpoint lies in it, so it can be lower.

**Download data** opens the metric export with this plot's metric, participants and time range. The export differs from the plot:

- It holds all stimuli.
- With *Events* as columns, it covers whole recordings. Set the range in the export.
- A participant without a fixation on a stimulus has no row for that stimulus.

## Report

Give the number of recordings, how many have no value and why, the metric with its statistic, and the time range. A sentence to adapt:

> All 13 participants had fixations on all 4 stimuli (52 recordings, none missing). Mean fixation duration per recording ranged from 196 ms to 578 ms.

See [what to report](/docs/guide/paper/#what-to-report) for the rest.
