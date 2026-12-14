# Dwell Time & Fixation Durations

Duration-based metrics capture the temporal aspect of attention, measuring how long a participant's gaze remained focused on particular Areas of Interest (AOIs) or the stimulus as a whole. The central measure is dwell time (also called total fixation duration or glance duration), complemented by relative and per-fixation duration variants, the length of the trial, and how long each AOI was on screen.

## Output Shape and Projections Translation

All duration metrics output an `aoi-vector` (an array of values mapping to each active AOI, plus No AOI, Outside the stimulus and any-fixation slots; see [No AOI, Outside the stimulus and No gaze position](/docs/workspace/aoi-library#no-aoi-outside-the-stimulus-and-no-gaze-position)). Using GazePlotter's projection algebra, you can translate this raw vector into a scalar, making duration metrics compatible with different visualizers.

### 1. Vector Passthrough (`aoi-vector`)
You can pass the vector through directly to analyze the values for all Areas of Interest (AOIs) simultaneously:
- **Identity (`identity-aoi-vector`)**: Outputs the array of durations for all active AOI slots.

> **Visualizer Compatibility**: Passing the raw vector through allows you to select the metric in the [AOI Comparison](/docs/visualizations/aoi-comparison) plot (non-windowed, aggregate) or the [AOI Timeline](/docs/visualizations/aoi-timeline) (windowed, timeseries).

### 2. Translating Vector to Scalar (`scalar`)
You can reduce the vector into a single numerical value:
- **Pick AOI (`pick-aoi`)**: Extracts the duration value of a single target AOI (e.g. Absolute Dwell on AOI A).
- **Pick Any Fixation (`pick-any-fixation`)**: Extracts the total stimulus-wide value from the `anyFixation` sentinel slot.
- **Aggregate AOIs (`aggregate-aoi`)**: Reduces all active AOI cells into a single scalar using a reducer (`max` or `min`). Offered for Absolute and Relative Dwell Time only.

> **Visualizer Compatibility**: Projecting a duration vector into a scalar allows you to select it in the [Metric Correlation](/docs/visualizations/metric-correlation) plot (non-windowed, aggregate) or the [Metric Timeline](/docs/visualizations/metric-timeline) plot (windowed, timeseries).

## Metric Recipes

GazePlotter provides seven recipes for duration analysis:

### 1. Absolute Dwell Time (`absoluteTime`)
The total cumulative time (in milliseconds) that a participant's gaze dwelled within each active AOI. For an outline that moves on a video, only the part of each fixation the outline covers counts as dwell time on that AOI; the rest of the fixation counts as No AOI.

- **Raw Shape**: `aoi-vector`
- **Unit**: `ms`
- **Windowing**: Supported. Uses sub-bin overlap duration (`frame.duration`) so that fixations spanning across a window boundary only contribute their in-window portions to the respective bins.
- **No AOI and Outside the stimulus**: Fixations in no AOI go to No AOI, or to Outside the stimulus when they lie off the attached picture or video; every fixation also counts in the any-fixation total for the whole stimulus, except one without a gaze position where an AOI outline needs one.
- **Measurement class**: Extensive (additive total). Across participants, show a per-participant mean or a cohort total (the sum of everyone's dwell time).
- **Scientific Meaning**: A general index of visual attention or processing time. Higher values represent a higher volume of information extraction.

### 2. Relative Dwell Time (`relativeTime`)
Dwell time per AOI expressed as a percentage of all the participant's fixation time: in AOIs, in no AOI, and outside the picture or video. The share does not depend on when an AOI was visible, so an AOI shown only briefly has a small share; to compare AOIs shown for different lengths of time, set the dwell time beside [Visible Time](#7-visible-time).

- **Raw Shape**: `aoi-vector`
- **Unit**: `%`
- **Windowing**: Supported. Uses sub-bin overlap duration.
- **Invariants**: Normalised by `anyFixationSlot` total, not the sum across AOI slots (which would double-count multi-tagged fixations and halve the reported percentages).
- **Measurement class**: Intensive (normalized). Each value is already a per-participant share (0–100%), so across participants it is averaged; a cohort total is not offered, because summing shares has no physical meaning. For a group total of attention, use Absolute Dwell Time with its cohort total instead.
- **Scientific Meaning**: Normalises attention across participants with different overall scan durations, making comparison of spatial focus independent of scanning speed.

### 3. Fixation Duration (`fixationDuration`)
The typical length of individual fixations: their mean by default, or the median, max or min.

- **Raw Shape**: `aoi-vector`
- **Unit**: `ms`
- **Windowing**: Supported.
- **Summary statistic**: When you project down to one number (**One AOI** or **Whole stimulus**), a **Summary** control offers mean, median, max or min. Median is the robust choice for the long right tail typical of fixation-duration distributions. The per-AOI vector itself is always the mean; see the note below the table in the [Metrics Library Overview](/docs/metrics).
- **Invariants**: Every fixation overlapping the window counts, and each contributes its full length, not just the part inside the window. The value reads as the typical fixation length around that time.
- **Measurement class**: Intensive (normalized). The value is already a per-participant average, so across participants it is averaged; a cohort total is not meaningful. For total dwell, use Absolute Dwell Time.
- **Scientific Meaning**: Long average fixations are associated with high cognitive load, difficulty in extracting information, or detailed focus. Short average fixations suggest rapid visual exploration.

### 4. First Fixation Duration (`firstFixationDuration`)
The duration (in milliseconds) of the very first fixation recorded within a target AOI.

- **Raw Shape**: `aoi-vector`
- **Unit**: `ms`
- **Windowing**: Forbidden (`supportsWindowing: false`). "First" is a stimulus-lifetime concept; rolling windows would redefine "first" for every bin, which contradicts standard eye-tracking research paradigms.
- **Invariants**: AOIs never fixated return `NaN`.
- **Measurement class**: Intensive (normalized). A single sampled per-participant duration, averaged across participants.
- **Scientific Meaning**: Often interpreted as an index of initial processing depth or "first-pass" cognitive impact upon first landing on an object.

### 5. Visit Duration (`visitDuration`)
The average duration of distinct entries (visits) into an AOI boundary. A "visit" is defined as a sequence of one or more consecutive fixations within the same AOI before the gaze moves to another AOI or to no AOI.

- **Raw Shape**: `aoi-vector`
- **Unit**: `ms`
- **Windowing**: Supported.
- **Summary statistic**: As for Fixation Duration above: mean, median, max or min, offered on the **One AOI** and **Whole stimulus** projections.
- **Invariants**: Collapses consecutive fixations within the same AOI first to calculate distinct visits. 
- **Measurement class**: Intensive (normalized). A per-participant average visit length, averaged across participants. For total dwell, use Absolute Dwell Time.
- **Scientific Meaning**: Measures the cohesion of visual processing. Longer average visit durations imply that once a participant enters a region, they stay to process it thoroughly, whereas short visit durations suggest repeated brief scanning visits.

### 6. Trial Duration (`trialDuration`)
The extent of the participant's gaze record on the stimulus: one number for the stimulus, within the time range when one is set.

- **Raw Shape**: `scalar`
- **Unit**: `ms`
- **Windowing**: Forbidden. Every window would report its own size.
- **Invariants**: From time 0 (or the start of the time range) to the end of the participant's last record on the stimulus (or the end of the range). Time 0 is set by the importer: the participant's first record on the stimulus for most formats, the trial onset where the export gives trial time (SMI BeGaze). No export says when the stimulus left the screen, so time after the last record is not counted. Where the export holds fixations only, the first and last records are fixations, so the time before the first fixation is not counted either. Unlike the fixation time (Absolute Dwell Time on the whole stimulus), it includes saccades, blinks, and gaps, including periods of data loss.
- **Measurement class**: Extensive (additive total). Across participants the sum is the time recorded; the mean is the typical trial length.
- **Scientific Meaning**: The denominator of a rate per second (transitions, returns, or fixations per second of viewing), so that a condition with longer trials does not look busier just for lasting longer. Since it includes data loss, a trial with much data loss gets a lower rate than its valid gaze would give.

### 7. Visible Time
How long each AOI was visible while the participant was recorded, within the time range when one is set. It reads no fixation, so a participant who never looked at the AOI still has a value.

- **Raw Shape**: `aoi-vector`
- **Unit**: `ms`
- **Windowing**: Forbidden. It cannot be split into time windows, so it is not offered in the AOI Timeline or the Metric Timeline.
- **Invariants**: On a still picture, or on a stimulus with no picture or video, every AOI is visible for the whole trial, so the value equals Trial Duration. On a video, an AOI drawn as outlines in the [AOI Library](/docs/workspace/aoi-library) is visible while the video shows, from its first frame to its end, outside the spans marked hidden. When the video starts after the recording (its **starts at** in the [Stimuli Library](/docs/workspace/stimuli-library/#pictures-and-videos)), the time before it does not count. An outline whose first keyframe comes later is visible from the video's first frame unless that time is marked hidden. To have it count from when it appears, select it on the video's first frame and press **Hide from here**, then on the frame where it appears press **Show from here** (see [Video stimuli](/docs/workspace/aoi-library#video-stimuli)); this also sets where Time to first fixation counted from when the AOI is visible starts. An AOI never visible reads 0. No AOI and Outside the stimulus have no value.
- **Not computed**: on a video stimulus where a shown AOI is counted by the marks in your file (such as Tobii AOI hits), because the file does not say when that AOI was on screen. Plots name the AOI and suggest an AOI selection without it; see [Metrics that are not computed](/docs/metrics#metrics-that-are-not-computed).
- **Measurement class**: Extensive (additive total). Across participants, show a per-participant mean or a cohort total.
- **Scientific Meaning**: How long the AOI could be seen. On a video where AOIs come and go, dwell time divided by visible time gives attention per second of exposure, and it separates an AOI that was ignored from one that was barely shown. It is also the check on [Time to First Fixation](/docs/metrics/counts-latency#3-time-to-first-fixation-timetofirstfixation--ttff) counted from when the AOI is visible.
