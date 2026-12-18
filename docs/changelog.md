# Changelog

What changed in each version of GazePlotter, newest first. Version 2.0.0 starts with the numbers that differ from 1.x for the same data.

On this page: [2.0.0](#200), [1.11.1](#1111), [1.11.0](#1110), [1.10](#110x), [1.9 and before](#19x).

## 2.0.x

### 2.0.0

* *Not released yet*

#### Numbers that change from 1.x

The same data can give other numbers than in 1.x. To repeat an old number exactly, [compute it with the old version](#compute-with-the-old-version). As a check, the ready-made metrics of the [demo study](/docs/upload-data/) were computed with 1.11.1 and 2.0.0. All values of named AOIs, whole recordings, eye movements and events were the same. The values of No AOI, the transitions to and from it, and the similarities between scanpaths differed.

These numbers can change as soon as you open a study saved by 1.x:

| What changes | Which studies | To get the 1.x value |
| --- | --- | --- |
| No AOI is smaller. Fixations off the picture or video, or at a time when the video was not shown, are now [Outside the stimulus](/docs/methods/counting/#no-aoi-and-outside-the-stimulus) | With a video attached, or with a picture and gaze positions | Add up No AOI and Outside the stimulus. This works for dwell time, its share and fixation count. For the other metrics, see [Pictures as in 1.x](#pictures-as-in-1x) |
| Levenshtein and Needleman-Wunsch similarity leave out fixations Outside the stimulus | With a video attached, or with a picture and gaze positions | Set [**Fixations in no AOI**](/docs/metrics/#fixations-in-no-aoi) to *Keep*. A few pairs can still differ, in the demo study 5 of 312 for Levenshtein and 7 for Needleman-Wunsch. For exact values, see [Pictures as in 1.x](#pictures-as-in-1x) |
| No AOI and Outside the stimulus are two places in a sequence. This changes Transition similarity, Returns, Transition probability with **Step** above 1, and recurrence metrics that include fixations in no AOI. *Mean* over a transition matrix changes too, because the matrix has one more row and column | With a video attached, or with a picture and gaze positions | For pictures, see [Pictures as in 1.x](#pictures-as-in-1x). For *Mean*, divide *Sum* as in the next row. Transition counts between named AOIs did not change |
| With *Skip*, transitions to and from No AOI have no value instead of 0. *Mean* and *Min* over a matrix then read the cells between AOIs only | With **Skip fixations outside AOIs** on in 1.11 | For *Mean*, divide *Sum* by the number of cells in 1.x: with 6 AOIs and No AOI, 7 × 7 = 49, or 42 without self-transitions. 2.0 divides by 36, or 30. *Min* of a count was always 0 |
| Transition metrics, Returns, recurrence metrics, all similarities except Heatmap overlap, the Recurrence Plot by AOI and the ScanGraph export [are not computed](/docs/metrics/#metrics-that-are-not-computed) | Where two shown AOIs share a fixation | Not in 2.0. 1.x counted the fixation twice, gave it to one AOI or left it out. If you published such a value, compute it again with an AOI selection without the overlap |
| AOI Timeline does not draw *Stream* and *Distribution* for [AOIs that cannot be stacked](/docs/visualizations/aoi-timeline/#when-aois-cannot-be-stacked) | Plots of any metric but dwell time, or of AOIs that share a fixation | Set **Layout** to *Ridgeline* or *Heatmap* |
| A participant without a recording on the stimulus no longer counts as 0 | Where not everyone saw every stimulus. It concerns AOI Comparison (dwell time, visits, fixations, *Was fixated*), Event Comparison, Eye-movement Comparison, Metric Correlation, and means in Transition Matrix | Not in 2.0. 1.x gave the new values with **Hide empty** on. A person who saw the stimulus but never looked at the AOI [still counts as 0](/docs/methods/counting/#empty-and-0) |
| A [time range](/docs/visualizations/#time-range) around a later occurrence of an event, such as from 200 ms before to 800 ms after the *2nd* click, ends after that same click. In 1.x it could end after the click before it | Where the event repeats within the length of the range | Not in 2.0: the old range was too short |
| Participants or stimuli whose names differ only in capitals or in spaces around them become one, such as *p01* and *P01*. If both have a recording of the same stimulus, they stay two, and the second is *P01 (2)* | With such names. It also happens when you import | Open the joined item in its library, click **Show** beside **Made from**, then **Make it its own** |
| The [Recurrence Plot](/docs/visualizations/recurrence-plot/#settings) by AOI leaves out fixations in no AOI. Its axes are shorter and the fixation numbers shift | Plots with **Recurrence** by *AOI* | *Keep* brings them back, but they now recur with each other. In 1.x each recurred only with itself. The recurrence metrics left them out already |
| [ScanGraph files](/docs/export/scangraph/) write No AOI as `-`. It was `#`, which ScanGraph ignored | All with fixations in no AOI | Set **Fixations in no AOI** to *Skip* |
| The [automatic radius](/docs/visualizations/fixation-heatmap/#choosing-a-radius) of a heatmap and of Heatmap overlap is 3 degrees | Once the screen's size and the viewing distance are known | Type the old radius at **Radius R** |
| A [time range](/docs/visualizations/#time-range) holds only the recorded part. Where a recording ends before the **End** you set, plots divide time shares by the recorded part and show it as Trial duration, as exports did. A recording that ended before the range starts is left out instead of 0 | With an **End** or **Start** past the end of some recordings | Not in 2.0: the old values counted time nobody recorded. See [the end of a recording](/docs/methods/counting/#time-0-and-the-end-of-a-recording) |
| Event metrics leave out a participant the imported events do not name, such as one whose event file is missing. 1.x counted them as 0. A study of events alone now has rows in the metric export | Event Comparison, event metrics in every plot and export | Not in 2.0. A participant the events name but without one event is still 0 for it |
| Metric Timeline and Scanpath Similarity leave out a participant with no fixation on the stimulus, as other plots do. Metric Timeline had them as 0 in counts and times, Scanpath Similarity as a row of zeros. Metric Timeline has no **Hide empty** | Recordings with other eye movements but no fixation | Not in 2.0 |

These numbers change only when you import files again or combine workspaces. A 1.x study that you only open keeps its recordings as they were read:

| What changes | Which data | To get the 1.x value |
| --- | --- | --- |
| A Tobii participant is one person. 1.x made one participant of each recording, such as *Rec1 P01* and *Rec2 P01*, so n and every mean can differ. If two recordings of a person show the same stimulus, the second becomes *P01 (2)* | Tobii Pro Lab exports with [several recordings per participant](/docs/upload-data/tobii-pro-lab/#recordings-and-stimuli) | Not in 2.0. Operations written for the old names no longer fit |
| A stimulus shown twice in a recording is two stimuli, *Cross* and *Cross (2)*. 1.x made one of them | Tobii Pro Lab exports | Not in 2.0 |
| A stimulus that a participant saw in two trials is two stimuli, *web.png* and *web.png (2)*, each from its own time 0. 1.x laid both trials over each other, so counts and times of that stimulus were too high | SMI BeGaze exports with the `Trial` column, and experiment folders | Not in 2.0: the old numbers were wrong |
| The first or last eye movement of a stimulus can be half a sample interval longer, 8.3 ms at 60 Hz | Tobii Pro Lab exports | Not in 2.0 |
| Times are in ms. 1.x read Gazepoint's seconds as ms, so every duration and time was 1000 times too small. Each stimulus counts from its [onset](/docs/upload-data/gazepoint/#time-0), not from the start of the file | Gazepoint files | Not in 2.0: the old times were wrong. Counts are the same. An event file written for 1.x counted from the start of the file; subtract the stimulus's onset |
| `IntervalStart` and `IntervalEnd`, or your own start and end events, no longer make stimuli. They make [events that last](/docs/upload-data/tobii-pro-lab/#events) on the recording's stimulus | Tobii Pro Lab exports read this way in 1.x | Pick the event at **Start** of the [time range](/docs/visualizations/#time-range). AOIs, pictures and plots of the 1.x stimuli do not carry over |
| [Gaze on a snapshot](/docs/upload-data/tobii-pro-lab/#snapshots-and-frames) stays with the snapshot. In 1.x another stimulus shown at that time could take its coordinates | Tobii Pro Lab glasses recordings | Not in 2.0: the old positions were wrong |
| AOIs that nobody fixated [appear](/docs/upload-data/tobii-pro-lab/#aois-in-an-export). The number of AOIs, the lowest AOI and means across AOIs can differ | Tobii Pro Lab exports | Pick an AOI selection without them |
| A decimal comma is read. `240,5` was 240 in 1.x and is 240.5 | CSV files and SMI BeGaze exports with a decimal comma | Not in 2.0: the old numbers were wrong |
| A cell that is not wholly a number [is not read](/docs/upload-data/custom-csv/#shared-rules). From `1000ms`, 1.x took 1000. Now a row with such a time is left out | CSV files with units in the cells | Delete the unit from the cells |
| Times keep their full precision. 1.x kept about 7 digits: 100 s into a recording, a time was off by up to 0.004 ms, and a duration by up to 0.008 ms | Recordings with fractions of a ms | Not in 2.0 |
| An [event file](/docs/upload-data/events/#adding-events-to-loaded-data) imported again replaces its earlier rows. 1.x added them, so events counted twice | Where you import the same event file twice | Not in 2.0: the doubled count was wrong |
| When you [combine workspaces](/docs/export/workspace/#combining-workspaces), stimuli and participants join by the names you see. 1.x joined them by the names in the recordings. One `map.png` renamed *Pre* in one file and *Post* in the other became one stimulus; now it stays two. `a.png` and `b.png`, both renamed *Map*, stayed two; now they become one | Workspaces in which you renamed stimuli or participants | Before you combine, give them one name to join them, or two names to keep them apart |

##### Pictures as in 1.x

In a copy of the 1.x study, set **Placement** of each picture to [*It moved, or not known*](/docs/workspace/stimuli-library/#where-a-picture-was-shown). Outside the stimulus can then not be told, and its fixations count as No AOI again. In the demo study, all ready-made metrics except Heatmap overlap then had their 1.11 values.

- Do not use it with AOIs that you drew. Their values would be missing.
- On a video, fixations before it starts or after it ends stay Outside the stimulus.

##### Compute with the old version

Version 1.11.1 still gives every metric as it was, on the [command line](/docs/advanced/headless/). It writes tables, not figures. It cannot open a study saved by 2.0, so keep a copy of the old file:

```bash
npx gazeplotter@1.11.1 run study.gazeplotter --metrics absoluteTime --out old.csv
```

#### New data and methods

* **Tobii Pro Lab project folder**: Drop the project's folder on the page, with no export. Participants, gaze samples, pictures, videos and AOIs come in. Only screen-based projects of Pro Lab 26.18 are read. Recording names, participant properties, events, keyboard, mouse, webcam and audio are not. See [Load the project folder](/docs/upload-data/tobii-pro-lab/#load-the-project-folder).
* **SMI BeGaze experiment folder**: Drop the experiment's folder on the page. Fixations, saccades, blinks, stimuli, each participant's screen recordings, custom trials, AOIs and mouse clicks come in. Clicks are now read from a BeGaze export too. Participant properties, webcam and keyboard are not read. See [Load the experiment folder](/docs/upload-data/smi-begaze/#load-the-experiment-folder).
* **Classification**: GazePlotter can find fixations in gaze samples itself, with I-VT or I2MC. Files with fixations keep theirs until you change it. A Tobii Pro Lab project folder is classified with I-VT. Two classifications can be compared, and exports name the source in `Classified_By`. In one project, I-VT gave the same 9488 fixations as Pro Lab. See [Classification](/docs/workspace/classification/).
* **I2MC**: This method suits noisy data with lost samples, such as from infants. In a check with 13 recordings at 300 Hz, 99.44% of samples got the same class as from the authors' program. See [I2MC](/docs/workspace/classification/#i2mc) and [how it was checked](/docs/advanced/validation/#i2mc-against-the-authors-reference-implementation).
* **Gaze samples in Tobii exports**: With the columns for each eye, the samples come in and can be classified. See [Gaze samples](/docs/upload-data/tobii-pro-lab/#gaze-samples).
* **Snapshots**: A snapshot onto which Pro Lab mapped gaze is a stimulus of its own, beside the scene video. See [Snapshots and frames](/docs/upload-data/tobii-pro-lab/#snapshots-and-frames).
* **Screens and placement**: **Stimuli** asks for the screen's size, the viewing distance and how each picture was shown, where AOI hits or visual angle depend on them. See [Checks](/docs/workspace/stimuli-library/#checks).
* **Videos**: GazePlotter reads videos frame by frame, so an exported figure shows the exact frame, and AOIs follow the video's real frame times. Xvid, DivX and TechSmith recordings play without conversion. See [File formats](/docs/workspace/stimuli-library/#file-formats).
* **Each participant's own video**: In a study of an app or a website, a stimulus can hold one screen recording per participant. AOIs drawn for one person can be copied to the others and checked there. See [Each participant's own video](/docs/workspace/stimuli-library/#each-participants-own-video).

#### New in AOIs, participants and metrics

* **Drawing AOIs**: Draw boxes, ovals and polygons on a picture or video. On a video they can move and hide. See [Draw AOIs](/docs/workspace/aoi-library/#draw-aois).
* **AOI files**: AOI files of SMI BeGaze (`.xml`) and Tobii Pro Lab (`.aois`) come in as outlines, no longer as events. The Scarf Plot shows when an AOI was on screen. Workspaces from earlier versions keep the AOI visibility events they were saved with. See [Import AOI files](/docs/workspace/aoi-library/#import-aoi-files).
* **Participant variables**: Add groups, ages or scores from a table, and correct them in **Participants**. Plots and exports offer each group, such as *Group: control*. See [Add a table](/docs/workspace/participant-library/#add-a-table).
* **Libraries**: Stimuli, AOIs, participants, events and eye-movement types are edited in one way, under **Data** in the panel. Each change applies at once and can be undone. AOIs of one name are one AOI on all stimuli, with one color. See [How every library works](/docs/workspace/#how-every-library-works).
* **Time range during an event**: Pick an event that lasts, such as a task, and the range runs to its end. The time an AOI is on screen can be picked too, such as *Menu shown*. A range can cover one occurrence or *Every* one, and the time between them is left out. An axis title such as *N = 28 of 30* says how many recordings lack the event. See [Time range](/docs/visualizations/#time-range).
* **Events that last**: **Pair start and end events** replaces **Create intervals…**. The paired event is made again when its start or end events change. `IntervalStart` and `IntervalEnd` of a Tobii export are paired on import. See [Pair start and end events](/docs/workspace/event-library/#pair-start-and-end-events).
* **Events as rows and columns**: Stimulus Comparison and Metric Matrix can compare tasks within one recording. See [Rows for events](/docs/visualizations/stimulus-comparison/#rows-for-events).
* **Visible time**: This new metric says how long an AOI was on screen. Time to first fixation can count from that moment, with **From when the AOI is visible**. See [Visible time](/docs/metrics/durations/#visible-time) and [AOIs that appear during a video](/docs/metrics/counts-latency/#aois-that-appear-during-a-video).
* **Fixations in no AOI**: All metrics that read fixations as a sequence share this setting. It replaces **Skip fixations outside AOIs**. See [Fixations in no AOI](/docs/metrics/#fixations-in-no-aoi).

#### New in plots and exports

* **One panel**: Everything outside the plots is in one panel on the left: the study, its data, the list of plots, and the settings of the plot you click. It replaces the buttons at the top and the settings on the right. See [The screen](/docs/workspace/#the-screen).
* **SVG figures**: Every plot can be exported as a vector drawing, beside PNG and JPG. See [SVG](/docs/export/figures/#svg-vector-figures).
* **Comparison plots**: Stimulus Comparison, Event Comparison and Eye-movement Comparison share their value axis when metric and size are the same and the scale is automatic, as in AOI Comparison. See [Shared scales](/docs/visualizations/#shared-scales).
* **Legends**: The legends of Scarf Plot and AOI Timeline list every shown AOI, but anything else, such as No AOI, only where it is drawn. Plots that share a time axis share their legend, and AOI Timelines of one metric also share their value scale.
* **Renamed settings**: **Hide No AOI** is now **AOIs only**, and it hides Outside the stimulus too. **Window (ms)** of a metric is now **Bin (ms)**. **Hide empty** stays only in Scarf Plot, Metric Timeline and Metric Matrix.
* **Metric export**: One table can hold several time ranges, with one row per recording or per occurrence of an event. The columns `Time_Range` and `Occurrence` tell them apart. Every table has the new column `Classified_By`, so read columns by name in your scripts. See [Columns](/docs/export/metric-data/#columns).
* **Export dialogs**: Every export shows what it will write before you click. See [Steps](/docs/export/#steps).
* **Board**: **Zoom to fit** stops at about 67%, so text stays readable. The browser's Back button closes an open library or dialog. See [Move around the board](/docs/workspace/#move-around-the-board).
* **Offline**: GazePlotter opens without an internet connection after one visit, and an update no longer removes the stored program. See [Work offline](/docs/advanced/download-gazeplotter/#work-offline).

#### Files and the command line

* **Workspace files**: 1.x cannot open a study saved by 2.0. Files of every earlier version still open. Gaze samples and the fixations GazePlotter found are saved in the file. A later version keeps these fixations until you classify again. See [What it includes](/docs/export/workspace/#what-it-includes).
* **Studies from 1.x**: If AOIs share fixations, a message says so each time you open the study, until you save it in 2.0. **Current data** names these AOIs, and how many fixations are now Outside the stimulus. See [Studies saved by 1.11 or earlier](/docs/advanced/source-metadata/#studies-saved-by-111-or-earlier).
* **Import record**: It lists the files read from a folder and what was left out. See [Current data](/docs/advanced/source-metadata/#current-data).
* **Plots on the command line**: `plot` draws 14 plot types as SVG or PNG. `plan` says what a change would do, without writing it. See [Plots](/docs/advanced/headless/#plots) and [Check a change first](/docs/advanced/operations/#check-a-change-first).
* **Time ranges on the command line**: `--during "Task 3"` limits a table to an event that lasts. `#every` takes every occurrence, and `--rows occurrence` writes one row for each. See [Time range](/docs/advanced/headless/#time-range).
* **New operations**: `variable`, `classification`, `screen`, `placement` and `coordinates` do what the libraries do. See [All operations](/docs/advanced/operations/#all-operations).
* **Capabilities**: `inspect` says what the data allow for each recording, such as visual angle, and how to get what is missing. See [Capabilities](/docs/advanced/headless/#capabilities).
* **More recordings**: Recordings can be added to a study whose participants or stimuli are joined. A recording the study already has is refused, also when its participant or stimulus was renamed. See [Add recordings to a study](/docs/advanced/headless/#add-recordings-to-a-study).
* **Old lines in scripts**: `skip_no_aoi` and `include_no_aoi` are refused, with the setting to write now. `--prompt tobii-stimuli=intervals` is refused too. In the exported table, Outside the stimulus is the AOI `Outside_Stimulus`, which was part of `No_AOI`. See [Refused lines](/docs/advanced/operations/#refused-lines).

## 1.11.x

### 1.11.1

* *Released on December 6, 2026*
* **Performance**: On large datasets, merging stimuli or participants, saving with merges, combining workspaces, and per-file CSV export are fast and use little memory.
* **Fixes**: Scarf Plot and AOI Timeline ignore a hidden time limit from workspaces saved before 1.10.2.
* **Other Changes**: The Source Metadata CSV matches the report on screen, which now lists merges. Metric lines take `stat` only; the old `statistic=` parameter is gone.

### 1.11.0

* *Released on December 2, 2026*
* **Time Range from Events**: The Time range of every plot, the Metric Data export, and the command line can start and end at an event (its first, n-th, or last occurrence, plus an offset), so each participant gets their own window, such as *Task start → Response*. Participants without the event are left out and counted. See [Time range](/docs/visualizations/#time-range).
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
* **Highlights**: Click a legend item, AOI label or row label to highlight it; selected plots highlight it together. See [Interactivity](/docs/visualizations/scarf-plot/#hovering-and-clicking).
* **Add Visualization**: Plots are listed in three sections with pictures and a search box; plots your data cannot use are listed last with the reason.
* **Metrics**: A zero-length segment on the edge of a time range or window is now counted once instead of dropped, so counts and RQA can change there. See [Windowing](/docs/methods/counting/#fixations-at-the-edge-of-a-time-range).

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
* **Event-only Datasets**: A [Custom CSV event file](/docs/upload-data/events/#event-files) can now be uploaded on its own; the workspace opens with an Event Comparison plot and gaze analysis stays hidden. Symmetrically, datasets without events no longer offer event metrics or the Event Comparison plot: metrics and plots follow what the data actually contains.
* **Internals**: Reworked legend height calculation, unified figure export internals, and prepared the library for embedding in other apps.

### 1.9.3

* *Released on August 11, 2026*
* **Eye-movement Types**: Added [eye-movement type metrics](/docs/metrics/eye-movement) (per-type counts, time budgets, segment durations, and saccadic latency) and the [Eye-movement Comparison](/docs/visualizations/eye-movement-comparison) plot that draws them, one distribution per type. Types merged in the [Eye-movement Type Library](/docs/workspace/eye-movement-type-library) are measured as one, and each metric can also be picked at a single type for the scalar plots.
* **Linked Hovering**: Hovering one plot marks the same moment and the same participant in the others, within a stimulus for moments and across stimuli for participants. See [Linked Hovering Across Plots](/docs/visualizations/#linked-hovering).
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
