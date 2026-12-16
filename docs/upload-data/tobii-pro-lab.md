# Tobii Pro Lab

GazePlotter reads Tobii Pro Lab studies in two ways: the project folder itself, with no export, or a `.tsv` export.

## Load the project folder

Pro Lab keeps each project in a folder of its own on the computer where it runs, by default in `Documents\Tobii Pro Lab`, named after the project. The folder holds a file `tobii.project` and a folder `Data`.

1. Close Pro Lab. While it runs, it keeps changes in a log beside its database; a project with changes not yet written into the database is refused (*Pro Lab has changes to this project not yet saved into its database. Close Pro Lab, then load the folder again.*).
2. Copy the whole folder, for example to a USB drive.
3. In GazePlotter, drop the folder on the window, or click **Import** and **Choose folder**. In the command line, give the folder's path. Drop the project folder itself: a folder that holds it one level down is read as loose files.

What comes in:

- **Participants** by their names in Pro Lab. Participant properties are not read.
- **Recordings**, each on its own clock from where Pro Lab started recording. A participant's recordings count as one participant when they show different stimuli. Two recordings that show the same stimulus cannot share a cell, so the later one becomes a participant of its own, such as *P01 (2)*, and a note says so; join or rename it in the [Participant Library](/docs/workspace/participant-library/).
- **Stimuli**, pictures and videos, with their files and where each picture sat on the screen. A stimulus starts when Pro Lab recorded its first frame reaching the screen: the presentation time of that frame plus the recording's presentation latency. On the project the demo study comes from, this start lies between the same two samples as in Pro Lab's own export in all 52 stimulus intervals. A stimulus ends where the next one starts, or, when nothing follows it, when Pro Lab hid it, plus the latency. A stimulus shown twice in one recording becomes a second stimulus, such as *Cross (2)*.
- **Gaze samples** of both eyes at the tracker's rate: gaze point in pixels, eye position in millimetres and pupil diameter, invalid where Pro Lab marks the eye as not found. The sample counts are checked against the counts Pro Lab stores.
- **Fixations, saccades and the other eye-movement types** from [GazePlotter's I-VT](/docs/workspace/classification/), since a Pro Lab project stores no fixations. The import sets the study's classification to I-VT with the gaze filter selected in the project, and GazePlotter classifies the recordings after the study opens, with a progress line; plots that read eye movements wait for it. The setting can be changed on the Classification page. Pro Lab's *Fixation* and *Attention* filters and your own I-VT filters apply as they are. A *Raw* filter, or one using what GazePlotter's I-VT does not have (reclassifying short fixations as saccades, snapshot-based gaze direction, a noise window that keeps its full size near the ends), gives the *Fixation* preset instead, and a note names what differs. The filter's name is never read. On that same project, GazePlotter's fixations equal those Pro Lab computed in all 9,488 cases; see [Agreement figures](/docs/workspace/classification#agreement-figures).
- **AOIs** drawn in Pro Lab, as outlines with their keyframes. Between two keyframes an AOI moves in a straight line; after an inactive keyframe it is hidden until the next active one. Names are trimmed and unnamed AOIs left out.

Never read: recording names, participant properties, keyboard and mouse input, webcam video, audio and calibrations. Pro Lab's own cached I-VT results are not read either: the fixations are classified again from the samples.

Left out, with a note:

- recordings Pro Lab marks as broken or faulted, and recordings its database does not list;
- screen recordings: no project with them has been checked yet;
- the placement of a picture Pro Lab aligned to a side other than the centre or the top left on screens of different sizes, or fitted to a screen larger than the picture: it is not placed; pick how it was shown in the [Stimuli Library](/docs/workspace/stimuli-library/#pictures-and-videos).

### Pro Lab versions

The database format is not published and has changed between Pro Lab versions. GazePlotter reads projects last saved by Pro Lab 26.18 (database version 6) and refuses any other, naming the version it found; export the data as TSV instead. Only screen-based projects are read; a Glasses or other project is refused the same way, and so is a project with text AOIs. Each further version is added once a real project of it has been checked.

GazePlotter reads these folders from formats learned by studying project files we legitimately hold, written by the vendor's software. No vendor program code was decompiled, copied or included. The formats are not published and may change; unknown versions are refused.

How the import and the I-VT compare with Pro Lab's own results, and how to check them on your project: [Validation against vendor software](/docs/advanced/validation/).

## Export & upload a TSV

Without the project folder, export the data from Pro Lab.

### Export from Tobii Pro Lab

1. Open the **Analyze** tab and choose **Data Export**.
2. In the properties panel, set **Format** to `Single standard file (.tsv)`.
3. Include these columns (keeping the export small speeds up parsing). Spatial columns are optional.

| Column |
| :--- |
| Recording timestamp |
| Participant name |
| Recording name |
| Presented Stimulus name |
| Eye movement type |
| Eye movement type index |
| Event |
| Event value |
| AOI hit |

Optional spatial columns: `Mapped fixation X` / `Mapped fixation Y`, or `Fixation point X` / `Fixation point Y`.

4. Click **Export**.

### Upload

Click **Import** in the workspace and select the `.tsv` file.

#### Stimulus parsing

With an `Event` column in the export, GazePlotter asks before reading how to split the recording into stimuli (in the command line, `--prompt tobii-stimuli=<answer>`):

- **Media column** (`media`, chosen when the question opens): the `Presented Stimulus name` column, or `Recording media name` on rows where it is empty (the scene video of a glasses recording). For screen-based and glasses experiments.
- **Web stimulus events** (`web`): each visited URL is a stimulus.

Every other row of the Event column is an event, the `IntervalStart` and `IntervalEnd` markers included. Each pair of `<name> IntervalStart` and `<name> IntervalEnd` events also becomes an event that lasts, named `<name>`, listed under Events, so you can analyze the time during it on the recording's own stimulus: pick it at Start in a plot's [Time range](/docs/visualizations/#time-range), in the [Metric Data export](/docs/export/metric-data/), and in the command line with `--during "<name>"` (see [Time range](/docs/advanced/headless/#time-range)). An event that occurs several times in a recording counts over every occurrence, or over one you name. The markers stay events of their own, and the lasting event is made again from them whenever they change, as one made with [Pair start and end events](/docs/workspace/event-library/#pair-start-and-end-events). The import notes list:

- a marker without its partner (*Lone IntervalStart has no Lone IntervalEnd.*);
- a pair not made because its name is taken (*Task 3 IntervalStart and Task 3 IntervalEnd were not paired: an event named Task 3 exists.*);
- how many were made (*12 lasting events found. Pick one at Start in a plot's Time range.*).

GazePlotter 1.x could also make a stimulus of each such pair (the answers *Start and end events (IntervalStart, IntervalEnd)* and *Your own events*). Workspaces made that way open unchanged and keep those stimuli, with their AOIs, backgrounds and plots; **Current data** in [Import](/docs/advanced/source-metadata/#current-data) shows the old answer with a note. Importing the export again gives one stimulus per recording media with the pairs as events that last, usable as a time range; AOIs, backgrounds and plots made on the 1.x stimuli do not carry over to the new import. In the command line, `--prompt tobii-stimuli=intervals` is refused with *intervals was a 1.x choice*.

Closing the question loads nothing. The answer is kept with the data and shown under **Current data** in [Import](/docs/advanced/source-metadata/#current-data).

#### Recordings and stimuli

Each recording (a `Recording name` with its `Participant name`) is read on its own clock, the `Recording timestamp`, and its stimuli are stretches of it:

- With the media column, a stimulus starts and ends halfway between the last sample of one stimulus and the first of the next, within half a sample of the moment it reached the screen. On the Pro Lab project the demo study comes from, this point is 7.5 µs from the true start on average and 1.6 ms at most.
- With web events, a page runs from its `URLStart` to its `URLEnd`. A start without its end, or the other way round, leaves that page out of the recording, and **Not imported** lists it. A page that begins before the one before it has ended is left out with a note.
- A fixation that spans a stimulus change is cut there; each part keeps the fixation's position.
- A stimulus shown twice in one recording becomes a second stimulus, such as *Cross (2)*.


#### AOI hit columns

Each `AOI hit [<media> - <AOI>]` column names its media and its AOI. When the media or the AOI name itself contains ` - `, GazePlotter splits the header at the place that matches a media name in the file. A header it still cannot split keeps its whole text as the AOI name, and the import notes how many (*N AOI hit columns could not be split into media and AOI name*); rename the AOI in the [AOI Library](/docs/workspace/aoi-library/) if needed.

Every AOI the file declares on a stimulus exists in GazePlotter, even one nobody fixated: its dwell time, fixation count and visits read 0, and its time to first fixation stays empty. Earlier versions dropped such AOIs, so the number of AOIs, means across AOIs, and the least-dwelled AOI can differ from 1.11.

#### Spatial coordinates

If coordinate columns are present, each fixation segment stores one coordinate, in one coordinate frame per stimulus. A recording's own stimuli use `Fixation point X` + `Fixation point Y`. A web page with its own `Mapped fixation X [page]` + `Mapped fixation Y [page]` columns uses those, else the unsuffixed `Mapped fixation X` + `Mapped fixation Y`.

#### Snapshots and frames

Gaze that Pro Lab mapped onto a snapshot (`Mapped fixation X [snapshot]` + `Mapped fixation Y [snapshot]`) is read between the snapshot's markers, from `<snapshot> IntervalStart` to `<snapshot> IntervalEnd`. It becomes a frame: a stimulus of its own, shown in a second recording of the participant named like *Recording 3, Shelf A*, on the same clock.

- The frame's fixations are the export's mapped fixations, with their mapped type and position. An empty mapped cell is a fixation that was not mapped onto the snapshot, so it gets no position (never one from `Fixation point`, which is in another frame).
- A file with unsuffixed `Mapped fixation X` + `Mapped fixation Y` columns (a single-snapshot export) gives every snapshot marked without columns of its own a frame on those columns.
- Two snapshots open at once are two frames, each in its own pixels. The scene keeps its own positions.
- `AOI hit [<snapshot> - <AOI>]` columns go to the frame; the events between its markers are on it too.
- When a snapshot's markers do not pair in a recording, its frame for that recording is left out, **Not imported** lists it under the scene recording it comes from, and a time range during that snapshot leaves the same recording out.
- A snapshot with markers but no mapped position in a recording, and mapped columns without markers, make no frame; the import notes say which.
- GazePlotter's own fixation detection runs on the recording the frames come from, not on the frames, which have no gaze samples.

Both X and Y must be present; the first valid pair in a segment is used. Workspaces saved before GazePlotter 1.10.2 keep the coordinates they were parsed with until the data is uploaded again.

#### Gaze samples

Export the per-eye columns too, and the recording's gaze samples come in with it, ready for [GazePlotter's I-VT or I2MC](/docs/workspace/classification/). The export's own fixations stay in use until you choose a method on the Classification page. An export with gaze samples and no fixations (raw gaze only) sets I-VT with the *Fixation* preset, and GazePlotter classifies after the study opens.

In Pro Lab the columns are ticked in **Data Export** (the **Analyze** menu), in its list of data to export, by the names in the first column below; the newer Pro Lab versions write the unit in brackets, as here. The capabilities they give are named in the last column: *gaze samples* for the samples, *visual angle* for classifying them.

| Column | Needed for |
| :--- | :--- |
| `Sensor` | Telling eye tracker rows from rows of other sensors |
| `Gaze point left X`, `Gaze point left Y`, and the same for right | Gaze samples (px) |
| `Validity left`, `Validity right` | Which samples are valid: only `Valid` |
| `Eye position left X [DACS mm]` (and Y, Z), and the same for right | Visual angle: I-VT and I2MC |
| `Gaze point left X [DACS mm]` (and Y), and the same for right | Visual angle: the screen's size in mm |
| `Recording resolution width [px]`, `Recording resolution height [px]` | Visual angle |
| `Pupil diameter left`, `Pupil diameter right` | Kept with the samples |

- Older exports write the unit in parentheses (`Eye position left X (DACSmm)`); both forms are read.
- The combined `Gaze point X` and `Gaze point Y` are never read as samples: Pro Lab writes them after its own eye selection and gap fill-in.
- One eye's columns alone give that eye's samples.
- The sample rate is the median step between samples, to the whole Hz.
- The screen's size in mm comes from the gaze in mm against the gaze in px. When the two are not one scale apart (every valid point within 1 px of it), the recording has no screen position, so no visual angle, with a note.
- Without the eye positions, the gaze in mm or the resolution, the samples still come in, and a note names the missing columns: GazePlotter classifies them once the screen's size and the viewing distance are typed in [Stimuli](/docs/workspace/stimuli-library#screens-real-pictures-and-distance).

A gaze sample takes 56 bytes in the workspace file with both eyes: about 4 MB for 20 minutes at 60 Hz, 242 MB for one hour at 1200 Hz. Leave the per-eye columns out when GazePlotter need not classify the eye movements.

## AOI files

AOIs exported from Pro Lab's **AOI** tab (**Export**, an `.aois` or `.json` file) come in as outlines, with their keyframes and when each AOI is shown. Name each file after its stimulus (and participant, for one participant's own recording) and select it with the `.tsv`, or add it later with **Import**; **Attach pictures and videos** in the Stimuli Library shows how each was matched. Keyframe times are read as recording time; this has not yet been checked against a Pro Lab export, so open the outlines in the [AOI Library](/docs/workspace/aoi-library#video-stimuli) and look before you report visible times.

Workspaces from earlier versions keep the AOI visibility events they were saved with.

## Sample data

Download sample files from the [OSF Sample Data Storage](https://osf.io/j58v3).
