# Metric Correlation: correlation matrix of eye-tracking metrics

Metric Correlation is a plot of the correlation between every pair of chosen metrics, across participants on one stimulus. A cell is one pair: red where participants with more of one metric also have more of the other, blue where they have less. The coefficient is Spearman's ρ or Pearson's r, from −1 to 1.

The plot describes and does not test. It gives no p values, no [confidence intervals](/docs/guide/words/) and no correction for many pairs.

On this page: [reading the plot](#reading-the-plot), [names and numbers that do not fit](#names-and-numbers-that-do-not-fit), [no coefficient](#no-coefficient), [one participant who makes a correlation](#a-coefficient-made-by-one-participant), [the ten default metrics](#the-ten-default-metrics), [settings](#settings), [how it is computed](#how-it-is-computed), [report](#report).

![Metric Correlation as a scatterplot matrix on the Yarbus Remember clothes stimulus: five metrics in rows and columns, a small scatter plot with one dot per participant for each pair below the diagonal, and Spearman coefficients above it.](/docs/images/metric-correlation.webp)

| | |
| --- | --- |
| Answers | Do participants with a higher value of one metric also have a higher value of another? |
| Shows | One stimulus; all participants, a selection or a group. Each participant is one point |
| Metric | Two or more with one number per participant; [ten by default](#the-ten-default-metrics) |
| Left out | From the whole plot: participants with no fixation on the stimulus, participants who lack the event that the [time range](/docs/visualizations/#time-range) starts or ends at, and everyone outside the chosen group or selection. From one cell: participants without a value for one of its two metrics. A participant with fixations on the stimulus but none in the time range stays in, with 0 for counts and dwell time |
| Not drawn when | Fewer than two metrics are picked; no participant is left; the AOIs [cannot give one of the metrics](/docs/metrics/#metrics-that-are-not-computed), even if they can give the others; the scatterplot matrix is too small for its cells |

## Reading the plot

Rows and columns are the same metrics, so every pair appears twice, on both sides of the empty diagonal.

| View | Mark | Meaning |
| --- | --- | --- |
| *Heatmap matrix* | Color | Blue for −1, white for 0, red for 1. The scale is always the same, also in exported figures |
| *Heatmap matrix* | Number | The coefficient, written without the zero: *.83* is 0.83. Shown only [where the column names fit](#names-and-numbers-that-do-not-fit) |
| *Heatmap matrix* | Blank cell | No coefficient. A coefficient near 0 is white too; hover the cell to tell them apart |
| *Scatterplot matrix (SPLOM)* | Dots below the diagonal | One participant each: across, the metric of the column; up, the metric of the row |
| *Scatterplot matrix (SPLOM)* | Number above the diagonal | The coefficient; red from .50 up, blue from −.50 down. A dash means no coefficient |
| *Scatterplot matrix (SPLOM)* | Diagonal | The unit of the metric, or its name if it has no unit |

### Names and numbers that do not fit

When the names of the metrics do not fit above the columns, the plot leaves them out, and the heatmap matrix prints no numbers. The columns are then in the same order as the rows. At the size of a new plot, the names do not fit even with five metrics. To bring names and numbers back, make the plot larger or pick fewer metrics. The scatterplot matrix prints its coefficients also without the names.

### Dots and the number of participants

Each small scatter plot runs from the smallest to the largest value of the metric and has no numbers on its axes. Dots far apart can be a small difference.

The title under the figure names the method and the number of participants:

- *N = 13*: the participants in the plot.
- *N = 12 of 13*: the time range left one out.
- *min pairwise n = 9*: some cells rest on fewer participants, the fewest on 9. Hover a cell to see its **Pairs (n)**.

Participants with no fixation on the stimulus are not counted, not even in the second number of *N = 12 of 13*.

### No coefficient

- *Too few pairs (n &lt; 3)*: fewer than 3 participants have a value for both metrics.
- *Undefined: a metric is constant*: everyone has the same value.

In the demo study, the first fixation of all 13 participants on *Promo video* starts at time 0. Time to first fixation is then 0 for everyone and has no coefficient with any metric.

### A coefficient made by one participant

In the demo study, on *Yarbus Free viewing*, Time to first fixation is 0 for 12 of 13 participants and 173 ms for Joost. Its correlation with Determinism is −.46 and comes from Joost alone. The scatterplot matrix shows this; the heatmap matrix does not.

Hovering a dot does not say whose it is. To find out, hover the person in another plot, such as a row of [Metric Matrix](/docs/visualizations/metric-matrix/): their dots get a ring here, see [linked hovering](/docs/visualizations/#linked-hovering).

## The ten default metrics

All are taken over the whole stimulus, not per AOI.

- The [AOI selection](/docs/workspace/aoi-library/#aoi-selections) changes five of them: [Visit count](/docs/metrics/counts-latency/#visit-count), [Visit duration](/docs/metrics/durations/#visit-duration), and [Recurrence rate, Determinism and Laminarity](/docs/metrics/rqa/).
- It does not change the other five: [Absolute dwell time](/docs/metrics/durations/#absolute-dwell-time), [Fixation count](/docs/metrics/counts-latency/#fixation-count), [Fixation duration](/docs/metrics/durations/#fixation-duration), [Time to first fixation](/docs/metrics/counts-latency/#time-to-first-fixation) and [First fixation duration](/docs/metrics/durations/#first-fixation-duration).

Ten metrics make 45 pairs. If none were related, about 2 of them would still have p &lt; .05 by chance. Pick only the metrics your question needs.

Some of these metrics are related by arithmetic, so a high coefficient between them says little about the participants. Over the whole recording, Absolute dwell time is Fixation count × Fixation duration, and also Visit count × Visit duration. On *Yarbus Free viewing*, Absolute dwell time and Fixation count correlate at .89.

## Settings

- **Metrics**: any metric with one number per participant, in the order of the metric library. A metric with one value per AOI or in time bins is not offered. To correlate a metric of one AOI, click **Edit metric library** and add it [as **One AOI**](/docs/metrics/#one-value-per-aoi-or-one-number).
- **Coefficient**:
  - *Spearman* (default): compares the order of the participants, so an extreme value counts only as the highest or lowest. Keep it unless you have a reason for Pearson.
  - *Pearson*: how well a straight line fits. One extreme value can make or hide the correlation. Take it when your question is about a straight line and the scatterplot matrix shows no extreme values.
- **View**: *Heatmap matrix* (default) or *Scatterplot matrix (SPLOM)*. Look at the scatterplot matrix before you report a coefficient.
- **Areas of Interest**: *All* (default) or a saved selection. Fixations only on AOIs left out count as *No AOI*.

**Stimulus**, [**Participants**](/docs/visualizations/#participants) and the [time range](/docs/visualizations/#time-range) work as in every plot. Latencies count from the start of the range.

## How it is computed

Each participant first gets one value per metric. A participant without a value for one of the two metrics is left out of that pair only, so two cells can rest on different people. A coefficient needs at least 3 participants with a value for both metrics.

```txt
r = Σ (x − mean x)(y − mean y) / sqrt( Σ (x − mean x)² × Σ (y − mean y)² )
```

Here x and y are a participant's values of the two metrics, and the sums run over the participants in the pair. Spearman's ρ is the same formula on ranks: the smallest value is 1, the next 2, and so on. Participants with equal values share the mean of their ranks.

For p values, click **Download data** and test the [exported values](/docs/export/metric-data/) in a statistics program. Correct for the number of pairs you look at.

The color scale is fixed, so plots of two groups can be compared by eye. GazePlotter does not test whether two coefficients differ: see [what you may claim](/docs/guide/compare-groups/#what-you-may-claim).

## Report

Give the coefficient and its name, n for the pair, the stimulus, the time range, and how many pairs you looked at. For visits and recurrence, name the AOIs. A sentence to adapt:

> On Yarbus Free viewing, fixation count and absolute dwell time correlated across participants (Spearman's ρ = .89, n = 13). All 13 participants had fixations on the stimulus. The correlation was not tested.

See [what to report](/docs/guide/paper/#what-to-report) for the rest.
