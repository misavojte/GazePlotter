# SMI BeGaze upload

GazePlotter reads studies from SMI BeGaze, which SMI no longer supports. There are two ways in: the BeGaze experiment folder itself, with its stimuli, screen recordings and AOIs, or a metrics export.

## Load the experiment folder

BeGaze keeps each experiment as a folder in its database, on the computer where BeGaze runs: `%APPDATA%\SMI\BeGaze 2\BeGaze 2 Database\`, named after the experiment, for example `UrbanPlanner_FINAL-[17928692-...]`. It holds a file `experiment.sql` and hundreds of files without an extension. Nothing has to be exported from BeGaze.

1. Copy the whole folder, for example to a USB drive.
2. In GazePlotter, drop the folder on the window, or click **Import** and **Choose folder**. In the command line, give the folder's path.
3. When the eyes were recorded separately, choose the eye, as for the export (see [Both eyes](#both-eyes)).

What comes in:

- **Participants** by their BeGaze names. Participant properties are not read: they hold personal data such as names, age and eyesight, and GazePlotter has no participant attributes.
- **Fixations, saccades and blinks** of the chosen eye, with fixation positions, on each trial's own clock. In the test study, all 288,110 events equal BeGaze's export (start, end and position).
- **Picture and text stimuli** by name, with their images.
- **Screen recordings**: one stimulus per Experiment Center screen recording ("Screen recording 1", "Screen recording 2" and so on, in experiment order; rename them in the Stimuli Library). Each participant's recording is their own video on it, played as it is (Xvid needs no conversion).
- **Custom trials** made in BeGaze: one stimulus per custom trial, each participant's own video being the recording it was cut from, starting where the cut starts. A custom trial cut across two recordings loads without video, and the import says which.
- **AOIs** drawn in BeGaze, with their keyframes and when each one is shown. Disabled AOIs are left out.
- **Mouse clicks** as event channels. Keyboard input is not read.

Webcam video and audio are never read.

How the folder import compares with BeGaze's own export, and how to check it on your experiment: [Validation against vendor software](/docs/advanced/validation/).

GazePlotter reads these folders from formats learned by studying experiment folders we legitimately hold, written by the vendor's software. No vendor program code was decompiled, copied or included. The formats are not published and may change; a folder in a layout not yet seen is refused.

### Timing and counting

A screen recording's video **starts at** the time of its first frame, as BeGaze's frame table gives it (about 42 ms into the trial). The folder holds no other link between eye and video time; you can move the start in the [AOI Library](/docs/workspace/aoi-library#video-stimuli).

Fixations are counted on AOIs by GazePlotter's own rule: a fixation counts when its point is inside the outline in any frame it lasts, on the video's real frame times. BeGaze tests a single moment of each fixation instead. In the test study the two agree on 99.7% of 72,423 fixations on moving AOIs; every difference is a fixation on the edge of an AOI that moved during it, which GazePlotter counts on each AOI the point was in.

### Saving

The videos are saved inside the `.gazeplotter` file, so it can be large (9.7 GB for a study of 25 participants with 11 screen recordings each). Saving and opening read the videos from disk in pieces; the browser never holds them in memory whole.

## Export & upload basic data

Without the experiment folder, export the data from BeGaze. Stimuli, videos and AOIs then come as separate files ([AOI files](#aoi-files)).

### No overlaying AOIs

If you don't have multiple AOI hits in the same fixation (caused by AOI overlay), the `.csv` file can be exported from the SMI BeGaze software by selecting

1. `Export`
2. `Metrics Export`
3. `Event Statistics`
4. `Single`

In this tab, check the following metrics for export:

| Column Group             | Column Name                                                               |
| ------------------------ | ------------------------------------------------------------------------- |
| Presentation Information | Stimulus                                                                  |
| Participant Information  | Participant                                                               |
|                          | Participant Properties<br>\*if participant attributes needed for analysis |
| General Information      | Category                                                                  |
| AOI Information          | AOI Name                                                                  |
| Event Details            | Event Start Trial Time [ms]                                               |
|                          | Event End Trial Time [ms]                                                 |

Make sure that columns are separated by a tabulator (`tab`) and decimal separator is a point (`.`).

Then click `Export` to export the data.

The exported `.csv` file can be then simply uploaded to the workspace by clicking the `Import` button (see [Workspace Overview](/docs/workspace/)) and selecting this file for upload.

### Fixation positions

To use the plots that need positions, also check `Fixation Position X [px]` and `Fixation Position Y [px]`. Each fixation then stores its position: the mean of its samples, in stimulus pixels with the origin at the top left. Rows other than fixations get no position. The export works without these columns; position-based plots are then unavailable.

### Both eyes

With `Eye L/R` in the export, BeGaze writes every event once per eye. GazePlotter reads one eye, so no fixation is counted twice: when the file holds events of both eyes, the upload asks which eye to use (in the command line, `--prompt begaze-eye=left` or `right`). Closing the question loads nothing. Rows of neither eye, such as separators, are read as before, and an export with one eye, or with binocular events, is not asked.

After loading, a note in Metadata gives the eye used and the fixations of each eye, with how many are identical in both (same start and end), for example `right eye used. Fixations: left 91,556, right 91,484; 90,627 identical in both`. Report the eye and these numbers in your methods.

### Rows that are not read

A row is read only when its start and end times are numbers. Two kinds of rows are left out, and the import's notes list how many of each event type:

- Rows without an end time (`-`), such as `Left Click`.
- Rows whose time is not a number. A file opened and saved in a spreadsheet can have small decimals turned into dates, for example `3.9` into `3.IX`, often in the first fixation of each participant. GazePlotter does not guess the original value: export the file from BeGaze again and upload it without opening it in a spreadsheet.

### Data with overlaying AOIs

If you have multiple AOI hits in the same fixation (caused by AOI overlay), firstly export data as in the previous section.

Then, in the SMI BeGaze software, select:

1. `Export`
2. `Metrics Export`
3. `AOI Statistics`
4. `Single`

| Column Group             | Column Name                                                               |
| ------------------------ | ------------------------------------------------------------------------- |
| Presentation Information | Stimulus                                                                  |
| Participant Information  | Participant                                                               |
|                          | Participant Properties<br>\*if participant attributes needed for analysis |
| General Information      | Category                                                                  |
| AOI Information          | AOI Name                                                                  |
| Event Details            | Event Start Trial Time [ms]                                               |
|                          | Event End Trial Time [ms]                                                 |

Make sure that columns are separated by a tabulator (`tab`) and decimal separator is a point (`.`).

Then click `Export` to export the data.

After that, click the `Import` button (see [Workspace Overview](/docs/workspace/)) and select both the first exported `.csv` file and the second one for starting the upload and visualization.

## AOI files

The AOIs drawn in BeGaze's **AOI Editor** come in as outlines, with their keyframes and when each AOI is shown:

1. In SMI BeGaze, open **AOI Editor** and click **Save** to write the AOIs as an `.xml` file, one per stimulus or per participant's screen recording.
2. Name each file after its stimulus, and after the participant when the AOIs belong to one participant's recording (`Checkout P05.xml`).
3. Select the `.xml` files with the eye-tracking `.csv` files, or add them later with **Import**. **Attach pictures and videos** in the Stimuli Library shows how each file was matched.

The outlines are not checked against the video: open them in the [AOI Library](/docs/workspace/aoi-library#video-stimuli) to see them over it. When a screen already has outlines of an AOI a file brings, **Attach pictures and videos** asks whether to keep them (the default) or replace them with the file's. A new AOI takes the study's colors, not the file's.

With the AOI files, [Visible Time](/docs/metrics/durations#7-visible-time) and the Scarf Plot's [Shown rows](/docs/visualizations/scarf-plot#when-aois-are-shown) know when each AOI was on screen. Before its first keyframe, an AOI keyed at the file's earliest time holds that key's state; any other AOI is hidden. A participant's screen begins where the file says its screen recording began (BeGaze saves it as the editor's position at the first frame, about 83 ms into the trial), and nothing is shown before it; a screen whose **starts at** you already set keeps it. On the BeGaze dynamic sample, shown time equals BeGaze's own Visible Time for all 120 AOIs and participants.

Click events in the export (*Left Click*, *Right Click*) become event channels and mark the [AOI Library's video bar](/docs/workspace/aoi-library#video-stimuli).

Workspaces from earlier versions keep the AOI visibility events they were saved with.

## Sample data

You can download the sample data, including other formats, from [OSF Sample Data Storage](https://osf.io/j58v3).
