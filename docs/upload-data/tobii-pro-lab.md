# Open Tobii Pro Lab exports and projects

Open Tobii Pro Lab data in the browser from a TSV export or from the project folder itself.

| | Use it for | What you get |
| --- | --- | --- |
| [TSV export](#export-a-tsv-from-pro-lab), the usual way | Any version of Pro Lab and any kind of study: screen, glasses, web pages | Fixations as Pro Lab classified them, AOI hits and events. Pictures and videos are attached later |
| [Project folder](#load-the-project-folder) | Only screen-based projects last saved by Pro Lab 26.18 | Pictures, videos, AOI outlines and gaze samples without any export, but no events |

To find the version, open the file `tobii.project` in the project folder with a text editor. The version stands after `LastSavedInVersion`, for example `26.18.3334`.

On this page: [TSV export](#export-a-tsv-from-pro-lab), [project folder](#load-the-project-folder), [what comes in](#what-comes-in), [recordings and stimuli](#recordings-and-stimuli), [events](#events), [AOIs](#aois-in-an-export), [AOI files](#aoi-files), [positions](#spatial-coordinates), [snapshots](#snapshots-and-frames), [gaze samples](#gaze-samples), [not read](#not-read), [messages](#messages).

## Export a TSV from Pro Lab

1. In Pro Lab, open the **Analyze** tab and choose **Data Export**.
2. In the properties panel, set **Format** to `Single standard file (.tsv)`.
3. Tick the columns in the table below. GazePlotter does not read other columns, and they make the file larger.
4. Click **Export**.
5. In GazePlotter, click **Import**, then **Choose files**, and pick the `.tsv` file. You can also drop it on the page.
6. If GazePlotter asks where the stimuli come from, keep the first answer and click **Load data**. The second answer is for studies of [web pages](#media-column-or-web-pages).
7. Check under **Data**: **Participants** and **Stimuli** list the names from Pro Lab, and **Areas of Interest** lists your AOIs.

| Column | What it brings |
| --- | --- |
| `Recording timestamp` | Times. Always needed |
| `Participant name`, `Recording name` | Participants. A participant without a name takes the recording's name |
| `Presented Stimulus name` | Stimuli |
| `Recording media name` | For glasses: the scene video as a stimulus |
| `Eye movement type`, `Eye movement type index` | Fixations, saccades and the other types |
| `Sensor` | Only rows of the eye tracker are read as gaze. Without this column, the times of eye movements can be shorter, and a note says so |
| `Event`, `Event value` | Events, and the addresses of web pages |
| `AOI hit` | AOIs |
| `Fixation point X`, `Fixation point Y` | Positions, for the Scanpath, the Fixation Heatmap and AOIs you draw in GazePlotter |
| `Mapped fixation X`, `Mapped fixation Y` | Positions on snapshots and web pages |
| [Columns of each eye](#gaze-samples) | Gaze samples. Only needed to classify the eye movements again |

Leave the column names as Pro Lab writes them, with the unit in brackets, such as `Recording timestamp [ms]`. A `Recording timestamp` without a unit is read as microseconds.

Next, attach the pictures in the [stimuli library](/docs/workspace/stimuli-library/#pictures-and-videos), [add groups](/docs/workspace/participant-library/#add-a-table) or [add a plot](/docs/workspace/#add-a-plot).

### Media column or web pages

If the export has an `Event` column, GazePlotter asks the question **Tobii Pro Lab stimuli**:

- *Media column: screen-based and glasses experiments* is the usual answer and is already chosen. Each name in `Presented Stimulus name` becomes a stimulus. Where that cell is empty, `Recording media name` is used.
- *Web stimulus events: each visited URL is a stimulus* is for studies where participants browsed web pages. Each page becomes a stimulus of its own.

The [import record](/docs/advanced/source-metadata/#current-data) keeps your answer. On the [command line](/docs/advanced/headless/), answer with `--prompt tobii-stimuli=media` or `--prompt tobii-stimuli=web`.

## Load the project folder

GazePlotter reads screen-based projects last saved by Pro Lab 26.18. It refuses projects of other versions, Glasses projects and projects with text AOIs. For those, [export a TSV](#export-a-tsv-from-pro-lab).

1. Close Pro Lab. While Pro Lab is open, the folder may lack your last changes. GazePlotter then refuses it.
2. Find the project folder. Pro Lab normally keeps its projects in `Documents\Tobii Pro Lab`. The right folder holds the file `tobii.project` and the folder `Data`.
3. Copy the whole folder if you work on another computer.
4. In GazePlotter, click **Import**, then **Choose folder**, and pick the folder that holds `tobii.project`. You can also drop it on the page.
5. Wait until GazePlotter has classified the eye movements. Plots that need fixations are drawn only then.
6. Check under **Data**: participants have their names from Pro Lab, and stimuli have their pictures and videos.

On the command line, give the folder's path in place of a file.

### Fixations in a project

GazePlotter does not read the fixations that Pro Lab computed. It computes them from the gaze samples with [its own I-VT](/docs/workspace/classification/#i-vt), a method that classifies by the speed of the eye. [Validation](/docs/advanced/validation/#i-vt-against-tobii-pro-lab) compares the result with Pro Lab.

GazePlotter's I-VT uses the gaze filter that is selected in the project: *Fixation*, *Attention* or an I-VT filter of your own. Some filters cannot be followed:

- the filter *Raw*,
- filters that reclassify short fixations as saccades,
- filters that use snapshot-based gaze direction,
- filters that keep the full noise window near the ends,
- filters with an eye selection or a value that GazePlotter's I-VT does not offer.

For these, GazePlotter uses its *Fixation* preset, and a note names what differs. To choose another method, open **Eye movements** in the panel and click **Classification**.

### AOIs and pictures in a project

AOIs come in as outlines. AOIs without a name are left out.

A keyframe is a moment for which Pro Lab stored an AOI's shape and place. Between two keyframes the outline moves in a straight line. The AOI is hidden before its first keyframe. It is also hidden from an inactive keyframe to the next active one.

GazePlotter also reads where on the screen each picture was shown. If a note says that this is unclear for some pictures, set [where each was shown](/docs/workspace/stimuli-library/#where-a-picture-was-shown) in the stimuli library. AOI hits depend on it.

## What comes in

| | TSV export | Project folder |
| --- | --- | --- |
| Pictures and videos | no, [attach the files](/docs/workspace/stimuli-library/#pictures-and-videos) | yes |
| Fixations | yes, as Pro Lab classified them | computed by GazePlotter's I-VT |
| Saccades | yes, as Pro Lab classified them | computed by GazePlotter's I-VT |
| Blinks | no. Time without gaze is *EyesNotFound* | no. Time without gaze is *EyesNotFound* |
| Positions | of fixations, if you export the position columns | of fixations, in pixels of the screen |
| AOIs | which fixations are on which AOI; outlines from [AOI files](#aoi-files) | outlines |
| Events | yes | no |
| Gaze samples | if you export the columns of each eye | of both eyes, with eye positions in mm and pupil diameter |
| [Time 0](/docs/methods/counting/#time-0-and-the-end-of-a-recording) | halfway between the last sample before the stimulus and its first sample. For a web page, its `URLStart`. For a snapshot, its `IntervalStart` | the stimulus's first frame on the screen |
| Checked against | not checked on its own | [the export](/docs/advanced/validation/) of one project of Pro Lab 26.18 |

## Recordings and stimuli

- If one recording shows a stimulus twice, you get two stimuli, such as *Cross* and *Cross (2)*.
- If one participant has two recordings with different stimuli, both recordings belong to that one participant.
- If one participant has two recordings of the same stimulus, the later recording becomes a participant of its own, such as *P01 (2)*. No message says so; the [import record](/docs/advanced/source-metadata/#current-data) lists it. Rename or join the participant in the [participant library](/docs/workspace/participant-library/).
- If the stimulus changes during a fixation, the fixation is cut in two. Each part keeps the position of the whole fixation.
- In an export, rows without a stimulus name belong to no stimulus. In a project, a stimulus lasts until the next one begins. The last one lasts until Pro Lab hid it.
- A web page lasts from its `URLStart` to its `URLEnd`. If either is missing, the page is left out for that recording and listed under [Not imported](/docs/advanced/source-metadata/#not-imported).
- A web page that begins before the previous one has ended is left out, and a note names it.

## Events

Rows of the `Event` column become events, such as key presses and clicks. Events outside any stimulus are left out, and a note gives their number.

Pro Lab marks an interval with two events, such as `Task 3 IntervalStart` and `Task 3 IntervalEnd`. From each such pair, GazePlotter makes one more event that lasts from the start to the end, here *Task 3*. To limit a plot to the task, pick *Task 3* at **Start** in the [time range](/docs/visualizations/#time-range). On the command line, write `--during "Task 3"`.

No event *Task 3* is made when the start or the end is missing. It is not made either when an event named *Task 3* already exists. The [import record](/docs/advanced/source-metadata/#current-data) names each case.

These events are not read:

- the start, end, pause and resume of the recording: `RecordingStart`, `RecordingEnd`, `RecordingPause`, `RecordingResume`
- `URLStart` and `URLEnd`
- triggers: `TTLIn`, `TTLOut`, `SyncPortInHigh`, `SyncPortInLow`, `SyncPortOutHigh`, `SyncPortOutLow`. If you need them, load them from an [event file](/docs/upload-data/events/#event-files).

## AOIs in an export

A column such as `AOI hit [Map - Legend]` gives the stimulus *Map* and the AOI *Legend*. Every AOI with a column comes in, even if nobody looked at it. Its fixation count is then 0, and its time to first fixation is [empty](/docs/methods/counting/#empty-and-0).

If a stimulus or AOI name itself contains ` - `, GazePlotter may not find where the stimulus ends. The whole text in the brackets then becomes the AOI's name, and a note lists these columns. Rename the AOIs in the [AOI library](/docs/workspace/aoi-library/).

## AOI files

An export says which fixations are on an AOI, but not where the AOI lies. To add the outlines, export `.aois` or `.json` files in the **AOI** tab of Pro Lab.

1. Name each file after its stimulus. If the AOIs belong to one participant's recording, add the participant's name.
2. Drop the files on the page, with the `.tsv` or later. **Choose files** may not offer `.aois` files.
3. If **Attach pictures and videos** opens, check where each file goes.
4. Look at the outlines over the picture or video in the [AOI library](/docs/workspace/aoi-library/#video-stimuli).

GazePlotter reads the times in these files as times of the recording. This was not checked against an export from Pro Lab. On a video, check that the outlines appear at the right moment before you report [visible time](/docs/metrics/durations/#visible-time).

## Spatial coordinates

Each fixation in an export has one position. It comes from the first row of the fixation that has both X and Y, in these columns:

| Stimulus | Columns |
| --- | --- |
| Picture, video or glasses scene | `Fixation point X`, `Fixation point Y` |
| Snapshot or web page | `Mapped fixation X [name]`, `Mapped fixation Y [name]`. If there are none with its name, `Mapped fixation X`, `Mapped fixation Y` |
| Web page without mapped columns | `Fixation point X`, `Fixation point Y` |

## Snapshots and frames

A snapshot is a picture onto which Pro Lab mapped the gaze of a glasses recording. In GazePlotter it becomes a stimulus of its own, beside the scene video. Some messages call it a frame.

For a snapshot named *Shelf A*:

- It lasts from the event `Shelf A IntervalStart` to `Shelf A IntervalEnd`. The events between them belong to it.
- Its fixations are those that Pro Lab mapped. A fixation that was not mapped has no position on the snapshot.
- AOI columns such as `AOI hit [Shelf A - Logo]` belong to it.
- If one of the two events is missing in a recording, the snapshot is left out for that recording and listed under [Not imported](/docs/advanced/source-metadata/#not-imported). A time range during that snapshot leaves the recording out too.
- If a recording has the two events but no mapped fixation, it has no snapshot. If the export has mapped columns but no such events, there is no snapshot at all. A note says so in both cases.
- A snapshot has no gaze samples. Classifying the eye movements in GazePlotter changes only the scene video.

## Gaze samples

Gaze samples are the raw points that the tracker measured, many per fixation. Export them only if you want GazePlotter to [classify the eye movements](/docs/workspace/classification/) again, with I-VT or I2MC. Until you choose a method, GazePlotter uses the fixations of the export. If the export has no fixations, GazePlotter uses I-VT with the *Fixation* preset.

Tick these columns for the left and the right eye. One eye alone also works.

| Column in Data Export | Needed for |
| --- | --- |
| `Gaze point left X`, `Gaze point left Y` | the samples, in pixels |
| `Validity left` | leaving out invalid samples. Without it, every sample with a number counts as valid |
| `Eye position left X [DACS mm]`, also Y and Z | visual angle, which both methods need |
| `Gaze point left X [DACS mm]`, also Y | visual angle: gives the size of the screen in mm |
| `Recording resolution width [px]`, `Recording resolution height [px]` | visual angle. These two are the same for both eyes |
| `Pupil diameter left` | kept with the samples. No metric uses it |

- `Gaze point X` and `Gaze point Y`, without an eye in the name, are not read.
- If columns for the visual angle are missing, the samples still come in, and a note names what is missing. Before you classify, type the [screen's size and the viewing distance](/docs/workspace/stimuli-library/#screens-real-pictures-and-distance).
- GazePlotter finds the screen's size in mm from the gaze points in mm and in pixels. If no single scale fits every valid point within 1 px, a note says so. Type the screen's size in the same place. The eye positions still come from the file.

Gaze samples make the saved file larger: see [what it includes](/docs/export/workspace/#what-it-includes).

## Not read

- Participant properties. Add groups and values from a [table](/docs/workspace/participant-library/#add-a-table).
- In an export: every column not named on this page.
- In a project: recording names, keyboard and mouse input, webcam video, audio and calibrations.
- In a project, left out with a note: screen recordings, recordings that Pro Lab marks as broken or faulted, and stimulus files that are missing or are neither a picture nor a video.

## Messages

| Message | What to do |
| --- | --- |
| *Unknown file type*, or *No recording format reads ...*, for a folder | Pick the folder that holds `tobii.project`. If you did, the project comes from an older Pro Lab: export a TSV. |
| *Unknown file type*, or *No recording format reads ...*, for a file | Export again as a single standard file, with the column `Recording timestamp`. |
| *The export has no Sensor column ...* | Export again with `Sensor`. Without it, the times of eye movements can be shorter than in Pro Lab. Counts are not affected in the recording that was checked. |
| *No stimuli found* | Export again with `Presented Stimulus name`. If you chose web pages, load the file again with the media column. |
| *... recordings not imported* | Click **Show why**. See [Not imported](/docs/advanced/source-metadata/#not-imported). |
| *Pro Lab has changes to this project not yet saved into its database.* | Close Pro Lab, copy the folder again and load it. |
| *Pro Lab ... last saved this project ...; GazePlotter reads projects of Pro Lab 26.18 (database version 6).*, *this is a Pro Lab ... project; only screen-based projects are read*, *the project has text AOIs ...*, *the database has migrations this importer was not checked against* | Export a TSV. |
| *one Pro Lab project is read at a time* | Load the folders one by one. |

## Workspaces from older versions

- A workspace saved by GazePlotter 1.x may have stimuli made from pairs of start and end events. If you import the export again, the pairs become events, and the AOIs, pictures and plots of those stimuli are not carried over.
- A workspace saved before 1.10.2 keeps its old fixation positions until you import the export again.

GazePlotter reads the project folder from a format learned by studying projects we legitimately hold. No vendor program code was decompiled, copied or included. The format is not published and may change.

Sample files of this and other formats are on [OSF](https://osf.io/j58v3).
