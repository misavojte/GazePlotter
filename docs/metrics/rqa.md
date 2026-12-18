# Recurrence quantification analysis (RQA) of fixation sequences

Recurrence quantification analysis (RQA) measures how often, and in what pattern, a participant's fixations come back to an Area of Interest (AOI) they were on before. GazePlotter computes three measures. Each is one number per participant and stimulus.

| Metric | One value is | Unit | If no AOI is fixated twice | Command-line id |
| --- | --- | --- | --- | --- |
| [Recurrence rate](#recurrence-rate) | the share of all pairs of fixations that are on the same AOI | % | 0 | `rqaRec` |
| [Determinism](#determinism) | the share of these pairs that belong to a repeated sequence of AOIs | % | no value | `rqaDet` |
| [Laminarity](#laminarity) | the share of these pairs that belong to a run of fixations on one AOI | % | no value | `rqaLam` |

A long stay in one AOI raises all three, because consecutive fixations on the same AOI also recur. High determinism alone therefore does not show that a path was repeated. A participant with fewer than 2 fixations in the sequence has no value for any of the three.

On this page: [what recurs](#recurrence-between-two-fixations), the three metrics in the table above, [which fixations are in the sequence](#the-sequence-of-aois), [values over time](#recurrence-metrics-over-time), [differences from the literature](#rqa-in-gazeplotter-and-in-the-literature).

## Recurrence between two fixations

Two fixations recur when they are on the same AOI. Their positions inside the AOI, their distance and their durations do not matter. Each pair counts once, and a fixation is not paired with itself.

In the [Recurrence Plot](/docs/visualizations/recurrence-plot/), each recurring pair is a filled cell, and filled cells next to each other form lines. Determinism counts the cells on diagonal lines, laminarity those on horizontal and vertical lines.

The metrics match the plot only when its **Recurrence** is set to *AOI*. A new plot starts with *Fixed distance*. For *Fixed distance* and *Fixed grid*, GazePlotter computes no RQA metrics. The other plot settings that must match are under [Numbers for the plot](/docs/visualizations/recurrence-plot/#numbers-for-the-plot).

These sequences show what each measure reacts to, all with **Min line** 2:

| Sequence of AOIs | Recurrence rate | Determinism | Laminarity | What happens |
| --- | --- | --- | --- | --- |
| A B C D E | 0% | no value | no value | nothing recurs |
| A B C A B C | 20% | 100% | 0% | a path is repeated |
| A B A B A B A B A B | 44.4% | 100% | 0% | gaze alternates and never stays on one AOI |
| A A A A A A A A A A | 100% | 97.8% | 97.8% | one long stay |
| A A B A | 50% | 0% | 33.3% | a short return to an AOI where gaze had stayed |

## Recurrence rate

Recurrence rate is the percentage of all pairs of fixations in which both fixations are on the same AOI.

> Recurrence rate = 100 × 2R / (N × (N − 1))

N is the number of fixations in the sequence. N × (N − 1) / 2 is the number of pairs. R is the number of pairs that recur.

> A, A, B, B, A, A has N = 6 and 15 pairs. The four fixations on A form 6 recurring pairs and the two on B form 1, so R = 7. Recurrence rate is 100 × 7 / 15 = 46.7%.

- Unit: %.
- At the edge of a time range: in the sequence if any part is inside. Bins are [numbers of fixations](#recurrence-metrics-over-time), not times.
- Overlapping AOIs: [not computed](#the-sequence-of-aois) where two shown AOIs share a fixation.
- No value when: the sequence has fewer than 2 fixations, for example because [no fixation can be judged by an outline](#the-sequence-of-aois). Without any recurrence the value is 0.
- Across participants: the mean of one value per participant, zeros included.
- Parameters: [Fixations in no AOI](#the-sequence-of-aois).

With fewer and larger AOIs, more pairs recur. Compare recurrence rates only between recordings with the same AOIs.

## Determinism

Determinism is the percentage of recurring pairs that lie on diagonal lines of the recurrence plot. A diagonal line is a part of the sequence that occurs again later: the same AOIs in the same order, fixation by fixation.

> Determinism = 100 × D / R

D is the number of recurring pairs on diagonal lines of at least **Min line** pairs. R is the number of all recurring pairs.

> In A, A, B, B, A, A, the first A, A occurs again at the end. The pairs (1, 5) and (2, 6) form one diagonal line, so D = 2. With R = 7, determinism is 28.6%.

- Unit: %.
- At the edge of a time range: in the sequence if any part is inside. Bins are [numbers of fixations](#recurrence-metrics-over-time), not times.
- Overlapping AOIs: [not computed](#the-sequence-of-aois) where two shown AOIs share a fixation.
- No value when: no two fixations recur, or the sequence has fewer than 2 fixations.
- Across participants: the mean of one value per participant, those without a value left out.
- Parameters: **Min line** (2 to 20, default 2), [Fixations in no AOI](#the-sequence-of-aois).

Two very different behaviors give high determinism:

- a path that is repeated, such as A, B, C, A, B, C
- a long stay: three fixations in a row on one AOI already form a diagonal line of 2

To tell them apart, read laminarity too. It is 0% for a repeated path without stays, and high for a long stay. In the Recurrence Plot, set **Highlight** to *Diagonal lines*: the lines of a stay lie right beside the main diagonal.

A higher **Min line** counts only longer repetitions and gives lower values. Report it.

## Laminarity

Laminarity is the percentage of recurring pairs that lie on horizontal or vertical lines of the recurrence plot. Such a line means that one fixation recurs with several consecutive fixations on one AOI, so a long stay gives a high value.

> Laminarity = 100 × (H + V) / (2R)

H is the number of recurring pairs on horizontal lines, and V the number on vertical lines, each line of at least **Min line** pairs. R is the number of all recurring pairs. A pair can lie on a horizontal and a vertical line at once and then counts in both H and V, hence 2R.

Horizontal and vertical are meant as in the half of the Recurrence Plot below its diagonal, where each cell pairs an earlier fixation with a later one:

- Horizontal: an earlier fixation recurs with several consecutive later ones, as when gaze comes back and stays.
- Vertical: a later fixation recurs with several consecutive earlier ones, as when gaze stays first and comes back briefly.

Anderson et al. (2013) draw the half above the diagonal, so their vertical lines are the horizontal ones here. Laminarity is the same.

> In A, A, B, B, A, A, fixations 1 and 2 each recur with 5 and 6: 4 pairs on horizontal lines. Fixations 5 and 6 each recur with 1 and 2: 4 pairs on vertical lines. With R = 7, laminarity is 100 × 8 / 14 = 57.1%.

- Unit: %.
- At the edge of a time range: in the sequence if any part is inside. Bins are [numbers of fixations](#recurrence-metrics-over-time), not times.
- Overlapping AOIs: [not computed](#the-sequence-of-aois) where two shown AOIs share a fixation.
- No value when: no two fixations recur, or the sequence has fewer than 2 fixations.
- Across participants: the mean of one value per participant, those without a value left out.
- Parameters: **Min line** (2 to 20, default 2), [Fixations in no AOI](#the-sequence-of-aois).

Anderson et al. (2013) read laminarity as a sign that specific areas are repeatedly fixated, for example when an observer returns to an area to scan it in more detail. Alternating between two AOIs does not raise it: A, B, A, B has a laminarity of 0%.

## The sequence of AOIs

All three metrics read the same sequence: one entry per fixation, in the order of time. Consecutive fixations on one AOI stay separate entries. Saccades, blinks and lost gaze are ignored.

**Fixations in no AOI** decides which fixations are in the sequence:

- *Skip* (default): only fixations on AOIs. A, No AOI, A becomes A, A.
- *Skip Outside the stimulus*: No AOI stays and counts like an AOI. Fixations off the picture or video are taken out. This option is offered only if the study has a picture or video of known size.
- *Keep*: No AOI and Outside the stimulus both stay, as two places of their own. Two fixations on No AOI then recur, even if they are far apart on the picture, so long stretches on the background can raise all three metrics.

An [AOI selection](/docs/workspace/aoi-library/#aoi-selections) counts fixations on the AOIs it leaves out as No AOI. With *Skip* they are not in the sequence.

Each fixation counts on [the AOI it was on longest](/docs/methods/counting/#which-aoi-a-fixation-counts-on). A fixation without a gaze position cannot be judged by an outline. On a stimulus where an AOI counts by outlines, such a fixation is left out, unless your file marks it on an AOI that counts by marks. If it is not known where on the screen the picture was shown, no fixation can be judged by an outline, and the sequence can be empty.

The three metrics are not computed on a stimulus where two shown AOIs hold the same fixation at the same time. The plot then names the two AOIs and how many fixations they share. Pick an AOI selection without one of the two. [Metrics that are not computed](/docs/metrics/#metrics-that-are-not-computed) says how to find the fixations.

When a time range takes every occurrence of an event (each time the event happened), fixations of different occurrences are never paired. The pairs of all occurrences are added up and divided once.

## Recurrence metrics over time

Over time, a bin of a recurrence metric is a number of consecutive fixations, not a length of time. In the metric's settings:

- **Over time**: turn it on to get one value per bin.
  - **Bin (fixations)**: how many fixations one value is computed from. At least 2, default 20.
  - **Step (fixations)**: how many fixations later the next bin starts. Default 20. A step smaller than the bin gives overlapping bins.

Fixations that **Fixations in no AOI** takes out are not counted. Only full bins are computed. A participant with fewer fixations than **Bin (fixations)** has no value, and a shorter rest at the end is left out.

Small bins give coarse values. A bin of 5 fixations has 10 pairs, so one recurring pair more or less changes recurrence rate by 10 percentage points.

[Metric Timeline](/docs/visualizations/metric-timeline/) draws the values over time. [Stimulus Comparison](/docs/visualizations/stimulus-comparison/), [Metric Matrix](/docs/visualizations/metric-matrix/) and [Metric Correlation](/docs/visualizations/metric-correlation/) draw one value per participant and stimulus. The recurrence metrics have no value per AOI, so AOI Comparison and AOI Timeline do not offer them.

## RQA in GazePlotter and in the literature

The formulas are those of Anderson et al. (2013), who extended RQA to fixation sequences and also used a minimum line length of 2. Three things differ:

- In their study, two fixations recur when they lie within a radius of each other. The article also describes a grid, and regions of interest as a refinement of the grid. In GazePlotter's metrics, two fixations recur when they are on the same AOI. Values of the two kinds cannot be compared.
- GazePlotter does not compute their fourth measure, the center of recurrence mass (CORM).
- GazePlotter does not compute cross-recurrence, which compares two participants. For that, use [scanpath similarity](/docs/metrics/scanpath-similarity/).

In a paper, report the AOIs, **Min line** and **Fixations in no AOI**.

Varjo and time-series CSV files hold no fixations: each run of samples on one AOI is read as one fixation. Do not report RQA of such files as RQA of fixations.

## References

Anderson, N. C., Bischof, W. F., Laidlaw, K. E. W., Risko, E. F., & Kingstone, A. (2013). Recurrence quantification analysis of eye movements. *Behavior Research Methods*, 45(3), 842-856. [https://doi.org/10.3758/s13428-012-0299-5](https://doi.org/10.3758/s13428-012-0299-5)
