# Recurrence Quantification Analysis (RQA)

Recurrence Quantification Analysis (RQA) is a non-linear analysis method used to study the dynamical characteristics of scanpaths. By plotting a participant's fixation sequence against itself, GazePlotter identifies recurring visual patterns, periodic revisitations, and dwelling behaviors.

## The Recurrence Plot Foundation

RQA metrics are computed from an underlying **Recurrence Plot**, which is a binary matrix `R` where:

```text
R(i, j) = 1   if fixation i and fixation j land on the same AOI (or the same entry, No AOI or Outside the stimulus, where the sequence keeps them)
R(i, j) = 0   otherwise
```

For details on the visualizer that displays this raw matrix, see [Recurrence Plot](/docs/visualizations/recurrence-plot).

## Output Shape and Projections Translation

All RQA metrics naturally output a `scalar` value representing a global property of the recurrence sequence. Because the raw output is already scalar, no further dimensional projection is required.

### 1. Scalar Passthrough (`scalar`)
You can pass the scalar value through directly to analyze the participant's recurrence rate, determinism, or laminarity:
- **Identity (`identity-scalar`)**: Passes the computed RQA percentage through directly.

> **Visualizer Compatibility**: Passing the raw scalar through allows you to select RQA metrics in the [Metric Correlation](/docs/visualizations/metric-correlation) plot (non-windowed, aggregate) or the [Metric Timeline](/docs/visualizations/metric-timeline) plot (windowed, timeseries). RQA metrics cannot be projected to vectors or matrices, so they are not selectable in plots like AOI Comparison or Transition Matrix.

**Measurement class**: All three RQA metrics are intensive (normalized rates in 0–100%). Each describes one participant's whole scanpath, so across participants they are averaged; a cohort total is not meaningful.

## Metric Recipes

GazePlotter provides three RQA metrics:

### 1. Recurrence Rate (`rqaRec`)
The density of recurrence points in the recurrence plot, representing the percentage of fixation pairs that land on the same AOI.

- **Raw Shape**: `scalar`
- **Unit**: `%`
- **Windowing**: Supported (fixation-windowed).
- **Scientific Meaning**: A general index of how repetitive the scanpath is. Higher recurrence rates indicate a gaze pattern that repeatedly returns to previously visited regions.

### 2. Determinism (`rqaDet`)
The percentage of recurrence points that form diagonal lines parallel to the main diagonal, at least **Min line** points long.

- **Raw Shape**: `scalar`
- **Unit**: `%`
- **Windowing**: Supported (fixation-windowed).
- **Scientific Meaning**: Measures the predictability or regularity of the scanpath. A high determinism score indicates that the participant repeatedly executes the same multi-step sequences of AOI visits (e.g., A &gt; B &gt; C &gt; A &gt; B &gt; C).

### 3. Laminarity (`rqaLam`)
The percentage of recurrence points that form horizontal or vertical lines, at least **Min line** points long. Horizontal and vertical line points are averaged: `LAM = (HL + VL) / 2R`, where `R` is the number of recurrence points.

- **Raw Shape**: `scalar`
- **Unit**: `%`
- **Windowing**: Supported (fixation-windowed).
- **Scientific Meaning**: Indicates the presence of laminar states, where the gaze remains trapped in a specific region or alternates rapidly between overlapping areas. High laminarity points to detailed local inspection or visual dwelling.

## Parameters

All RQA metrics share one parameter:

- **Fixations in no AOI** (default *Skip*; see [Fixations in no AOI](/docs/metrics#fixations-in-no-aoi)):
  - *Keep*: No AOI and Outside the stimulus stay in the sequence, each a state like an AOI, so two No AOI fixations recur. Long stretches on the background then count as recurrence and can raise Recurrence Rate and Determinism.
  - *Skip Outside the stimulus*: fixations off the picture or video are taken out; No AOI stays as a state. Offered only where Outside the stimulus can occur.
  - *Skip*: both are taken out, so the sequence holds only fixations in AOIs.

Determinism and Laminarity also have **Min line** (default 2, range 2 to 20): the shortest line whose points count.

Each fixation is one symbol in the sequence: the AOI it stayed in longest, or No AOI or Outside the stimulus where the setting keeps them. A fixation that passes from one AOI to the next takes the longer piece, and on an exact tie the one it entered first. When shown AOIs share even one fixation on the stimulus, the plot names the AOIs and the number of fixations instead of a value, and suggests an AOI selection without the overlap.

With fewer than 2 fixations in the sequence, all three metrics have no value. With no recurrences, Recurrence Rate is 0, while Determinism and Laminarity have no value.

## Ordinal Windowing (`windowUnit: 'fixations'`)

Unlike duration-based metrics which slide across time in milliseconds, RQA metrics slice the sequence of events using **ordinal windows** (measured in fixations):

- **Window Size**: The number of consecutive fixations to include in each analysis bin (e.g., 50 fixations).
- **Step Size**: The fixation shift between consecutive bins (e.g., 1 fixation).
- **Inner Leaf**: The inner projection must be `identity-scalar`, yielding a `scalar-timeseries` output shape.

> **Ordinal Binning**: RQA bins by fixation position, not by time. The qualifying fixations (after **Fixations in no AOI** has taken some out) form one sequence, and each window is a slice of consecutive positions in it. When the step is smaller than the window the slices overlap, so a fixation belongs to every slice covering its position. Time never enters the binning, which is why the window size is given in fixations.
