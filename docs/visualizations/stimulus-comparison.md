# Stimulus Comparison

Stimulus Comparison puts one metric side by side for every stimulus: one row per stimulus, one dot per participant, with the mean across participants. It answers questions between stimuli ("did the harder map take more fixations?"), where [AOI Comparison](/docs/visualizations/aoi-comparison/) compares the AOIs of one stimulus.

![Stimulus Comparison card in the workspace: fixation duration per stimulus of the demo data for all participants, one dot per participant, mean with 95% CI.](/docs/images/stimulus-comparison.webp)

| | |
| --- | --- |
| **Scope** | Any stimulus selection, any participant selection |
| **Input** | One metric that is one number per participant and stimulus |
| **Metric Library** | Used: any `scalar` metric that is not windowed; *Fixation duration* over all fixations by default |

## When to Use It

- **Compare conditions**: When each stimulus is a condition or a task, read the metric across them in one plot.
- **Compare cohorts**: Put two plots side by side with different participant selections.
- **Summarise a study**: The mean and its 95% confidence interval per stimulus is the figure most reports need.
- **Spot an odd stimulus**: One that sits apart from the rest, or one with few dots, is worth a look in the [Metric Matrix](/docs/visualizations/metric-matrix/).

## Reading the Plot

- **Rows**: one per stimulus (columns in *Vertical* orientation), in the order of the [Stimuli Library](/docs/workspace/stimuli-library/) by default. A stimulus on which no participant has a value has no row, for example one without the AOI the metric is about. A transition, scanpath or AOI recurrence metric has no row on a stimulus where two AOIs share fixations; the plot's subtitle lists those stimuli under **Left out where AOIs share fixations**. Likewise, Visible time and Time to first fixation counted from when the AOI is visible have no row on a video stimulus where a shown AOI is counted by the marks in your file, listed under **Left out where AOI visibility is not known**. See [Metrics that are not computed](/docs/metrics#metrics-that-are-not-computed).
- **Dots**: one per participant, the metric's value for that participant on that stimulus. A participant with no fixation on a stimulus was not shown it and has no dot there, so rows can differ in their number of dots.
- **Overlay**: the black tick is the mean across participants, and the whiskers show its 95% confidence interval by default. **Statistical overlay** switches to standard deviation or a box plot.
- **Value axis**: the metric and its unit, followed by the statistic of the overlay.

The mean is taken per participant first and then across participants, so a participant with a long recording counts as much as one with a short recording. The command line writes the values per participant ([Headless GazePlotter](/docs/advanced/headless/)); the mean, N and SD drawn here are taken from those.

## Add a Stimulus Comparison

1. Load your data: drop the files anywhere on the page, or use **Import**. See [Uploading Data](/docs/upload-data/) for the supported formats.
2. In the rail on the left, click **Add Visualization**, then **Stimulus Comparison** in the **Metrics** section.
3. The pane on the right opens with the plot's settings. Pick the metric under **Metric**.

To move, resize, duplicate, or remove the card, see [Plot Manipulation](/docs/workspace/#plot-manipulation).

## Settings

Select the card to open its settings in the **Pane** (a bottom sheet on mobile). The sections, in pane order:

### Stimuli
- **Columns**: *Stimuli* (default) or *Events*.
  - *Stimuli*: one row per stimulus, each over the plot's **Time range**.
    - **Included**: *All* or a saved [stimulus selection](/docs/workspace/stimuli-library/#stimulus-selections). The rows are its members.
    - **Edit stimuli & selections**: Opens the [Stimuli Library](/docs/workspace/stimuli-library/).
  - *Events*: one row per event that lasts on one stimulus (*Task 3*), each over the time during it; instants are never rows. The **Time range** section hides.
    - **Only**: the stimulus whose events are the rows.
    - **Included**: *All* (every event that lasts on the stimulus) or a saved [event selection](/docs/workspace/event-library/).
    - **Occurrence**: *Every* (default; the time between occurrences left out), *1st*, *2nd* and so on, or *Last*. A scanpath similarity metric compares one stretch of gaze, so it takes the *1st* instead of *Every*.
    - A participant without the event has no dot on its row; the value axis title then gives the N, for example *N = 28 to 30 of 30*.

### Time range
The part of each recording every stimulus row uses, as in any plot: see [Time range](/docs/visualizations/#time-range). Hidden while **Columns** is *Events*.

### Participants
- **Included**: *All* or a saved participant selection.
  - **Hide empty**: leaves out, in each stimulus's row, participants with no recording on that stimulus.
- **Edit participants & selections**: Opens the [Participant Library](/docs/workspace/participant-library/) to rename, join, and build [participant selections](/docs/workspace/participant-library/#participant-selections).

### Metric
- **Select metric**: The metric instances in the library that give one number per participant and stimulus (the `scalar` shape) and are not windowed. A metric that gives a value per AOI or a matrix becomes one number through its projection: one AOI (`pick-aoi`), all fixations (`pick-any-fixation`), or a matrix summed (`matrix-aggregate`). Set that in the Metric Library.
- **Edit metric library**: Opens the Metric Library modal.

### Visualization
- **Statistical overlay**: *None*, *Mean ± 95% CI* (default; the standard error times Student's t with n − 1 degrees of freedom, n being the participants with a value), *Mean ± SD*, or *Boxplot*.
- **Orientation**: *Horizontal* (default) or *Vertical*.
- **Order by**: *Value* or *Stimulus order* (the library's order, default).
- **Direction**: *Ascending* or *Descending*.
- **Scale range**: The value axis minimum and maximum (*0 = Auto*).

### Export
- **Download plot**: Opens the [Figure Export](/docs/export/figures/) dialog.
- **Download data**: Opens the [Metric Data](/docs/export/metric-data/) export preset to this plot's metric and participant selection.

## Interactivity

- **Tooltip**: Hovering a row shows the stimulus and the axis value at the pointer. Over dots it lists the participants there; elsewhere in the row it shows n, mean, median, SD, and the 95% CI.
- **Highlighting**: Clicking a stimulus label toggles a persistent highlight of that row.

## Related

- [AOI Comparison](/docs/visualizations/aoi-comparison/): the same plot along the AOIs of one stimulus.
- [Metric Matrix](/docs/visualizations/metric-matrix/): the same values unreduced, one cell per participant and stimulus.
- [Command line](/docs/advanced/headless/): the same summary as a table.
