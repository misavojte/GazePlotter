# AOI Comparison: one eye-tracking metric per AOI

AOI Comparison is a plot of one metric for every Area of Interest (AOI) on a stimulus. Each AOI has a row, each participant is a dot in it, and a black tick marks the mean. Use it to see which AOI people looked at longer, or which they found sooner.

Someone who never looked at an AOI counts as 0 in its mean dwell time. The same person is missing from its mean time to first fixation.

On this page: [Reading the plot](#reading-the-plot), [Who is in the mean](#who-is-in-the-mean), [Two groups](#two-groups), [Settings](#settings), [Time range](#time-range), [How it is computed](#how-it-is-computed), [Report](#report).

![AOI Comparison of absolute dwell time on the Yarbus Remember clothes stimulus: one row per AOI, one dot per participant, the mean as a black tick with its 95% confidence interval.](/docs/images/aoi-comparison.webp)

| | |
| --- | --- |
| Answers | Which AOI was looked at longest, soonest, most often, or by most people? |
| Shows | One stimulus; all participants, a selection or a group |
| Metric | Any metric with a value per AOI; *Absolute dwell time* by default |
| Left out | From the whole plot: participants with no fixation on the stimulus, participants without the event that the [time range](#time-range) needs, and, when a group or selection is picked, everyone outside it. From the row of one AOI: participants [without a value for it](#who-is-in-the-mean), including those whose value [cannot be known](/docs/methods/counting/#empty-and-0) |
| Not drawn when | No participant is left; no metric is picked; the stimulus has no AOI and **AOIs only** is on; the AOIs [cannot give the metric](/docs/metrics/#metrics-that-are-not-computed); the plot is too small for its rows |

## Reading the plot

| Mark | Meaning |
| --- | --- |
| Row | One AOI. *No AOI* also has a row, and so does *Outside the stimulus* [where it can occur](/docs/methods/counting/#no-aoi-and-outside-the-stimulus) |
| Dot | One participant. With *Fixation duration*, one fixation instead. With *Visit duration*, one visit: one or more fixations in a row on the AOI. Dots are spread across the row only to keep them apart |
| Black tick | The mean of the dots |
| Whiskers | The 95% confidence interval of the mean. If the study were repeated 100 times, about 95 of these intervals would hold the true mean. A row with only one participant has no whiskers. A whisker longer than the axis is cut off at its end |
| Bar | Only with *Was fixated*, in place of dots and whiskers: the percentage of participants who fixated the AOI |
| Empty row | Nobody has a value. A measured 0 is a dot at 0. With bars, an empty row can also mean 0% |

### Who is in the mean

| Metric | Someone who never looked at the AOI |
| --- | --- |
| *Absolute dwell time*, *Relative dwell time*, *Fixation count*, *Visit count* | In the mean, as 0 |
| *Was fixated* | In the percentage, as not fixated |
| *Time to first fixation*, *First fixation duration*, *Fixation duration*, *Visit duration* | Not in the mean |

In the demo study, 3 of 13 participants fixated the AOI *Eye-tracking* on *Promo video*. Its mean time to first fixation, 9349 ms, is over those 3. Its mean dwell time, 116 ms, is over all 13.

Read a mean time to first fixation together with *Was fixated*, which says how many people looked.

Where each participant has their own video, an AOI outlined only on other people's videos has no value for that person in any metric.

The figure does not say how many people are missing from a row. To find out:

1. Point at an empty place in the row. **n =** is the number of dots in its mean.
2. Compare n with the number beside the picked group or selection in **Participants**. The difference is the number of people missing. With *Fixation duration* and *Visit duration*, n counts fixations or visits: compare the number of participants shown after it instead.
3. To see who was recorded on which stimulus, open **Recorded on** in the [participant library](/docs/workspace/participant-library/#what-the-library-shows).

### Two groups

1. [Add a table of your participants](/docs/workspace/participant-library/#add-a-table) with a column for the group.
2. Pick one group in **Participants**.
3. Click **Duplicate**, and pick the other group in the copy.
4. Compare **n =** in both plots before you compare means. People without a group are in neither plot.

GazePlotter does not test the difference: see [what you may claim](/docs/guide/compare-groups/#what-you-may-claim).

On the board, both plots [share one scale](/docs/visualizations/#shared-scales). Exported figures do not. Before you export, type the same **Scale max** into both, no smaller than the largest dot of either.

### Hovering and clicking

- Point at a dot for its participant. Dots with the same value are listed together, up to four names. *P07 × 3* means three dots of one participant.
- Point at an empty place in the row, or at a bar, for n, mean, median, standard deviation (SD) and 95% CI. Where dots are fixations or visits, the number of participants follows n.
- **At pointer** is the value on the axis under the pointer, not a measured value.
- Click an AOI's name to [highlight its row](/docs/visualizations/#highlight-by-name), also in other selected plots of the same stimulus. Click again to undo.

## Settings

- **Metric**: the nine in the table [Who is in the mean](#who-is-in-the-mean), and any metric with a value per AOI that you add with **Edit metric library**, such as *Visible time*. For a metric over time, use [AOI Timeline](/docs/visualizations/aoi-timeline/).
- **Areas of Interest**: *All* (default) or a saved selection. A fixation that is only on AOIs you left out counts as *No AOI*.
  - **AOIs only** (off): hides the rows *No AOI* and *Outside the stimulus*. No other value changes.
- **Statistical overlay**: what is drawn over the dots. Not offered for *Was fixated*.
  - *Mean ± 95% CI* (default).
  - *Mean ± SD*: whiskers of one standard deviation.
  - *Boxplot*: a line at the median, and a box from the first to the third quartile, which holds the middle half of the dots. The whiskers reach the furthest values within 1.5 times the length of the box.
  - *None*: dots only.
- **Order by**: *AOI order* (default), as in the [AOI library](/docs/workspace/aoi-library/), or *Value*, the mean.
- **Direction**: *Ascending* (default) puts the first AOI, or the smallest mean, at the top. *Descending* puts it at the bottom.
- **Orientation**: *Horizontal* (default), or *Vertical* with a column per AOI.
- **Scale min** (0) and **Scale max** (*Auto*: the largest dot or bar). A dot beyond the scale is drawn at its end. A mean beyond the scale is not drawn.

To show one AOI, click **Edit AOIs & selections** and make a [selection](/docs/workspace/aoi-library/#aoi-selections) with only that AOI. Pick it in **Areas of Interest** and tick **AOIs only**. The values of the AOI stay the same.

**Stimulus**, [**Participants**](/docs/visualizations/#participants) and the [time range](/docs/visualizations/#time-range) work as in every plot.

### Time range

A participant whose recording the time range leaves out is in no row, and the axis title says so: *N = 28 of 30*. See [who is left out by a time range](/docs/visualizations/#who-is-left-out-by-a-time-range).

- A participant with no fixation within the range stays in the plot. This person counts as 0 in *Absolute dwell time*, *Fixation count*, *Visit count* and *Was fixated*, and has no value in the other metrics.
- The same holds for someone whose recording ended before the range starts. The figure does not show who this is. To find these people, export [Trial duration](/docs/metrics/durations/#trial-duration): theirs is 0.
- *Time to first fixation* counts from the start of the range.

## How it is computed

The mean is the plain mean of the dots in the row. Each dot's value is defined by its [metric](/docs/metrics/).

With *Fixation duration* and *Visit duration*, the mean is over all fixations or visits, so people with more of them weigh more. **Download data** gives one mean per participant instead. The mean of the exported values therefore [differs from the figure](/docs/metrics/durations/#mean-in-aoi-comparison-and-mean-of-exported-values).

The confidence interval is mean ± t × SE, with Student's t at m − 1 degrees of freedom:

```txt
SE = sqrt( m / (m − 1) × Σ eₚ² ) / n
```

- n is the number of dots.
- m is the number of participants the dots come from.
- eₚ belongs to one participant: the differences of their dots from the mean, added up.

So several fixations of one participant do not count as independent. With one dot per participant, SE is SD / √n.

SD divides by n − 1. Quartiles are interpolated linearly.

## Report

Give the metric and its parameters, the AOIs, the time range, what the whiskers show, and n for every AOI. Say who is not in n. For *Fixation duration* and *Visit duration*, say that the mean is over fixations or visits, not over participants.

For dwell time in two groups, with the made-up groups from [Add a table](/docs/workspace/participant-library/#add-a-table) on *Yarbus Remember clothes*:

> Novices looked at the AOI Visitor face for 665 ms on average (n = 2), experts for 247 ms (n = 2). One expert never looked at it and counts as 0. The other 9 participants have no group and are in neither plot.

For time to first fixation on *Promo video*:

> 3 of 13 participants fixated the AOI Eye-tracking; their mean time to first fixation was 9349 ms.

See [what to report](/docs/guide/paper/#what-to-report) for the rest.
