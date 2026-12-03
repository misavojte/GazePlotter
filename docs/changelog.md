# Changelog

## 1.11.x

### 1.11.1

* *Unreleased*
* **Large Data**: Merging and un-merging stimuli or participants, and saving or opening a workspace with merges, take no extra memory and are instant on large datasets. Combining workspaces no longer holds a copy of every file's data.
* **Segmented and Event Data Export**: Exporting one CSV per participant and stimulus no longer stalls on large datasets, and very large exports no longer fail. The files are unchanged; in the ZIP they are ordered by stimulus.
* **Source Metadata**: The exported CSV is the report as shown, section by section, and the view now lists merges. See [Source Metadata](/docs/advanced/source-metadata).
* **Command Line**: A metric's parameters are checked as the line is read. The old `statistic=` parameter is gone; use `stat`.
* **Fixes**: Scarf Plot and AOI Timeline ignore a per-stimulus time limit left in workspaces saved before 1.10.2, which the Time range could not show or change.

### 1.11.0

* *Released on December 2, 2026*
* **Time Range from Events**: The Time range of every plot, the Metric Data export, and the command line can start and end at an event (its first, n-th, or last occurrence, plus an offset), so each participant gets their own window, such as *Task start → Response*. Participants without the event are left out and counted. See [Time range](/docs/visualizations/aoi-comparison#time-range).
* **Stimulus Comparison**: A new plot compares one metric between stimuli: one dot per participant, with the mean and its 95% CI. See [Stimulus Comparison](/docs/visualizations/stimulus-comparison).
* **Metrics**: Added *Trial duration*, *Returns*, and *AOIs fixated*, and a **Skip fixations outside AOIs** option for transition metrics. With a time range set, *Time to first fixation*, *eye movement*, and *event* count from the start of the range instead of time 0. See [Transitions](/docs/metrics/transitions).
* **Comparison Plots**: The 95% CI of the mean uses Student's t with n − 1 degrees of freedom instead of the normal approximation (±1.96 SE), which is too narrow for small samples, and for metrics drawn per fixation or visit it counts each participant's events together rather than as independent observations. Intervals are wider than in earlier versions.
* **Event Data**: Event files can be added to loaded eye-tracking data as one undo step, keeping AOI names, plots, and selections, and events inside eye-tracking files (such as Tobii's Event column) are no longer dropped when event files are uploaded with them. See [Adding events to loaded data](/docs/upload-data/events#adding-events-to-loaded-data).
* **Command Line**: Reworked around one command that writes, `set`, and operations in the app's own words, one a line (`rename aois 'Logo *' Logo`, `selection participants Experts = P03 P07`, `metric medianFix = fixationDuration of any fixation stat median across mean`). Nothing is skipped silently: an operation that cannot be applied stops the run with the reason. See [Headless GazePlotter](/docs/advanced/headless).
* **Other Changes**: SMI BeGaze fixation positions are read, and an export with both eyes asks which one to read (both were read, counting fixations twice). The Fixation Heatmap kernel is round. CSV numbers are written to 7 significant digits instead of float noise, and in the Metric Data export a participant with no fixation on a stimulus has no rows instead of zeros.
* **Fixes**: Splitting merged stimuli and participants keeps fixations and AOI edits where they belong. Figure qualifiers read as in a publication (*Transitions / count (Fixation pairs; summed; t ∈ [100, 5000] ms)*), and number labels round consistently.

## 1.10.x

### 1.10.6

* *Released on November 11, 2026*
* **Playback**: Select several Scanpaths or Fixation Heatmaps and press play on one to play them together. See [Playing together](/docs/visualizations/scanpath#playing-together).
* **Highlights**: Click a legend item, AOI label or row label to highlight it; selected plots highlight it together. See [Interactivity](/docs/visualizations/scarf-plot#interactivity).
* **Add Visualization**: Plots are listed in three sections with pictures and a search box; plots your data cannot use are listed last with the reason.
* **Metrics**: A zero-length segment on the edge of a time range or window is now counted once instead of dropped, so counts and RQA can change there. See [Windowing](/docs/metrics#windowing-and-binning-rules).

### 1.10.5

* *Released on November 3, 2026*
* **Scanpath Similarity**: New *Heatmap overlap* and *Transition similarity* metrics, and the matrix can be ordered by similarity to show groups. A participant with an empty scanpath now gets an empty diagonal cell instead of 1.00. See [Scanpath Similarity Metrics](/docs/metrics/scanpath-similarity).
* **ScanGraph**: The threshold defaults to Auto, which connects the most similar 5% of pairs. Saved plots keep their threshold.
* **Stimuli and Participants**: Cancel in the Stimuli dialog now discards media changes, and one Apply of either dialog is one undo step.
* **Segmented Data Export**: Several AOIs on one segment are joined with `|` instead of `;`, so the file re-imports intact.

### 1.10.4

* *Released on November 2, 2026*
* **Participants**: *Non-empty* is now a **Hide participants without data** switch that combines with any participant selection. Saved workspaces open unchanged.
* **Scanpath**: Scanpaths of a stimulus play in sync, and timeline plots show the playback time. Adds a trail on the seek bar, a Time range, and a video start offset. See [Synchronized time](/docs/visualizations/scanpath#playing-together).
* **Fixation Heatmap**: A play bar animates the heatmap over recording time, in step with the stimulus's scanpaths. Show everything looked at so far, or only the last few seconds, over the video frame on a video stimulus. See [Playback](/docs/visualizations/fixation-heatmap#playback). A new *Opacity map* view masks what nobody looked at.
* **Recurrence Plot**: Each fixation is now a line rather than a cell, so a recurrence is a dot where two fixation lines cross, with fixation 1 on the axes. The cell grid is gone; the axes have whole-number ticks on all four edges and a diagonal guide line, and hovering marks the two fixations with dashed lines. New plots start without masking. See [Recurrence Plot](/docs/visualizations/recurrence-plot).
* **AOIs**: Names and colors that differ across stimuli show as *Mixed*.
* **Metrics**: The highest or lowest value across AOIs is now taken per participant before the group is combined, so group values of such metrics can change.
* **Import**: Damaged workspace files are refused with a clear message, and rows with impossible times are skipped with a warning.

### 1.10.3

* *Released on October 26, 2026*
* **Headless GazePlotter**: The `gazeplotter` command line computes the metrics table from recordings in Node 20+, with the same code the app runs, so it matches the app's export. See [Headless GazePlotter](/docs/advanced/headless).
* **Analysis**: One JSON file holds everything a workspace adds to raw recordings (renames, merges, selections, metrics), to replay on other recordings of the same study. Export it from the **Export** dialog. See [Operations](/docs/advanced/headless#operations).
* **Combining Workspaces**: Opening several workspace files at once combines them into one, for example two data collections of one study. See [Combining workspaces](/docs/export/workspace#combining-workspaces).
* **Usability Improvements**: Right-click menus on plots, the canvas, and library cards; keyboard shortcuts (press **?** for the list); Undo in plot removal toasts; exports that remember your choices and let you pick AOIs, eye-movement types, and event channels; new plots that follow the selected plot's stimulus and participants; clearer empty states, errors, and tooltips.

### 1.10.2

* *Released on October 18, 2026*
* **Fixation Heatmap**: A new plot that pools a participant selection's fixations on one stimulus into a smoothed map over the reference image, by fixation duration or count, as a share or a mean per participant. The legend and a data summary line state the measure, N, time range, kernel, and scale, so exported figures document themselves, and hovering shows who makes up a hot spot. A table maps Tobii Pro Lab's heat map types onto its settings. See [Fixation Heatmap](/docs/visualizations/fixation-heatmap).
* **Time Range**: A range with only a **Start** now clips fixations that straddle it and counts them by their midpoint, as a range with an **End** always did, and shares are taken of the range rather than of the whole recording. Metric values computed with a Start-only range change accordingly.
* **Tobii Pro Lab**: Fixations that were not mapped onto a stimulus's snapshot no longer take `Fixation point` coordinates, or another snapshot's, from a different coordinate frame. Workspaces saved earlier keep their coordinates until the data is uploaded again. See [Spatial coordinates](/docs/upload-data/tobii-pro-lab#spatial-coordinates).
* **Color Scales**: Added the *Yellow to Red* preset.

### 1.10.1

* *Released on October 14, 2026*
* **Workspace Files**: The workspace is now saved as one `.gazeplotter` file with **Ctrl+S** (**⌘S** on macOS): data, layout, plot settings, and reference media together. Later saves write straight into that file, **Ctrl+Shift+S** moves to a new one, and a dot on the **Export** button tracks unsaved changes. Firefox and Safari download a copy instead. Older workspace files open as before. See [Workspace Export](/docs/export/workspace/).
* **Faster Upload**: Rows and columns are now scanned in one pass, and files are read in slices as they parse. An 8.4 GB Tobii export with 704 columns loads in about 12 seconds instead of 37, near the time the browser needs just to read it, and UTF-16 files about twice as fast. The parsed data is unchanged.
* **Selecting Several Plots**: Hold `Cmd` / `Ctrl` / `Shift` and drag across empty canvas to draw a selection rectangle over the plots. The action chip moves to the selection's outline: **Duplicate** copies the whole group in the arrangement it is in, **Remove** deletes it, each as one undo step. The off-screen arrow now points at the whole selection. See [Plot Manipulation](/docs/workspace/#plot-manipulation).
* **Touch**: One finger now pans the canvas, the way it moves a map, and a two-finger drag stays a pan until the fingers really spread. The settings sheet closes by swiping it down.

### 1.10.0

* *Released on October 9, 2026*
* **Reference Media**: Each stimulus can carry a reference image or video, drawn behind the [Scanpath](/docs/visualizations/scanpath). Media is matched to stimuli by name when uploaded, uploads are undoable, and media can be dragged into alignment with the fixations. See [Reference media](/docs/workspace/stimuli-library#reference-media).
* **Scanpath Playback**: The [Scanpath](/docs/visualizations/scanpath#playback) plays back over time, with a trailing window and adjustable speed (kept in sync with a video background). The time gradient rescales to the shown span, and a compact key maps it to time.
* **Workspace**: The canvas pans and zooms like a camera, also with a middle-button drag, and a loaded layout opens by pulling back onto the plots. The initial layout follows the loaded data, and Reset returns to it. Deleting several plots is one undo step, and Backspace in the pane no longer deletes the plot.
* **AOI Editing**: Editing AOIs across all stimuli applies only the fields you changed, as one undo step.
* **Plots**: [Metric Matrix](/docs/visualizations/metric-matrix), [Scanpath Similarity](/docs/visualizations/scanpath-similarity), and AOI Timeline fill out-of-bounds values distinctly. Highlights follow a stimulus switch, and linked hovering retracts cleanly.
* **Metrics**: Editing a metric changes it in place and keeps its output shape; new metrics get a prefilled label.
* **Site**: The app is now the front page, with a shared header showing the version (linked to this changelog), a status bar with privacy, citation, and links, a refreshed visual style, and richer link previews.

## 1.9.x

### 1.9.4

* *Released on August 23, 2026*
* **Event Analysis**: Added [event metrics](/docs/metrics/events) (per-channel occurrence counts, active time, time shares, occurrence durations, and time to first event) and the [Event Comparison](/docs/visualizations/event-comparison) plot that draws them, one distribution per channel. Channels merged in the [Event Library](/docs/workspace/event-library) are measured as one, and each metric can also be picked at a single channel for the scalar plots, including windowed on the [Metric Timeline](/docs/visualizations/metric-timeline).
* **Scarf Plot**: Hovering an event strip now shows the event's channel, start, end, and duration (or its moment, for instant markers) instead of the gaze segment behind it.
* **Event-only Datasets**: A [Custom CSV event file](/docs/upload-data/events/#custom-csv-event-format) can now be uploaded on its own; the workspace opens with an Event Comparison plot and gaze analysis stays hidden. Symmetrically, datasets without events no longer offer event metrics or the Event Comparison plot: metrics and plots follow what the data actually contains.
* **Internals**: Reworked legend height calculation, unified figure export internals, and prepared the library for embedding in other apps.

### 1.9.3

* *Released on August 11, 2026*
* **Eye-movement Types**: Added [eye-movement type metrics](/docs/metrics/eye-movement) (per-type counts, time budgets, segment durations, and saccadic latency) and the [Eye-movement Comparison](/docs/visualizations/eye-movement-comparison) plot that draws them, one distribution per type. Types merged in the [Eye-movement Type Library](/docs/workspace/eye-movement-type-library) are measured as one, and each metric can also be picked at a single type for the scalar plots.
* **Linked Hovering**: Hovering one plot marks the same moment and the same participant in the others, within a stimulus for moments and across stimuli for participants. See [Linked Hovering Across Plots](/docs/visualizations/#linked-hovering-across-plots).
* **Scanpath Similarity**: The [ScanGraph](/docs/visualizations/scanpath-similarity) network now follows Doležalová and Popelka (2016): article-scored Needleman-Wunsch, so its threshold is the article's *p*, plus a percentage-of-edges reading and clique groups. Levenshtein and Needleman-Wunsch are separate metrics now, each with a collapsed variant.
* **Selections**: The [eye-movement type](/docs/workspace/eye-movement-type-library) and [event](/docs/workspace/event-library) libraries ship *Just fixations* and *No events* as ordinary selections, replacing the built-in picker options; older workspaces are pointed at them automatically.
* **Plots**: [Metric Timeline](/docs/visualizations/metric-timeline) paints only where its metric actually measured.
* **Internals**: A shared distribution layer behind the comparison plots, unified plot highlight marks, and the workspace canvas behaviours split into their own modules.

### 1.9.2

* *Released on July 23, 2026*
* **Merging & Selections**: Redesigned the [AOI](/docs/workspace/aoi-library), [participant](/docs/workspace/participant-library), [stimuli](/docs/workspace/stimuli-library), [event](/docs/workspace/event-library), and [eye-movement type](/docs/workspace/eye-movement-type-library) libraries around one shared mechanism: click rows to select them, then merge, split, or save them as a named selection from the tray. Selections are shared across the workspace and replace both per-plot hide toggles and the older participant groups - a plot narrows to a selection, and everything outside it stays counted (e.g. as No AOI). Event and eye-movement type pickers offer a built-in *None* that turns the layer off (e.g. no event overlay, or a fixations-only Scarf). Workspaces saved with the old hide settings or participant groups open automatically.
* **Plots**: Added the [Metric Matrix](/docs/visualizations/metric-matrix) plot - a participants × stimuli grid showing one scalar metric value per cell, with missing or unusable recordings rendered distinctly for quick data-quality screening. The option to hide No AOI data is now available on Scarf plots as well.
* **Metrics**: Reorganized the [Metric Library](/docs/metrics) picker around what each metric measures, with the produced output shape chosen during metric configuration.
* **Internals**: Removed the legacy hide mechanism, pruned dead code and unused exports across plots, modals, and the data layer, and unified shared components.

### 1.9.1

* *Released on July 09, 2026*
* **Export**: Added [batch plot exporting](/docs/export/figures), a new [metric export](/docs/export/metric-data) replacing the hardcoded metrics export, an export progress bar, and fixed display names in exports.
* **Plots**: Added insufficient height warnings, refined evolving plots, and made Scarf plot automatically reset its time range to 0 when dragged fully. Fixed syncing edge cases.
* **UI**: Redesigned notifications (toasts) with auto-close indicators. Polished visuals for multi-select, tooltips, context menus, and base layout. Improved default AOI colors and simplified the Metric Library header.
* **Performance**: Refactored plot internals for unified rendering and a slight performance gain.

### 1.9.0

* *Released on June 22, 2026*
* **Redesigned Workspace**: Select one or more plots to move, resize, or change their stimulus, participant group, and other settings together (selecting elements opens a dedicated pane to configure all parameters at once). Saved workspaces from earlier versions open automatically.
* **New Visualizations**:
  * [Recurrence Plot](/docs/visualizations/recurrence-plot) - N×N matrix revealing temporal self-similarity in a single participant's fixation sequence.
  * [Scanpath](/docs/visualizations/scanpath) - 2D spatial trajectory overlay plot showing fixation locations, index order, and sequence overlays on the stimulus.
  * [Scanpath Similarity](/docs/visualizations/scanpath-similarity) - Pairwise comparison matrix of sequence alignments with graph-based ScanGraph network thresholding.
  * [Metric Timeline](/docs/visualizations/metric-timeline) - Rolling temporal binned heatmap matrices or line trend overlays tracing scalar metrics.
  * [Metric Correlation](/docs/visualizations/metric-correlation) - Multi-select correlation heatmaps and Scatter Plot Matrices (SPLOM) with Pearson/Spearman algorithms.
* **[Metrics Library](/docs/metrics)**: central DSL engine for configuring, parameterizing, and projecting eye-tracking metrics (dwell time, counts, latency, transitions, RQA, similarity).
* **[Event Ingestion](/docs/upload-data/events)**: upload event files and channels with a central [Event Library](/docs/workspace/event-library) and export event occurrences.
* **[Eye-movement Type Library](/docs/workspace/eye-movement-type-library)**: Customize, rename, and group eye-movement categories (such as fixations, saccades, and unclassified events) using the category customization library.
