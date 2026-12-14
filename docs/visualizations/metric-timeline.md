# Metric Timeline

A Metric Timeline shows how an eye-tracking metric changes over the course of a stimulus. The metric is computed in moving time bins, for example the average fixation duration in each 1000 ms bin, stepped forward every 100 ms. Each participant's values are drawn either as one row of a color-coded heatmap or as one line in a line chart, so trends, patterns, and fluctuations in visual attention and processing load become visible over time.

![Metric Timeline card in the workspace: average fixation duration per participant in moving bins over the Yarbus Remember clothes stimulus.](/docs/images/metric-timeline.webp)

| | |
| --- | --- |
| **Scope** | One stimulus, any participant selection |
| **Input** | Fixations on the stimulus, within the time range and AOI selection |
| **Metric Library** | One binned `scalar` metric, computed per participant (see [Metrics](/docs/metrics)) |

## When to Use It

- **Track cognitive processing load**: An increase in average fixation duration over a timeline segment can indicate areas of high visual complexity or cognitive load.
- **Observe search trends**: Track when participants are scanning rapidly (low fixation duration, high count) vs. processing deeply (high fixation duration).
- **Compare participants with the group**: In the *Overlay* view, each participant's line runs against the mean line and the band between the 25th and 75th percentiles.

## Reading the Plot

- **Horizontal axis**: elapsed time in milliseconds. The axis title names the bin and the step, for example *1000 ms bins, 100 ms step*. Each value is placed at the middle of its bin.
- **Heatmap view**: one row per participant. Cell color is the metric value in that bin; the color bar below the plot is titled with the metric's label and unit. Gray cells are bins with no value, such as a bin without fixations or one past the end of a recording.
- **AOI recurrence metrics**: bins over fixations follow the AOI recurrence metric, which needs one AOI per fixation. Where two shown AOIs share fixations on the stimulus, the plot names them and how many instead of drawing, and offers an AOI selection without the overlap.
- **Overlay view**: the vertical axis is the metric value. Every participant is a faint line, the red line is the mean across participants, and the red shaded band spans the 25th to 75th percentile.

## Add a Metric Timeline

1. Load your data: drop the files anywhere on the page, or use **Import**. See [Uploading Data](/docs/upload-data/) for the supported formats.
2. In the rail on the left, click **Add Visualization**, then **Metric Timeline** in the **Metrics** section. When another plot is selected, the new one opens on its stimulus and participants.
3. The pane on the right opens with the plot's settings. Pick the **Stimulus** first, then the **Metric**.

To move, resize, duplicate, or remove the card, see [Plot Manipulation](/docs/workspace/#plot-manipulation).

## Settings

Select the card to open its settings in the **Pane** (a bottom sheet on mobile). The sections, in pane order:

### Stimulus
Choose the stimulus to analyze. Gaze data will be filtered and binned along this stimulus's recorded timeline.
- **Edit stimuli & selections**: Opens the [Stimuli Library](/docs/workspace/stimuli-library/) to manage stimulus files and build stimulus selections.

### Participants
Filter the analysis by participant selection.
- **Included**: *All* or a saved participant selection.
  - **Hide empty**: leaves out participants with no recording on the stimulus.
- **Edit participants & selections**: Opens the [Participant Library](/docs/workspace/participant-library/) to rename, join, and build [participant selections](/docs/workspace/participant-library/#participant-selections).

### Metric
Configure the binned scalar metric to track. The metric must compute a single value per bin (output shape `scalar`, windowing `required`); for how raw metric shapes become windowed scalar projections, see the [Metrics Library Overview](/docs/metrics) and its category pages.
- **Select metric**: A dropdown of all metric instances in the library that satisfy the binned `scalar` contract:
  - *Average fixation duration* (`avgFixationDuration-any-windowed`): Computes the mean duration of fixations landing within each moving bin (see [Durations](/docs/metrics/durations)). This is the default.
  - *Fixation count* (`fixationCount-any-windowed`): Tracks the frequency of fixations per bin (see [Counts & Latency](/docs/metrics/counts-latency)).
- **Edit metric library**: Opens the Metric Library modal where you can customize the **Bin (ms)** and **Step (ms)** parameters (for example 1000 ms bins with a 100 ms step) or define **custom binned scalar metrics**.

### Visualization
Configure the visual presentation. The view decides which further controls appear; they are listed under the view that reveals them.
- **Select view**:
  - *Heatmap*: Renders a grid where rows represent participants and columns represent time bins. Cell color represents the metric value. This is the default.
    - **Color scale picker**: Minimum, middle, and maximum colors of the heatmap intensity gradient.
  - *Overlay*: Renders a line graph where the horizontal axis is time and the vertical axis is the metric value, with one line per participant, the mean line, and the 25th to 75th percentile band.

### Time range
Filter the part of each recording the bins are read from.
- **Start** and **End**, the follow row, **Edit events…** and what the figure says about the range are described under [Time range](/docs/visualizations/#time-range).
- The x-axis counts from Start: with an event at Start, each participant is measured in their own range and placed at the time from their own Start, so all line up on it; the axis title says so, for example *Time from Task start / ms*, or *Time within Task 3 / ms* on *Every*. Each participant ends at their own end of the range. Linked hovering pauses while the axis counts from an event.

### Areas of Interest
Filters which Areas of Interest (AOIs) are active for the metric calculation. No fixations are dropped, and whole-stimulus metrics (the `-any` instances) are unaffected.
- **Included**: *All* or a saved AOI selection; fixations on other AOIs are fixations in no AOI in this plot.
- **Edit AOIs & selections**: Opens the [AOI Library](/docs/workspace/aoi-library/) to customize names, colors, joins, and selections.

### Export
Located at the bottom of the Pane:
- **Download plot**: Opens the [Figure Export](/docs/export/figures/) dialog to save the timeline plot as a PNG or JPG.
- **Download data**: Opens the [Metric Data](/docs/export/metric-data/) export preset to this plot's metrics, stimulus, participant selection, time range and AOI selection.

## Interactivity

- **Bin under the pointer**: Hovering marks the bin at the pointer; in the *Overlay* view, the hovered participant's line is emphasised. The tooltip shows the **Participant**, the **Bin** (start to end in ms), and the value under the metric's axis label, or *No data*.
- **Linked hovering**: The hovered moment and participant are marked in the other plots of the workspace, and moments and participants hovered elsewhere are marked here, see [Linked Hovering Across Plots](/docs/visualizations/#linked-hovering-across-plots).

## Related

- [AOI Timeline](/docs/visualizations/aoi-timeline/): how attention is split between AOIs over time, instead of one metric.
- [Scarf Plot](/docs/visualizations/scarf-plot/): the raw AOI sequence behind the binned values.
- [Metric Matrix](/docs/visualizations/metric-matrix/): one whole-recording value per participant and stimulus, without bins.
