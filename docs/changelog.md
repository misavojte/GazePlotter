# Changelog

## 1.11.x

### 1.11.0

* *Unreleased*
* **CSV numbers**: every CSV export, in the app and on the command line, writes whole numbers whole and any other value to 7 significant digits, never in exponent form: `479.995`, not `479.9949951171875`. Times are stored as 32-bit floats, which hold about 7 digits, so the longer form printed storage noise. `inspect` rounds the same way. With a decimal comma a file starts with a byte-order mark, so Excel reads names as UTF-8, and on the command line `--decimal ,` also separates columns with `;`, as Excel does in comma-decimal locales.
* **Per-participant CSV export**: ZIP entry names no longer keep path separators or characters Windows rejects from stimulus and participant names (`Task 1/2_P01_export.csv` is now `Task 1 2_P01_export.csv`, not a folder).
* **Command line**: a study records what it was read from, in the app's own Source Metadata record (file names and sizes, parse date and duration, version, parse settings), so a study made on the command line opens in the app with that view filled, and adds `bytesRead`, the bytes the parser took in, and the parse warnings. `inspect` prints a short `source` block first: the files and hashes, `read.all`, the format, when and by what it was parsed, and what was left out (trials without fixation, events dropped). A read that stopped short of the size of its file is listed and refuses the write (`--lenient` keeps the difference in the record); a later `set` that reads no recording keeps the record, where it used to drop it.
* **Command line**: a metric is a sentence, not JSON: `metric medianFix = fixationDuration of any fixation stat median across mean`. The scope words are the app's own labels (`any fixation`, `aoi`, `type`, `channel`, `highest aoi`, `from`/`to`, `self-transitions`, `total`), `stat` is within a participant and `across` between participants, a window carries its unit (`1000ms`, `20fix`), and the line is stored in the study with every default written out. What the base cannot take is refused with what it can (`across sum` on a duration, `stat` where a participant has one value per cell). `help operations [verb]` prints the grammar, and `help metrics <metric>` its scopes and a line to copy. The study's history keeps the operations in this full form (`do`) and, when it differs, what was typed (`typed`). The app's **Operations (text)** export writes the same lines.
* **Command line**: files larger than 4 GB are read whole. Node's `openAsBlob` keeps only the low 32 bits of a file's size, so an 8 GB recording was read as its first ~4 GB without a word; recordings are now read by 64-bit offsets. For input of 256 MB or more the command restarts with a heap of 85% of the machine's memory (Node's default is about 4 GB; `GAZEPLOTTER_MAX_MEMORY=<MB>` sets it, and a `--max-old-space-size` of your own wins), and if the system stops it for want of memory it says so.
* **Command line**: AOI selections can be made (`select aois Branding Logo Slogan`, also for participants, stimuli, events and eye-movement types, `unselect` removes one) and used: `run --aois Branding` narrows a table as an AOI selection narrows a plot, the other AOIs counting as `No_AOI`; `--participants` and `--stimuli` take selections as before.
* **Metric data export**: the app's table follows the command line's rule: a participant with no fixation on a stimulus was not recorded there and has no rows for it, where the app wrote rows of zeros. The export message says how many such trials there were, and the run record's `emptyTrials` is now `noFixation`.
* **Command line**: `run --hide-no-aoi` leaves out the `No_AOI` rows and columns, as the app's export option does.
* **Event data**: Event files imported on their own while eye-tracking data is loaded can be added to it instead of replacing it, as one undo step; AOI names, plots and selections stay. Rows that match no loaded stimulus or participant are reported. See [Adding events to loaded data](/docs/upload-data/events#adding-events-to-loaded-data).
* **Event data**: Event files uploaded together with eye-tracking files no longer remove the events those files bring (such as a Tobii export's Event column) on the stimuli they touch, in the app and on the command line; a channel with the same name gets the occurrences of both.
* **Command line**: `--metrics all` leaves out the windowed (time-series) instances, as the app's Metric Data export does when it opens; it names them, and naming them in `--metrics` computes them. In a test run they were 4 of 34 instances and 87 % of the rows.
* **Command line**: `--metrics scalar` computes every instance that gives one number per trial; with `--format wide` it is a trial table without looking up ids.
* **Metrics**: *Trial duration* (`trialDuration`), the time from time 0 to the end of a participant's last record on a stimulus, saccades, blinks, and gaps included: the denominator for rates per second. See [Trial Duration](/docs/metrics/durations#6-trial-duration-trialduration) for what time 0 is in each format. Starter instances `transitionCount-visit-total` (switches between AOIs) and `returnCount-visit-total` give the transition and return matrices as one number per trial.
* **Figure labels**: qualifiers follow the quantity and unit in one parenthetical, separated by semicolons, as in a publication: *Transitions / count (Fixation pairs; summed; t ∈ [100, 5000] ms)*. An event window reads in interval notation (*t ∈ [Task start, next Response]*, *t ∈ GIS visible*), on an event-locked axis in the time from the event (*Time from Task start / ms (t ∈ [0, next Response])*); participants left out are named in the plot's subtitle.
* **Time range from events**: the Time range of every plot, the Metric Data export, and the command line (`--start "Task start+200"`) can start and end at an event: each bound is a time or an event channel, and with an event the number is an offset from an occurrence of it in each trial (the first, the n-th, or the last; its onset or its end), so every participant gets their own window. The end counts only occurrences after the start, so *Task start → Response* ends at the answer to that task. A participant without the event is left out, and the plot, the export message, and the run record say how many and why. Without event data, the menu offers to import event files. See [Time range](/docs/visualizations/aoi-comparison#time-range).
* **Metrics**: with a time range set, *Time to first fixation*, *Time to first eye movement*, and *Time to first event* count from the start of the range, and something already in progress when the range starts counts as 0. They used to report the time since time 0, which cannot express a latency within an interval that starts at a different moment in each trial. Without a time range nothing changes.
* **Comparison plots**: the 95% confidence interval of the mean uses Student's t with (participants − 1) degrees of freedom instead of the normal 1.96, which was too narrow for small samples (by 29% at n = 5, 11% at n = 12, 4% at n = 30, 1% at n = 120). For metrics drawn as every fixation or visit (*Fixation duration*, *Visit duration*, and their event and eye-movement counterparts), the interval also counts each participant's events together instead of as independent observations, so it is wider, often by far (2.7 times for one AOI of the demo data). Whiskers in earlier versions are narrower than the correct ones. With one participant there is no interval, and the tooltip no longer shows ±0; it gives n as events and participants.
* **Metric Data export**: the `Any_Fixation` row or column is written only for metrics that have a value for all fixations together (counts, durations, latencies). *Was fixated* showed 0 there even for a participant with fixations, and *Relative dwell time* always showed 100 %. The same holds on the command line.
* **Metric Data export**: the codebook has an `Empty_When` column, saying for each metric when its value is empty (undefined) rather than a number. `help metrics <metric>` shows it as `emptyWhen`.
* **Command line**: the run record lists the trials with no fixation, which the table leaves out (`emptyTrials`), and the run says how many. After `inspect` and after a table asked for with `--metrics`, a note says where the other forms of a metric are (`help metrics <metric>`).
* **Command line**: one entry and one writer. `set <study> [files]` makes the study from recordings (it comes first, and is made if it is not there) or changes it in place, and is the only command that reads recordings or writes; `--do` is the only way to change anything: operations in the app's own words, one a line, inline or in a file (`rename`, `select`, `unselect`, `design`, `metric`, `noaoi`). The study stores the design, the SHA-256 of the recordings, and a `history` of every call with its operations as typed. `inspect` shows the metric instances to name, the design and the history; `run` needs `--metrics`; `help metrics` replaces `catalog`; the `analysis` command, `--design`, `--out` on `set`, and the `<stem>.analysis.json` beside a table are gone. The run record names the study and the recordings it was made from, and its `rerun` is the study and the options.
* **Command line**: output is short. No boilerplate tips: `set` prints a first look (names, shared AOIs and events, trials with no fixation, the per-trial metric ids) once, when it makes the study; `run` ends with one line on what happened to the data (`3/4 trials in table (range …; 1 lack event: …; 1 no fixation)`) so a cut tail keeps it; a line is never said twice in a run.
* **Command line**: the table command is `run` (was `metrics`), and changes are operations, a line each (`rename aois "Logo *" Logo`), with no JSON to quote: each says what it did, a failing one is listed, and the app's **Export > Operations (text)** writes the same lines.
* **Command line**: `--per selection` gives one row per participant selection and stimulus instead of one per participant: the mean or the sum across participants (named in `Reduction`), with `N` and `SD`. See [Summaries across participants](/docs/advanced/headless#summaries-across-participants).
* **Stimuli and Participants**: Splitting merged stimuli after participants were merged (or the other way round) no longer leaves fixations under the wrong stimulus. AOIs and event channels renamed, recoloured or reordered after their stimulus was merged stay that way when the workspace is saved and reopened, when another stimulus is edited, and on undo. Two AOIs of one stimulus that share a name are no longer made one by merging the stimulus and splitting it again. A selection that held a merged stimulus or participant holds the one it was merged into, and keeps what was changed in it afterwards.
* **Operations**: a merge is a rename, as in the app: stimuli or participants that the renames give one name are merged (`rename participants P01_b P01`).
* **Metrics**: Two new metrics and one parameter. *Returns* (`returnCount`) counts looks from one AOI to another and straight back, per AOI pair; *AOIs fixated* (`fixatedAoiCount`) is the number of different AOIs a participant fixated. Every transition metric has a new **Skip fixations outside AOIs** option, so that gaze crossing the background between two AOIs is one transition between them. See [Transitions](/docs/metrics/transitions) and [Counts](/docs/metrics/counts-latency).
* **Stimulus Comparison**: A new plot compares one metric between stimuli: one row per stimulus, one dot per participant, with the mean and its 95% CI. See [Stimulus Comparison](/docs/visualizations/stimulus-comparison).
* **Command line**: `--metrics` also takes base metric ids from `help metrics`, and `help metrics <metric>` prints a metric's parameters, projections, and an entry to copy. `*` in a rename matches any characters, so one line groups many AOIs (`rename aois "Logo *" Logo`). `--participants` and `--stimuli` take patterns and mix names with selections. a file of operations may be UTF-16 (as PowerShell writes it), and a `*` in a file name is expanded where the shell does not. See [Headless GazePlotter](/docs/advanced/headless).
* **Command line**: Nothing is skipped silently. If a field, name, or metric cannot be applied, nothing is computed: each item is listed with the reason and the run exits with code 2 (`--lenient` goes on without them). Before, the table was written anyway, and a metric with an unsupported projection or a misspelled parameter was dropped or computed with defaults. Unknown commands, options, and metric names suggest the nearest ones, and `--out` refuses to overwrite a file the run reads.
* **Command line**: The table changed in three ways. A participant with no fixation on a stimulus has no rows there, where it had rows of zeros. The `Metric` column holds the name asked by in `--metrics`, or the instance id, where it held the label. The run record holds the arguments that repeat the run. `inspect` lists who is `missing` on each stimulus in place of who was `recorded`, and only the metric instances the files can feed.
* **File sizes**: a size divided by 1024 is labelled KiB, MiB or GiB (it read KB, MB, GB), in the app, in the Source Metadata export and on the command line. The numbers are unchanged.
* **Number labels**: values round half away from zero for negatives as for positives (-10.5 reads -11, it read -10), in gaze, amount and decimal labels. Matrix cells keep two significant digits below 1 (0.040, it read 0.0) and read whole numbers from 100. A duration just under a minute no longer reads *1m 60s* and has no fractional milliseconds, and playback time no longer reads *60.0 s*.
* **Scanpath similarity**: a frame narrower than its margins centres the nodes on that axis; it gave NaN positions for every node.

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
