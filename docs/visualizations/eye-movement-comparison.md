# Eye-movement Comparison: fixations, saccades and blinks side by side

Eye-movement Comparison is a plot of one metric for every type of eye movement on a stimulus, such as fixations, saccades and blinks. Each type has a row, and a black tick marks the mean. By default, every single eye movement is a dot. Use it to see how long saccades last, or how much of the time the tracker lost the eyes.

![Eye-movement Comparison of eye-movement duration on the Yarbus Remember clothes stimulus: one row per eye-movement type, one dot per fixation, saccade or other eye movement, the mean as a black tick with its 95% confidence interval.](/docs/images/eye-movement-comparison.webp)

| | |
| --- | --- |
| Answers | How long do fixations and saccades last, how many are there, and how much of the time do they take? |
| Shows | One stimulus; all participants, a selection or a group |
| Metric | Any metric with a value per eye-movement type; *Eye-movement duration* by default |
| Left out | From the whole plot: participants without a fixation on the stimulus, everyone outside a picked selection or group, and recordings that the [time range leaves out](/docs/visualizations/#who-is-left-out-by-a-time-range). From one row, with durations and latencies: participants without an eye movement of that type |
| Counted as 0 | With counts, times and shares: participants without an eye movement of that type, even if their file [could not have any](#a-type-nobody-recorded) |
| Not drawn when | No participant is left; no metric is picked; the plot is too small for its rows |

The plot works like [AOI Comparison](/docs/visualizations/aoi-comparison/), with types in place of AOIs. This page says what differs.

## Reading the plot

- Row: one type, with its name from the [eye-movement type library](/docs/workspace/eye-movement-type-library/). Types joined there are one row. Every type of the study has a row, even if it does not occur on this stimulus.
- Dot: with *Eye-movement duration*, one eye movement. With the other four metrics, one participant.
- Black tick and whiskers: the mean and its [95% confidence interval](/docs/visualizations/aoi-comparison/#reading-the-plot).
- Empty row: nobody has a value. A measured 0 is a dot at 0.

In the demo study, look at the row *EyesNotFound* on *Yarbus Remember clothes*: the times when the tracker did not find the eyes, because of a blink or lost tracking.

- With *Eye-movement duration*, the row has 62 dots from 9 of 13 participants.
- With *Eye-movement count*, it has 13 dots. The 4 people without such a loss count as 0, and the mean is 4.8.

[Point at an empty place](/docs/visualizations/aoi-comparison/#hovering-and-clicking) in a row for n, the mean and the other statistics. Where dots are eye movements, the number of participants follows n. Click a type's name to highlight its row, also in other selected Eye-movement Comparisons and Scarf Plots.

This plot can count more fixations than AOI Comparison, because it also counts fixations without a gaze position. AOI Comparison [leaves them out](/docs/methods/counting/#no-aoi-and-outside-the-stimulus) where AOIs are outlines.

### A type nobody recorded

A row of zeros does not always mean that people made no such movement. Their file may not hold that type: some files, such as a list of fixations in CSV, hold fixations only.

| Files in the study | What the plot shows for saccades |
| --- | --- |
| No file has saccades | No row *Saccade* |
| Some files have saccades, others cannot have them | People from the other files count as 0 in *Eye-movement count*, *Eye-movement time* and *Eye-movement time share*, and lower the mean |
| You switched the classification to [I2MC](/docs/workspace/classification/), which finds fixations only | The row *Saccade* stays. Counts, times and shares are 0; durations and latencies are empty |

In the second case, pick a [selection of participants](/docs/workspace/participant-library/#participant-selections) whose files have the type.

**Classification** in the plot's settings shows whether the recording software or GazePlotter [sorted the gaze into types](/docs/workspace/classification/).

## Settings

- **Metric**: the five [eye-movement metrics](/docs/metrics/eye-movement/), and any metric with a value per type that you add.
  - *Eye-movement duration* (default): the length of each eye movement.
  - *Eye-movement time*: the lengths added up, per participant.
  - *Eye-movement time share*: that time as a percentage of the recording or the time range.
  - *Eye-movement count*: how many there are.
  - *Time to first eye movement*: the time until the first one began. For saccades, this is the saccadic latency, but only if [time 0 is the stimulus onset](/docs/methods/counting/#time-0-and-the-end-of-a-recording).
- **Eye movements**: *All* (default) or a saved selection. The ready-made *Just fixations* leaves one row. To show another single type, click **Edit eye-movement types & selections**, make a selection with only that type, and pick it. Its values stay the same.
- **Order by**: *Type order* (default), as in the library, or *Value*, the mean.

**Statistical overlay**, **Direction**, **Orientation**, **Scale min** and **Scale max** are the [settings of AOI Comparison](/docs/visualizations/aoi-comparison/#settings). **Stimulus**, [**Participants**](/docs/visualizations/#participants) and the [time range](/docs/visualizations/#time-range) work as in every plot.

To compare two groups, make [one plot for each](/docs/visualizations/aoi-comparison/#two-groups).

## How it is computed

The mean is the plain mean of the dots in the row. With *Eye-movement duration* it is a mean over eye movements, so people with more of them weigh more.

**Download data** gives one mean per participant instead, so the mean of the exported values differs from the figure. For *EyesNotFound* above, the plot shows 72 ms, and the mean of the exported values is 80 ms.

An eye movement that crosses the edge of a time range counts by [a rule that depends on the metric](/docs/methods/counting/#fixations-at-the-edge-of-a-time-range).

Confidence interval, SD and quartiles have the [same formulas as in AOI Comparison](/docs/visualizations/aoi-comparison/#how-it-is-computed). The confidence interval does not treat the eye movements of one person as independent.

## Report

Give the metric, the types, who classified the eye movements, the time range, what the whiskers show, and n for every type. For *Eye-movement duration*, say that the mean is over eye movements, not over participants. A sentence to adapt:

> On Yarbus Remember clothes, fixations lasted 297 ms on average (388 fixations) and saccades 31 ms (440 saccades). All 13 participants had both. Means are over single eye movements, as classified by the recording software.

See [what to report](/docs/guide/paper/#what-to-report) for the rest.
