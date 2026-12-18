# Metric Timeline: fixation duration and other metrics over time

Metric Timeline is a plot of one eye-tracking metric over time, with a row or a line for each participant. The recording is divided into time bins, and each bin gets one value, such as the mean duration of the fixations in it. By default a bin is 1000 ms long and a new one starts every 100 ms.

As a heatmap, each participant is a row and the color is the value. As an overlay, each participant is a line, and a red line is the mean. Recordings end at different times, so at later times the mean rests on fewer people.

On this page: [reading the plot](#reading-the-plot), [who is in the mean](#who-is-in-the-mean), [two groups](#two-groups), [settings](#settings), [how it is computed](#how-it-is-computed), [report](#report).

![Metric Timeline of average fixation duration on the Yarbus Remember clothes stimulus: one row per participant, time from left to right, colors from yellow for short fixations to dark red for long ones, gray where there is no value.](/docs/images/metric-timeline.webp)

| | |
| --- | --- |
| Answers | When during the stimulus does a metric rise or fall, and for whom? |
| Shows | One stimulus; all participants, a selection or a group |
| Metric | One computed in time bins, with one number per bin; *Average fixation duration* by default |
| Left out | Everyone outside the chosen group or selection, and participants who lack the event that the [time range](#time-range) starts or ends at. A participant not recorded on the stimulus keeps an empty row. The overlay mean at each time leaves out everyone without a value. For counts and summed times such as dwell time, a bin without a fixation is in it [as 0](#who-is-in-the-mean) |
| Not drawn when | No metric is picked; no participant has a time range, for example because nobody has its event; the AOIs [cannot give the metric](/docs/metrics/#metrics-that-are-not-computed); the heatmap is too low for its rows (make it taller, or pick *Overlay*) |

## Reading the plot

The horizontal axis is time, from [time 0](/docs/methods/counting/#time-0-and-the-end-of-a-recording) of each recording. If there is room, the axis title names the bin and the step: *Elapsed time / ms (1000 ms bins, 100 ms step)*.

| View | Mark | Meaning |
| --- | --- | --- |
| *Heatmap* | Row | One participant |
| *Heatmap* | Color | The value at that time. The scale runs from the smallest to the largest value in this plot, not from 0. The title of the color bar names the metric and its unit |
| *Heatmap* | Gray | No value. The bin has nothing to measure (such as a duration without a fixation), the recording has ended, or the participant was not recorded on the stimulus. A measured 0 has the first color of the scale |
| *Overlay* | Gray line | One participant. The vertical axis starts at 0. The line breaks where there is no value |
| *Overlay* | Red line | The mean of the participants who have a value at that time |
| *Overlay* | Red band | The middle half of these participants, from the first to the third [quartile](/docs/guide/words/). No band where only one participant has a value |

The first and the last half bin of a row usually stay gray, because each value is drawn at the middle of its bin. A recording shorter than one bin has an empty row.

### Who is in the mean

The figure does not show how many people are behind the red line. In the demo study, on *Yarbus Remember clothes*, the mean of *Average fixation duration* is 254 ms in the first bin, over all 13 participants. In the bin from 12000 to 13000 ms it is 397 ms, over 4 participants. The other 9 recordings ended before 13000 ms. A rise at the end can come from who is left, without a change in anyone.

For counts and summed times such as dwell time, a participant without a fixation in a bin has 0 there and is in the mean until their recording ends. This includes a participant with no fixation on the stimulus at all, whom other plots leave out. Find such recordings in [Metric Matrix](/docs/visualizations/metric-matrix/#why-a-cell-is-blank) and leave them out with a participant selection.

### Two groups

For two groups from a [table of your participants](/docs/workspace/participant-library/#add-a-table), pick one group in **Participants**, click **Duplicate**, and pick the other group in the copy. Two Metric Timelines never share a scale, and no setting makes them share one. Compare values by hovering, or use **Download data**. GazePlotter does not test the difference: see [what you may claim](/docs/guide/compare-groups/#what-you-may-claim).

### Hovering

Hover to read the participant, the bin and the value. In the overlay, the tooltip shows the line nearest to the pointer. Other plots mark the time and the participant too, see [linked hovering](/docs/visualizations/#linked-hovering). When the axis counts from an event, they mark only the participant.

## Settings

- **Metric**: a new study has two to choose from. **Edit metric library** adds others and changes **Bin (ms)** and **Step (ms)**; see [Add or change a metric](/docs/metrics/#add-or-change-a-metric).
  - *Average fixation duration* (default): the mean duration of the fixations in the bin. 1000 ms bins, 100 ms step.
  - *Fixation count*: the number of fixations in the bin, with the same bin and step.
- **View**:
  - *Heatmap* (default): to see each participant.
    - **Color scale** (*Yellow to red*).
  - *Overlay*: to read the mean of the group.
- **Participants**: *All* (default), a selection or a group. To show only some people, click **Edit participants & selections**, make a selection of them and pick it here.
  - **Hide empty** (off): removes the rows of participants not recorded on the stimulus. A recording without fixations keeps its row.
- **Areas of Interest**: *All* (default) or a saved selection. It changes metrics of visits, transitions and recurrence: fixations only on AOIs left out count as *No AOI*. It does not change the two metrics of a new study, which count all fixations on the stimulus.

**Stimulus**, [**Participants**](/docs/visualizations/#participants) and the [time range](/docs/visualizations/#time-range) work as in every plot.

A metric with one value per AOI is not offered. Add it to the metric library [as **One AOI**](/docs/metrics/#one-value-per-aoi-or-one-number), or use [AOI Timeline](/docs/visualizations/aoi-timeline/). Metrics that cannot be computed in time bins are not offered either: Time to first fixation and other latencies, First fixation duration, Trial duration, Visible time and the similarity metrics.

### Time range

- The first bin starts at **Start**.
- With **Start** and **End** in ms, the axis keeps the time of the recording. With **Start** at 3000, the axis begins at 3000.
- With **Start** at an event, the axis counts from that event in each recording, for example *Time from Task start / ms*. Each row ends where that participant's range ends.
- With an event that happens several times and *Every* occurrence, the occurrences are [joined](/docs/methods/counting/#several-occurrences-of-an-event) without the time between them, for example *Time within Task 3 / ms*. A tick on the axis marks each join. A bin can then hold the end of one occurrence and the start of the next.

## How it is computed

Each participant has bins up to the end of their own recording. A rest at the end shorter than one bin is left out.

How a fixation across the edge of a bin counts [depends on the metric](/docs/methods/counting/#fixations-at-the-edge-of-a-time-range):

- *Average fixation duration* takes every fixation with any part in the bin, at its full length. A value can be longer than the bin.
- *Fixation count* counts a fixation in each bin that holds its midpoint.

In the demo study, Inês has a fixation of 1477 ms on *Yarbus Remember clothes*. The five bins starting at 4100 to 4500 ms hold only this fixation, and each shows 1477 ms.

With a step shorter than the bin, bins overlap. At 1000 ms bins and a 100 ms step, two neighboring bins share 900 ms. Their values are therefore not independent, and counts cannot be added up over the bins. For separate bins, set the step to the length of the bin.

There is no standard bin length, and GazePlotter does not recommend one. A long bin hides short changes; a short bin holds few fixations.

In the overlay, the mean gives every participant the same weight. Quartiles are interpolated linearly.

[Recurrence metrics](/docs/metrics/rqa/) have bins of a number of fixations, not of ms. Each value is drawn from the start of the middle fixation of its bin to the start of the middle fixation of the next bin.

A long recording can have more bins than the plot has pixels across. The plot then computes and draws only every second bin, or every third, and so on. **Download data** holds all of them.

## Report

Give the metric, the bin, the step, the time range, and the number of participants at the start and at the end. For the overlay, say that the line is the mean and the band the middle half of the participants. A sentence to adapt:

> Average fixation duration was computed in bins of 1000 ms with a step of 100 ms. Its mean over participants was 254 ms in the first bin (n = 13) and 397 ms in the bin from 12000 to 13000 ms (n = 4). The other 9 recordings ended before 13000 ms.

See [what to report](/docs/guide/paper/#what-to-report) for the rest.
