# Changelog

## 2.0.x

### 2.0.0

* *Not released yet*

Some results differ from 1.x for the same data. AOIs that share fixations now stop the [sequence metrics](/docs/metrics#metrics-that-are-not-computed) instead of counting fixations twice; fixations off the picture or video are [Outside the stimulus](/docs/workspace/aoi-library#no-aoi-outside-the-stimulus-and-no-gaze-position), so No AOI shrinks; sequence measures [treat fixations in no AOI](/docs/metrics#fixations-in-no-aoi) by a new shared setting; a decimal comma is read and unfixated Tobii Pro Lab AOIs appear ([shared rules](/docs/upload-data/custom-csv#shared-rules)); Tobii Pro Lab `IntervalStart` and `IntervalEnd` markers make [events that last on the recording's own stimulus](/docs/upload-data/tobii-pro-lab#stimulus-parsing) instead of stimuli, and a time range over every occurrence of an event [leaves the time between occurrences out](/docs/export/metric-data/). Eye movements classified by GazePlotter's [I-VT or I2MC](/docs/workspace/classification/) are new and are used only where you choose them or the source has no fixations of its own. Each item below says what changes.

* **Tobii Pro Lab Project Folder**: Drop the folder Pro Lab keeps a project in, or click **Choose folder**: participants, recordings with their gaze samples, pictures and videos placed as Pro Lab showed them, and AOIs with their keyframes come in at once, with no export. Stimuli start when Pro Lab recorded them reaching the screen. Recording names, participant properties, keyboard, mouse, webcam and audio are not read. Projects of Pro Lab 26.18 are read; others are refused with the version named. See [Load the project folder](/docs/upload-data/tobii-pro-lab#load-the-project-folder).
* **Classification**: Who classifies a study's eye movements is one setting, in **Prepare**, **Eye movements**, **Classification**, present in every study: the files' software, or GazePlotter's own I-VT (Olsen, 2012) or I2MC from the gaze samples. I-VT carries Pro Lab's *Fixation* and *Attention* presets; on a Pro Lab project it reproduces all 9,488 fixations Pro Lab computed, to the microsecond. A choice applies at once with Undo; **Compare with** puts another choice beside it, recording by recording (fixations, mean duration, time in fixations), and a recording's trace shows both sides' fixations. A recording the method cannot classify keeps its file's eye movements, and the page says which and why; a study without gaze samples says which exports bring them. Plots that read eye movements show **Classified by**, and the metric and segment exports gain a `Classified_By` column. The methods paragraph is on the page, in `inspect` and in the codebook. A Pro Lab project, and any import with samples and no fixations, sets I-VT and classifies after loading, with a progress ring. See [Classifying eye movements](/docs/workspace/classification/).
* **I2MC**: GazePlotter's implementation of I2MC (Hessels et al., 2017), for noisy data with lost samples, as with infants. The authors' values follow each recording's rate as their README suggests (above 120 Hz, 120 Hz, below), with no rate floor. Against the authors' I2MC_Python 2.2.8 on 13 recordings at 300 Hz, 99.44 % of samples get the same class (kappa median 0.981) and 94.8 % of fixations match within one sample. See [I2MC](/docs/workspace/classification#i2mc) and [Validation](/docs/advanced/validation#4-i2mc-against-the-authors-reference-implementation).
* **Capabilities**: What the data must have for a plot, metric or export (eye movements, gaze positions, events, gaze samples, visual angle, a stimulus of known size) is stated per recording; a plot names the recordings it leaves out and why, and `help capabilities` and `inspect` give each capability with the way to get it. See [Capabilities](/docs/advanced/headless#capabilities).
* **Screens and Placement**: **Prepare**, **Stimuli** checks what positions, AOI hits and degrees of visual angle rest on: the screen, its real size, the eye's distance, and how each picture was shown on it. Stimuli or people can have another screen, and real pictures seen through glasses have a size of their own. `inspect` prints the same checks with the lines that answer them (`screen`, `placement`, `coordinates`). The heatmap's automatic radius is 3° per stimulus where visual angle is known. See [Checks](/docs/workspace/stimuli-library#checks).
* **Tobii Pro Lab TSV**: With the per-eye columns exported, the gaze samples come in and GazePlotter can classify them; the combined gaze point is never read as samples. Each recording is read on its own clock, and a stimulus shown twice becomes a second stimulus (*Cross (2)*). See [Recordings and stimuli](/docs/upload-data/tobii-pro-lab#recordings-and-stimuli) and [Gaze samples](/docs/upload-data/tobii-pro-lab#gaze-samples).
* **Snapshot Frames**: Gaze Pro Lab mapped onto a snapshot (`Mapped fixation X [snapshot]`) becomes a frame, a stimulus of its own in a second recording of the participant (*Recording 3, Shelf A*), read while the snapshot's markers are open. In 1.x a stimulus around a snapshot's markers could take the snapshot's coordinates; each snapshot's gaze now stays in its own frame, and two snapshots open at once are two frames. See [Snapshots and frames](/docs/upload-data/tobii-pro-lab#snapshots-and-frames).
* **Time Range**: One way to say when, in every plot, the metric export and the command line: a **Time range** from **Start** to **End**, each *Time* or an event, plus a shift in ms. Stimuli are only what was on screen; an event is an instant or lasts (a task, *Menu shown*). Picking an event that lasts at Start sets End to its end, *During Task 3*, and Down and Up on the closed Start menu step to the next event. A follow row picks the occurrence, *Every*, *1st*, *2nd* or *Last*; over every occurrence, overlapping ones are joined and the time between them is left out: durations and counts are summed, rates divide by the time covered, visits, transitions and recurrences do not continue from one occurrence into the next, and latencies and first fixations come from the first occurrence. Time axes count from Start. An End at the Start's own event counts from the same occurrence. Nothing about the range is in a plot's header: a recording without the event is left out, and the figure's N says it on the canvas, *N = 28 of 30*; a range before the recording is kept from time 0. Metric Matrix and Stimulus Comparison can have events as columns. The metric export gives one row per recording or per event occurrence, over one or more time ranges (`Time_Range`, `Occurrence`, `Occurrence_Start`, `Occurrence_End`); the default table is unchanged. The Stimuli page shows the stimulus's events under its stage. Each pair of Tobii `IntervalStart` and `IntervalEnd` events becomes an event that lasts, made as **Pair start and end events** in the Event Library makes it, and the markers stay events. The stimuli question no longer offers the 1.x choices that made stimuli from start and end events; workspaces made with them open unchanged, with a note under **Current data**, and importing the export again gives one stimulus per recording media (AOIs drawn on the 1.x stimuli do not carry over). A metric's time bin is now **Bin (ms)**. See [Time range](/docs/visualizations/#time-range) and [Metric Data](/docs/export/metric-data/).
* **Command Line**: The `classification` operation sets I-VT or I2MC and its values, and `inspect` prints who classified each recording's eye movements, each eye's share of valid samples and the methods paragraph. A Pro Lab project folder can be given as a path. See [Classification](/docs/advanced/headless#classification). `--during "Task 3"` sets the time range during a lasting event, over every occurrence or one (`#2`, `#last`), and can be repeated; `#every` on `--start` takes every occurrence of an event; `--rows occurrence` writes a row per occurrence; `inspect` lists each stimulus's lasting events and the markers that did not pair; `--prompt tobii-stimuli=intervals` is refused as a 1.x choice. See [Time range](/docs/advanced/headless#time-range).
* **Prepare**: One page for stimuli, AOIs, participants, events and eye movements, laid out like the workspace. Rename, join and reorder them; every edit applies at once and can be undone. See [How every library works](/docs/workspace#how-every-library-works).
* **Participants Without a Recording**: A participant who was not recorded on a stimulus no longer counts as 0 there. Means, intervals and correlations change in AOI Comparison (dwell time, visits, fixations, *Was fixated*), Event Comparison, Eye-movement Comparison, Metric Correlation and a Transition Matrix of means, in studies where not everyone saw every stimulus. A participant who saw the stimulus but not the AOI still counts as 0. **Hide empty**, which did this when switched on, stays only in plots with a row per participant.
* **Participant Variables**: Add what is known about the participants (a group, an age, a score) from a table: a file, or cells pasted from a spreadsheet. Rows find their participant by name, and you see which goes to whom before anything is added. **Prepare**, **Participants** shows who has which value and how groups differ in the other variables; values can be corrected, renamed and joined. On the command line: `variable Group control = P01 P02`. Plots and exports do not use them. See [Variables](/docs/workspace/participant-library#variables).
* **Drawing AOIs**: Draw AOIs as boxes, ovals or polygons on a picture or video. On a video, they follow keyframes. See [AOI Library](/docs/workspace/aoi-library#new-aoi).
* **AOIs That Share Fixations**: Transitions, scanpath measures, ScanGraph and RQA now stop when shown AOIs share fixations, instead of giving the wrong numbers earlier versions gave. If you published these from a study with overlapping AOIs, check them again. See [Metrics that are not computed](/docs/metrics#metrics-that-are-not-computed).
* **Outside the stimulus**: Fixations off the picture or video, or while a video is not on screen, are now *Outside the stimulus*, so No AOI shrinks. *Hide No AOI* is now *AOIs only* and hides both. See [No AOI](/docs/workspace/aoi-library#no-aoi-outside-the-stimulus-and-no-gaze-position).
* **Fixations in no AOI**: Sequence measures share one setting. It defaults to *Keep* for transitions, *Skip Outside the stimulus* for scanpath similarity and ScanGraph, and *Skip* for RQA and the Recurrence Plot. On a picture or video some values change. ScanGraph files write No AOI as `-` instead of `#`, which ScanGraph dropped; *Skip* gives the 1.11 results. See [Fixations in no AOI](/docs/metrics#fixations-in-no-aoi).
* **Legends**: Scarf Plot and AOI Timeline legends list only what is drawn. Plots sharing a timeline share their legend, and AOI Timelines their value scale.
* **Each Participant's Own Video**: For studies of an app or a website, a stimulus can hold one screen recording per participant, matched by file name. Draw AOIs on one participant's video and copy them to the others; copies are marked until someone checks them, and plots say how many were not checked. See [Each participant's own video](/docs/workspace/stimuli-library#each-participants-own-video).
* **AOI Files**: SMI BeGaze AOI Editor `.xml` and Tobii Pro Lab `.aois` files now come in as AOI outlines with their keyframes, instead of event channels. The Scarf Plot shows when each AOI is shown in a **Shown** group, and a plot's time range can run while an AOI is shown (*Menu shown*, one span at a time), per participant. Workspaces from earlier versions keep their AOI visibility events. See [SMI BeGaze AOI files](/docs/upload-data/smi-begaze#aoi-files).
* **SMI BeGaze Experiment Folder**: Drop the folder BeGaze keeps an experiment in, or click **Choose folder**: participants, fixations with positions, saccades, blinks, stimuli, each participant's screen recordings, custom trials, AOIs with their keyframes and mouse clicks come in at once, with no export. Participant properties, webcam and keyboard input are not read. See [Load the experiment folder](/docs/upload-data/smi-begaze#load-the-experiment-folder).
* **Videos**: GazePlotter decodes videos itself, frame by frame, so stepping and exported frames are exact, and Xvid and DivX recordings in AVI, MKV or MP4, and TechSmith screen recordings (TSCC, TSC2, as Camtasia and Tobii Pro Lab write them), play without conversion. AOIs on a video count on its real frame times, also where frames were dropped. See [Pictures and videos](/docs/workspace/stimuli-library#pictures-and-videos).
* **Visible Time**: A new metric for how long each AOI was on screen, and a *Time to first fixation* option that counts from when the AOI appears. See [Visible Time](/docs/metrics/durations#7-visible-time).
* **Reading Files**: A decimal comma is read, a cell that is not wholly a number is empty, and Tobii Pro Lab AOIs nobody fixated now appear. Some numbers can change. See [Custom CSV](/docs/upload-data/custom-csv#shared-rules).
* **Workspace Files**: Saved in a new format that earlier versions cannot open. Gaze samples and the eye movements GazePlotter classified are saved with the study; see [What it includes](/docs/export/workspace#what-it-includes).
* **Import Record**: The import record lists the files read from a folder; the success message names what was loaded and its participants and stimuli. See [Current data](/docs/advanced/source-metadata#current-data).
* **Other Changes**: Exports preview what they will write. Zoom to fit keeps plot text readable, and the browser's Back button closes the open dialog.
* **Fixes**: Combining workspaces keeps stimuli and participants apart when they were renamed apart, such as one picture named *Pre* in one file and *Post* in the other; they were pooled into one. The same recording in two files is refused also when it was renamed. See [Combining workspaces](/docs/export/workspace#combining-workspaces).

## 1.11.x

### 1.11.1

* *Released on December 6, 2026*
* **Performance**: On large datasets, merging stimuli or participants, saving with merges, combining workspaces, and per-file CSV export are fast and use little memory.
* **Fixes**: Scarf Plot and AOI Timeline ignore a hidden time limit from workspaces saved before 1.10.2.
* **Other Changes**: The Source Metadata CSV matches the report on screen, which now lists merges. Metric lines take `stat` only; the old `statistic=` parameter is gone.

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
* **Reference Media**: Each stimulus can carry a reference image or video, drawn behind the [Scanpath](/docs/visualizations/scanpath). Media is matched to stimuli by name when uploaded, uploads are undoable, and media can be dragged into alignment with the fixations. See [Reference media](/docs/workspace/stimuli-library#pictures-and-videos).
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
