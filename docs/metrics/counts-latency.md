# Fixation Counts & Latency

Count-based metrics quantify how often a participant returns to or interacts with specific regions, while latency metrics measure the speed of initial attraction via Time to First Fixation (TTFF, also called entry time or first fixation latency). For latency on the eye-movement type axis (time to first saccade, i.e. saccadic latency), see [Eye-movement Type Metrics](/docs/metrics/eye-movement).

## Output Shape and Projections Translation

All count and latency metrics on this page output an `aoi-vector` (an array of values mapping to each active AOI, plus No AOI, Outside the stimulus and any-fixation slots; see [No AOI, Outside the stimulus and No gaze position](/docs/workspace/aoi-library#no-aoi-outside-the-stimulus-and-no-gaze-position)). Using GazePlotter's projection algebra, you can translate this raw vector into a scalar, making count and latency metrics compatible with different visualizers.

### 1. Vector Passthrough (`aoi-vector`)
You can pass the vector through directly to analyze the values for all Areas of Interest (AOIs) simultaneously:
- **Identity (`identity-aoi-vector`)**: Outputs the array of counts or latencies for all active AOI slots.

> **Visualizer Compatibility**: Passing the raw vector through allows you to select the metric in the [AOI Comparison](/docs/visualizations/aoi-comparison) plot (non-windowed, aggregate) or the [AOI Timeline](/docs/visualizations/aoi-timeline) (windowed, timeseries). Note that `timeToFirstFixation` forbids windowing and is incompatible with the AOI Timeline.

### 2. Translating Vector to Scalar (`scalar`)
You can reduce the vector into a single numerical value:
- **Pick AOI (`pick-aoi`)**: Extracts the value of a single target AOI (e.g. Fixation Count on AOI A).
- **Pick Any Fixation (`pick-any-fixation`)**: Extracts the total stimulus-wide value from the `anyFixation` sentinel slot.
- **Aggregate AOIs (`aggregate-aoi`)**: Reduces all active AOI cells into a single scalar using a reducer (`max` or `min`).

> **Visualizer Compatibility**: Projecting a count/latency vector into a scalar allows you to select it in the [Metric Correlation](/docs/visualizations/metric-correlation) plot (non-windowed, aggregate) or the [Metric Timeline](/docs/visualizations/metric-timeline) plot (windowed, timeseries).

## Metric Recipes

GazePlotter supports five core recipes for counts, detection and latencies:

### 1. Fixation Count (`fixationCount`)
The total number of separate fixations landing within each Area of Interest (AOI).

- **Raw Shape**: `aoi-vector`
- **Unit**: `count`
- **Windowing**: Supported. Each fixation is counted once, in the window holding its midpoint, so the counts still add up to the total when windows do not overlap. With sliding windows a fixation appears in several of them.
- **Measurement class**: Extensive (additive total). Across participants, show a per-participant mean or a cohort total (the group's combined fixation count).
- **Scientific Meaning**: Indicates the importance or relevance of an AOI. A higher fixation count suggests that the region was repeatedly inspected or required substantial visual attention.

### 2. Visit Count (`visitCount`)
The number of times a participant entered and exited an AOI. A visit consists of a sequence of one or more consecutive fixations within the same AOI.

- **Raw Shape**: `aoi-vector`
- **Unit**: `count`
- **Windowing**: Supported. A window counts the visits among the fixations whose midpoint falls inside it. A visit whose fixations fall on both sides of a window boundary counts in each of those windows, so per-window visit counts can add up to more than the whole-recording count.
- **Invariants**: Consecutive fixations in the same AOI are collapsed into a single visit. Gaze must leave the AOI (to another AOI or to no AOI) and return for a new visit to be counted. No AOI and Outside the stimulus are two regions, so a step from one to the other starts a new visit.
- **Measurement class**: Extensive (additive total). Across participants, show a per-participant mean or a cohort total (the group's combined visits).
- **Scientific Meaning**: Reflects search-and-compare behaviors. A high visit count with short visit durations suggests the participant was toggling back and forth to compare information across regions.

### 3. Time to First Fixation (`timeToFirstFixation` / TTFF)
The elapsed time (in milliseconds) from time 0 of the stimulus timeline, or from the start of the time range, until the onset of the very first fixation landing within a target AOI. What time 0 is depends on the source; see the time-base note under [Time to First Eye Movement](/docs/metrics/eye-movement/). With **From when the AOI is visible** on, each AOI has its own clock instead (see Parameters below).

- **Raw Shape**: `aoi-vector`
- **Unit**: `ms`
- **Windowing**: Forbidden (`supportsWindowing: false`). Latency is a stimulus-lifetime concept. A rolling window would calculate "time to first fixation within this window" (which is just relative entry latency), which violates the standard eye-tracking definition.
- **Invariants**: AOIs never fixated return `NaN`, which CSV export writes as an empty cell. With a time range set, the clock starts at the start of the range: the first fixation on the AOI in the range reports its onset minus the range start, and one already in progress when the range starts reports 0. (Before 1.11 the onset since time 0 was reported, which cannot express a latency within a time range that starts at a different moment in each recording.)
- **Parameters**:
  - **From when the AOI is visible** (checkbox, off by default): counts each AOI from the moment it first became visible within the time range, while the participant was recorded. A fixation already on the AOI when it appears counts as 0, and an AOI never visible has no value. On a still picture every AOI is visible from the start, so the AOI values do not change. Use it on a video where AOIs appear at different moments; without it, an AOI that appears late looks slow to be found.
    - Figure qualifiers read *from AOI visible*.
    - No AOI and Outside the stimulus have no value, since they never become visible.
    - The projections across AOIs (first-reached AOI, last-reached AOI) are not offered, since they would compare clocks that start at different moments.
    - Not computed on a video stimulus where a shown AOI is counted by the marks in your file, since its visibility is not known; see [Metrics that are not computed](/docs/metrics#metrics-that-are-not-computed). [Visible Time](/docs/metrics/durations#7-visible-time) gives how long each AOI was visible.
- **Measurement class**: Intensive (normalized). A per-participant latency, averaged across participants; latencies do not add into a cohort total.
- **Scientific Meaning**: A measure of visual salience. AOIs with low TTFF values are highly salient and captured the participant's attention first, either due to bottom-up visual features (e.g., high contrast, bright colors) or top-down task goals.

### 4. Was Fixated (`fixated`)
Whether the participant fixated each AOI: 100 if they did, 0 if they did not.

- **Raw Shape**: `aoi-vector`
- **Unit**: `%`
- **Windowing**: Supported. Every fixation overlapping the window counts, and both thresholds apply within the window.
- **Parameters**: **Min fixations** (default 1) and **Min dwell** (ms, default 0). An AOI counts as fixated only when it meets both.
- **Measurement class**: Proportion. Across participants the mean is the share of participants who fixated the AOI, drawn as a proportional bar.
- **Scientific Meaning**: Also called hit ratio or noticed rate. Shows whether an AOI was noticed at all, regardless of how long it was looked at.

### 5. AOIs Fixated (`fixatedAoiCount`)
How many different AOIs the participant fixated at least once: one number for the stimulus.

- **Raw Shape**: `scalar`
- **Unit**: `count`
- **Windowing**: Supported. An AOI counts in every window a fixation on it overlaps.
- **Measurement class**: Intensive. Across participants it is averaged; a sum over participants would count the same AOIs again.
- **Grouping**: AOIs of one displayed name are one AOI, so with AOIs grouped by renames it counts the groups. Fixations in no AOI add nothing.
- **Scientific Meaning**: How much of what there was to look at was looked at. Beside the fixation count it tells searching widely (many AOIs, few fixations each) from looking back (few AOIs, many fixations each).
