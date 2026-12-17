# Eye-tracking Visualizations

GazePlotter offers several advanced eye-tracking visualization tools to analyze gaze and attention dynamics.

## Available Plots

- **[Scarf Plot](/docs/visualizations/scarf-plot/)**: A comprehensive chronological sequence chart showing where participants looked over time, with support for event data overlays.
- **[AOI Comparison](/docs/visualizations/aoi-comparison/)**: Quantitative bar charts that aggregate fixation durations, visit counts, dwell times, and other gaze measurements across Areas of Interest (AOIs).
- **[Eye-movement Comparison](/docs/visualizations/eye-movement-comparison/)**: The same comparison along the eye-movement type axis instead of the AOI axis: one distribution per type (fixation, saccade, blink) for counts, time budgets, segment durations, and saccadic latency.
- **[Event Comparison](/docs/visualizations/event-comparison/)**: The same comparison along the event axis: one distribution per event channel for occurrence counts, active time, time shares, durations, and onset latencies. Offered when the dataset carries event data.
- **[Stimulus Comparison](/docs/visualizations/stimulus-comparison/)**: The same comparison between stimuli: one distribution per stimulus of a metric that is one number per participant, such as fixation count or time to first fixation on one AOI.
- **[Transition Matrix](/docs/visualizations/transition-matrix/)**: A heat map matrix showing the frequency and probability of gaze transitions between different Areas of Interest (AOIs), highlighting visual flow and search sequences.
- **[AOI Timeline](/docs/visualizations/aoi-timeline/)**: Visualizations (Stream, Distribution, Ridgeline, and Heatmap) showing how attention is distributed across Areas of Interest (AOIs) over time in discrete bins.
- **[Recurrence Plot](/docs/visualizations/recurrence-plot/)**: An N×N matrix revealing temporal self-similarity, showing when and how often a single participant's gaze returned to the same spatial region.
- **[Scanpath](/docs/visualizations/scanpath/)**: A 2D spatial visualization displaying the sequence of fixations (as circles scaled by duration) and saccades (as connecting lines) directly on top of the stimulus image.
- **[Fixation Heatmap](/docs/visualizations/fixation-heatmap/)**: A smoothed map of where a participant selection fixated on one stimulus, by fixation duration or count, drawn over the stimulus image with a legend that documents the settings.
- **[Scanpath Similarity](/docs/visualizations/scanpath-similarity/)**: Pairwise comparison of participants by AOI sequence (Levenshtein or Needleman-Wunsch), AOI transitions (Transition similarity), or heatmap overlap, rendered as a similarity matrix or a ScanGraph network.
- **[Metric Timeline](/docs/visualizations/metric-timeline/)**: A temporal visualization (Heatmap or Line Overlay) showing the progression of a binned scalar metric (e.g. average fixation duration) across the timeline.
- **[Metric Correlation](/docs/visualizations/metric-correlation/)**: A statistical visualization (Heatmap or Scatter Plot Matrix/Splom) showing correlations (Pearson or Spearman) between multiple scalar metrics across participants.
- **[Metric Matrix](/docs/visualizations/metric-matrix/)**: A participants × stimuli grid showing one scalar metric value per recording, with missing or unusable recordings rendered distinctly for data-quality screening.

## Linked Hovering Across Plots

Hovering one plot marks the same data in the others, so a moment or a person can be followed across the whole workspace without clicking. Two independent channels travel together:

- **Moment**: the time under the pointer, marked as a dashed vertical guide. Times are comparable only within one stimulus, so the guide appears only on plots showing the same stimulus, and only where their axis is elapsed milliseconds; a [Scarf Plot](/docs/visualizations/scarf-plot/) switched to *Ordinal* or *Relative* neither sends nor receives a moment. Sent by the Scarf Plot, [AOI Timeline](/docs/visualizations/aoi-timeline/), [Metric Timeline](/docs/visualizations/metric-timeline/), and the [Recurrence Plot](/docs/visualizations/recurrence-plot/), whose cell designates two moments and marks both.
- **Participant**: the participant under the pointer, marked wherever that person is drawn. This channel deliberately crosses stimuli, since seeing one person's row on another stimulus is the point of it. Sent by the Scarf Plot, Metric Timeline, [Scanpath](/docs/visualizations/scanpath/), [Fixation Heatmap](/docs/visualizations/fixation-heatmap/) (the participants with fixations within the kernel radius of the pointer), Recurrence Plot, [Scanpath Similarity](/docs/visualizations/scanpath-similarity/) (a matrix cell or a network edge designates two people and marks both), and [Metric Matrix](/docs/visualizations/metric-matrix/). It is marked in those plots except the Scanpath and the Fixation Heatmap, and in the [Metric Correlation](/docs/visualizations/metric-correlation/) scatter matrix. The Scanpath only sends: it shows a single participant, so a mark would outline the whole plot. The Fixation Heatmap only sends too: its participants are pooled into one map.

The mark is the same dashed highlight a plot already uses for its own pointer feedback: a row or column strip in a matrix, a ring on a network node or a scatter dot, and, in the Recurrence Plot, the fixation at the hovered moment when the hovered participant is the one it shows. Highlights are screen-only and never appear in [exported figures](/docs/export/figures/).

## Visualization Configuration Pane

Every visualization plot in the workspace is configured via the collapsible **Pane** on the right side of the window (rendered as an overlay bottom sheet on mobile). 

Selecting a plot card automatically opens its corresponding settings inside the pane. Deselecting the plot or clicking the workspace background closes the pane. 

The Pane is structured into collapsible accordion sections:
- **Stimulus**: Selects the target stimulus and provides access to edit the stimulus library and selections.
- **Participants** / **Participant**: Selects the participant selection (**Included**) or the one participant (**Only**) for the analysis. Participants without a recording on the stimulus are left out; in plots with a row per participant (Scarf Plot, Metric Timeline, Metric Matrix) the row stays empty, and **Hide empty** removes it.
- **Metric**: Configures the underlying metric to calculate and plot. This section integrates directly with the workspace's global Metric Library. Users can select default configurations or define custom metrics. Under the picker, a **Parameters** line lists the chosen metric's settings, separated by semicolons, wrapping when long. Where the AOIs shown cannot give the metric (see [Metrics that are not computed](/docs/metrics#metrics-that-are-not-computed)), the plot shows the reason and one step in place of the figure.
- **Visualization**: Contains plot-specific parameters (e.g. orientation, scale ranges, rendering alignments, masking).
- **Time range** or **Ordinal range**: The part of each recording the plot uses. See [Time range](#time-range) below.
- **Areas of Interest**: Picks the AOI selection this plot ranges over and links to the global AOI customization interface. Plots with eye-movement or event layers get matching **Eye movements** and **Events** sections with the same selection-picker shape. Those two libraries each ship a ready-made selection for the narrowed case: *Just fixations*, which keeps only the fixation baseline (the AOI layer on a Scarf, a single Fixation distribution on the Eye-movement Comparison), and *No events*, which turns the event overlay off. Both are ordinary selections you can rename or delete.
- **Export**: Down at the bottom of the pane, provides a **Download plot** action that opens the [figure export dialog](/docs/export/figures/) preselected with this plot. Plots that show library metrics add **Download data**, which opens the [metric data export](/docs/export/metric-data/) preset to the plot's metrics, stimulus, participant selection, time range and AOI selection. Gaze plots (Scarf Plot, Fixation Heatmap, Scanpath, Recurrence Plot) add **Download segments**, which opens the [segmented data export](/docs/export/segmented-data/) preset to the plot's stimulus, participants and AOI selection. The same downloads are in the plot's [right-click menu](/docs/workspace/#plot-manipulation).

## Time range

Every plot that reads gaze over time has a **Time range** section, directly under its stimulus: the part of each recording the plot uses, from **Start** to **End**. Time axes count from Start. The section's summary says the range in words, for example *Whole recording*, *500–2000 ms*, *During Task 3*, *During every Task 3*, or *Response −200 ms → Response +800 ms, every*. The reset arrow returns it to the whole recording.

- **Start**: a source and a number.
  - *Time* (default): the number is milliseconds from time 0 of each recording.
  - An event: the number is a shift in milliseconds from it, negative before it. The menu lists the events of the plot's stimulus in the order they first occur; an event that lasts shows its typical duration at the right, for example *Task 3* with *12 s*. An AOI hidden for part of some participant's video is an event too, *Menu shown*: the spans it is on screen. With more than 12 events the menu has a search box. With the closed Start menu focused, Down and Up pick the next or the previous event. An option some recordings lack says so, for example *Missing in 1 of 30 recordings*.
    - Picking an event that lasts sets **End** to *End of* it: the range is during the event, *During Task 3*. Down and Up keep it so. An instant leaves End as it was.
    - The follow row under Start, shown when the event occurs more than once in some recording on the stimulus:
      - Which occurrence: *Every* (the time between occurrences left out), *1st*, *2nd* and so on, or *Last*. An event that lasts starts on *Every*, an instant on *1st*. Plots whose metric compares one stretch of gaze per participant offer no *Every* and take the *1st*.
      - **Onset** or **End**: which point of the occurrence the range starts at. Shown only for an event that lasts when End is not *End of* it.
- **End**: a source and a number. Empty (*Auto*) is the end of each recording.
  - *Time*, an event, or *End of* the Start's event. An End at the Start's event and point counts from the same occurrence, so *Response −200 ms → Response +800 ms, every* gives each Response its full second. Any other event ends at its first occurrence after the start. Its own follow row picks the occurrence and the point, as under Start.
- **Edit events…**: opens the [Event Library](/docs/workspace/event-library/) on the plot's stimulus, where start and end events can be paired into events that last. A stimulus without events shows a *No events* row and **Import events…**, which adds event files to the loaded data.

With an event, each participant's range is found in their own recording. Nothing about the range is in the plot's header: the pane shows the range, and the figure says it on its axis or legend, so an exported figure carries it.

- A recording without the event has no range and is left out of the plot. The figure's N then says how many of the selected recordings it uses, for example *Fixation duration share / % (R = 93; N = 28 of 30; t ∈ every Task 3)*. On a plot whose figure has no N of its own, the N is added to its axis or legend label only when the range left someone out. Over columns, as in [Metric Matrix](/docs/visualizations/metric-matrix/) and [Stimulus Comparison](/docs/visualizations/stimulus-comparison/), each column has its own range and so its own N: the label gives the smallest and the largest, for example *N = 28 to 30 of 30*, and a cell of Metric Matrix without a range says why on hover. When nobody has the range, the plot says so instead, with the reason, for example *no Task 5*.
- A range that would begin before the recording started is kept from time 0, and an occurrence that lasts 0 ms gives no time.

On *Every*, time axes count the time within the occurrences, for example *Time within Task 3 / ms*, and the time between them is left out. On [Scanpath](/docs/visualizations/scanpath/) and [Fixation Heatmap](/docs/visualizations/fixation-heatmap/) the play bar runs over the range; on *Every* it runs over the time within the occurrences, with a thin tick where each next occurrence starts, named on hover (*2nd Task 3 starts*). When the participants' ranges start at different moments, as on a heatmap pooled over people, there is no playback, and the bar says *No playback: the time ranges start at different moments*.

> **Plot Configuration**: Every individual visualization plot functions as an independent, interactive card in the workspace. For general actions such as moving, resizing, duplicating, or removing plots, see the [Workspace documentation](/docs/workspace/).

