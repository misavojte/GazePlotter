# Stimulus Comparison: one eye-tracking metric across stimuli

Stimulus Comparison is a plot of one metric for every stimulus: a row per stimulus, a dot per participant and a black tick at the mean. Use it when your stimuli are your conditions, such as an easy and a hard map. It can also have [a row per event](#rows-for-events) of one stimulus, such as each task in one screen recording.

On this page: [Reading the plot](#reading-the-plot), [One AOI on several stimuli](#one-aoi-on-several-stimuli), [Stimuli without a row](#stimuli-without-a-row), [Settings](#settings), [Rows for events](#rows-for-events), [How it is computed](#how-it-is-computed), [Report](#report).

![Stimulus Comparison of fixation duration in the demo study: one row per stimulus, one dot per participant, the mean as a black tick with its 95% confidence interval.](/docs/images/stimulus-comparison.webp)

| | |
| --- | --- |
| Answers | On which stimulus did people fixate longer, more often, or find the AOI sooner? |
| Shows | Several stimuli, or the events of one; all participants, a selection or a group |
| Metric | One that is a single number per participant; *Fixation duration* of all fixations by default |
| Left out | From a row: participants without a fixation on that stimulus, recordings that the [time range leaves out](/docs/visualizations/#who-is-left-out-by-a-time-range), and participants without a value. From the whole plot: everyone outside a picked selection or group, and [stimuli without any value](#stimuli-without-a-row) |
| Counted as 0 | With a metric of one AOI: participants who looked at the stimulus but never at that AOI, in counts, dwell time and *Was fixated*. With a metric of one event or one eye-movement type: participants without it, in counts, times and shares |
| Not drawn when | Nobody has a value on any stimulus; no metric is picked; the plot is too small for its rows |

The plot works like [AOI Comparison](/docs/visualizations/aoi-comparison/), with stimuli in place of AOIs. This page says what differs.

## Reading the plot

- Row: one stimulus, in the order of the [stimuli library](/docs/workspace/stimuli-library/).
- Dot: always one participant, also with *Fixation duration*, where the dot is the person's own mean. Every participant weighs the same.
- Black tick and whiskers: the mean and its [95% confidence interval](/docs/visualizations/aoi-comparison/#reading-the-plot).
- Bar: only with *Was fixated* of one AOI, in place of the dots: the percentage of participants who fixated the AOI.
- The dots of one person in different rows are not joined. To follow a person across stimuli, use [Metric Matrix](/docs/visualizations/metric-matrix/).

Rows can hold different people. [Point at an empty place](/docs/visualizations/aoi-comparison/#hovering-and-clicking) in a row: **n =** is the number of participants in its mean. Click a stimulus's name to highlight its row, also in every other selected Stimulus Comparison.

### One AOI on several stimuli

A new study has no metric about a single AOI. To compare one AOI across stimuli, such as the legend on every map, click **Edit metric library** and [add a metric](/docs/metrics/#add-or-change-a-metric) with *One AOI*. The metric finds the AOI by its name, so the AOI must have the same name on every stimulus.

In the demo study, the AOI *Visitor face* gives:

| Stimulus | *Was fixated* | *Time to first fixation* |
| --- | --- | --- |
| Yarbus Free viewing | 100% of 13 | 1006 ms, n = 13 |
| Yarbus Estimate ages | 100% of 13 | 1131 ms, n = 13 |
| Yarbus Remember clothes | 62% of 13 | 7618 ms, n = 8 |

*Promo video* has no such AOI and no row. The mean of *Yarbus Remember clothes* leaves out the 5 people who never looked at the face. Always read a time to first fixation together with *Was fixated*.

### Stimuli without a row

A stimulus on which nobody has a value gets no row. This happens when nobody looked at the stimulus, and in four other cases. The plot's subtitle names the stimulus only in the last two:

- The stimulus does not have the AOI or the event the metric is about. For an eye-movement type that occurs only on other stimuli, this holds for durations and latencies. Counts, times and shares of that type have a row at 0.
- No recording of the stimulus has the event of the time range. The N in the axis title does not count such a stimulus.
- Two of its AOIs share a fixation, and the metric needs one AOI per fixation, such as *Transitions* or *Recurrence rate* by AOI. The subtitle lists the stimulus under *Left out where AOIs share fixations*.
- The metric needs to know when an AOI was visible: *Visible time*, or *Time to first fixation* with **From when the AOI is visible**. On a video, an AOI that counts by [marks from your file](/docs/guide/words/#marks-from-a-file) has no such times. The subtitle lists the stimulus under *Left out where AOI visibility is not known*.

See [metrics that are not computed](/docs/metrics/#metrics-that-are-not-computed).

### Stimuli shown for different times

Counts and dwell time grow with the time a stimulus was on screen. In the demo study, people made on average 44 fixations on *Yarbus Free viewing* and 30 on *Yarbus Remember clothes*. Their recordings lasted on average 14581 and 10324 ms. Compare a share or a duration instead, or set an **End** that every recording reaches.

## Settings

- **Columns**: what each row stands for. With **Orientation** *Vertical* the rows become columns.
  - *Stimuli* (default): one row per stimulus, each over the same [time range](/docs/visualizations/#time-range).
    - **Stimuli**: *All* (default) or a saved [stimulus selection](/docs/workspace/stimuli-library/#stimulus-selections). To show fewer rows, make a selection with the stimuli you want.
  - *Events*: one row per event of one stimulus. See [Rows for events](#rows-for-events).
    - **Stimulus**: the one whose events are the rows; the first by default.
    - **Events**: *All* (default) or a saved [event selection](/docs/workspace/event-library/).
    - **Occurrence**: *Every* (default), *1st*, *2nd* and so on up to the 20th, or *Last*.
- **Metric**: those that give one number per participant, such as *Fixation duration*, *Fixation count*, *Absolute dwell time* and *Recurrence rate*.
- **Order by**: *Stimulus order* (default), as in the library, or *Value*, the mean.

The plot has no **Areas of Interest** setting. A metric uses all AOIs of each stimulus, unless it is about one AOI.

**Statistical overlay**, **Direction**, **Orientation**, **Scale min** and **Scale max** are the [settings of AOI Comparison](/docs/visualizations/aoi-comparison/#settings). [**Participants**](/docs/visualizations/#participants) work as in every plot.

To compare two groups, use [one plot for each](/docs/visualizations/#participants). They [share their axis](/docs/visualizations/#shared-scales) on the board, not in exported figures.

### Rows for events

With **Columns** *Events*, each row is the time during one event, such as *Task 1*, *Task 2* and *Task 3* in one screen recording.

- Only events that last are rows. An instant, such as a click, is never one.
- **Time range** is not shown, because each row has its own.
- On *Every*, the time between the occurrences of an event is [left out](/docs/methods/counting/#several-occurrences-of-an-event).
- A participant without the event has no dot in its row. The axis title then gives the smallest and largest number of people in a row: *N = 28 to 30 of 30*.
- **Download data** does not take these rows over. It opens with whole recordings. To export the values during an event, set the event in its **Time range**.

## How it is computed

Each dot is the metric's value for one participant on one stimulus. The mean is the plain mean of the dots.

Over whole recordings, this mean equals the mean of the values from **Download data** or the [command line](/docs/advanced/headless/). [Event metrics](/docs/metrics/events/) are the exception: an export leaves out the part of an event before time 0 or after the last eye movement. With a time range, plot and export [can differ](/docs/methods/counting/#fixations-at-the-edge-of-a-time-range), because an export is cut at the end of each recording. The export opens with all stimuli, even when the plot shows a selection.

AOI Comparison averages *Fixation duration* [over single fixations](/docs/visualizations/aoi-comparison/#how-it-is-computed) instead. The two plots can therefore show different means for the same stimulus.

The confidence interval is mean ± t × SD / √n, with Student's t at n − 1 degrees of freedom and n the number of participants in the row.

## Report

Give the metric and its parameters, the stimuli, the time range, the overlay, and n for every row. Say if the rows hold different people. A sentence to adapt:

> Mean fixation duration was 403 ms (SD 104) on Yarbus Estimate ages and 288 ms (SD 37) on Yarbus Free viewing. All 13 participants saw both stimuli.

GazePlotter does not test whether stimuli differ. The same people saw both, so a test needs [paired values per participant](/docs/guide/statistics/). See [what to report](/docs/guide/paper/#what-to-report) for the rest.
