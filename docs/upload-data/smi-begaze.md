# Open SMI BeGaze experiments and exports

Open SMI BeGaze data in the browser from a BeGaze experiment folder or from a BeGaze metrics export. To read the folder you need neither BeGaze nor an export.

On this page: [experiment folder](#load-the-experiment-folder), [export](#load-a-begaze-export), [AOI files](#aoi-files), [what comes in](#what-comes-in), [both eyes](#both-eyes), [not read](#not-read), [messages](#messages).

- Use the experiment folder when you have it. It also brings the stimuli, screen recordings and AOIs.
- Use the [export](#load-a-begaze-export) when you have no folder, or when GazePlotter refuses the folder. Pictures, videos and AOI outlines then come as separate files.
- GazePlotter refuses a whole folder if any part of it is unknown, and the [message](#messages) names that part.
- A folder does not say which BeGaze version made it. GazePlotter was tested on one folder, an experiment with settings of version 5.
- An export is read by the names of its columns. Its BeGaze version is not checked.
- GazePlotter does not read `.idf` files, nor text files converted from them. Detect the fixations in another program and load them as [Custom CSV](/docs/upload-data/custom-csv/).

## Load the experiment folder

BeGaze keeps each experiment in a folder named after it, under `%APPDATA%\SMI\BeGaze 2\BeGaze 2 Database\`. The folder holds `experiment.sql` and many files without an extension.

1. On the computer with BeGaze, open File Explorer, paste `%APPDATA%\SMI\BeGaze 2\BeGaze 2 Database\` into the address bar and press `Enter`.
2. Copy the whole folder of your experiment to a place you will find again, such as Documents.
3. In GazePlotter, click **Import**, then **Choose folder**, or drop the folder on the window. Pick the folder that holds `experiment.sql`, not the one above it.
4. If GazePlotter asks for an eye, choose it. See [Both eyes](#both-eyes).
5. Check under **Data** in the panel: **Participants** lists the names from BeGaze, and **Stimuli** shows the pictures and videos.
6. Go on: [draw more AOIs](/docs/workspace/aoi-library/#draw-aois), [add groups](/docs/workspace/participant-library/#add-a-table) or [add a plot](/docs/workspace/#add-a-plot).

On the [command line](/docs/advanced/headless/), give the folder's path in place of a file.

### Stimuli and videos in the folder

- Picture and text stimuli keep their BeGaze names and come with their pictures.
- Screen recordings become *Screen recording 1*, *Screen recording 2* and so on, in the order in which the first participant saw them. Rename them in the [stimuli library](/docs/workspace/stimuli-library/). Each screen recording is one stimulus, with each participant's own video. Xvid videos need no conversion.
- Custom trials, which you cut yourself in BeGaze, become one stimulus per name. A trial is one showing of a stimulus to one participant. Each participant's video is the recording the trial was cut from, starting at the cut.
- A custom trial that joins different recordings, or skips a part of one, comes without video and without AOIs.
- A stimulus that a participant saw again, in a later trial, becomes a stimulus of its own: *web.png (2)*, with the same picture and AOIs. Each showing counts from its own time 0. A note names the participants.

Each video starts at the time that BeGaze stored for its first frame. In the test study, this was about 42 ms after the start of the trial. If gaze and video do not line up, change **Starts at** in the stimuli library.

The videos are saved inside the [`.gazeplotter` file](/docs/export/workspace/). For 25 participants with 11 recordings each, the file took 9.7 GB.

### AOIs in the folder

Rectangles and polygons come in as outlines, the shapes that GazePlotter tests the fixations against. AOIs switched off in BeGaze are left out.

On a picture, an AOI is shown the whole time. On a screen recording, its keyframes decide. A keyframe is a moment for which the shape and place of the AOI are stored.

- Between two keyframes, the outline moves evenly.
- Before its first keyframe, an AOI is hidden.
- Exception: if no AOI on the recording has an earlier keyframe, the AOI is shown from the start of the video, with the shape and place of its first keyframe.
- A keyframe can be set to not visible in BeGaze. The AOI is then hidden until its next keyframe, or to the end.
- After its last keyframe, an AOI keeps the shape and place of that keyframe.
- An AOI without a keyframe is hidden throughout.

GazePlotter counts fixations on these outlines by [its own rule](/docs/methods/counting/#which-aoi-a-fixation-counts-on), not by BeGaze's. Some fixations on moving AOIs therefore differ from a BeGaze report: see [Validation](/docs/advanced/validation/).

## Load a BeGaze export

1. In BeGaze, select **Export**, **Metrics Export**, **Event Statistics**, **Single**.
2. Tick the columns in the table below, and choose tabs as the separator. For decimals, a point or a comma works. Choose no separator for thousands: `1,234` is read as 1.234.
3. Click **Export**.
4. In GazePlotter, click **Import**, then **Choose files**, and pick the file. Do not open and save it in a spreadsheet first: that can turn `3.9` into a date.
5. Check under **Data** in the panel that **Participants** and **Stimuli** list the names from BeGaze.
6. Go on: [attach the pictures and videos](/docs/workspace/stimuli-library/#pictures-and-videos), [draw AOIs](/docs/workspace/aoi-library/#draw-aois), [add groups](/docs/workspace/participant-library/#add-a-table) or [add a plot](/docs/workspace/#add-a-plot).

| Column | Needed |
| --- | --- |
| `Stimulus`, `Participant`, `Category` | always |
| `Event Start Trial Time [ms]`, `Event End Trial Time [ms]` | always |
| `AOI Name` | always, also in a study without AOIs |
| `Eye L/R` | when both eyes were recorded |
| `Trial` | when a participant saw a stimulus more than once |
| `Fixation Position X [px]`, `Fixation Position Y [px]` | for plots that need positions, and to count fixations on outlines |

- Rows with the `Category` `Fixation` become fixations.
- A row of any other category with a start and an end becomes an eye-movement type of that name, such as Saccade or Blink.
- In `AOI Name`, `-` and `White Space` mean no AOI.
- A stimulus that a participant saw again, in another `Trial`, becomes a stimulus of its own: *web.png (2)*. Without the `Trial` column, both showings lie over each other from time 0, and the numbers for that stimulus are wrong.
- Other columns are not read.

### Overlapping AOIs

If a fixation can be on several AOIs at once, export a second file from **AOI Statistics**, **Single**, with the same columns. Import both files in one selection. Rows with the same category, start and end then become one eye movement, such as one fixation, on every AOI that these rows name.

### AOI files

The `.xml` files of BeGaze's AOI Editor add outlines to an export.

1. In BeGaze's **AOI Editor**, click **Save**. Each stimulus, or each participant's recording, gives one file.
2. Name each file after its stimulus. If the AOIs belong to one participant's recording, add the participant: `Checkout P05.xml`.
3. Import the `.xml` files with the export or later. If **Attach pictures and videos** opens, check where each file goes.
4. Look at the outlines over the video in the [AOI library](/docs/workspace/aoi-library/). GazePlotter does not check that they fit.

How the files are read:

- Rectangles, ellipses and polygons are read. AOIs switched off in BeGaze are left out.
- An AOI that is only in the `.xml` file counts by its outline. If the export has no fixation positions, no fixation counts on such an AOI.
- An AOI that the export also names keeps counting by `AOI Name`. Its outline only says when the AOI was shown, for [Visible time](/docs/metrics/durations/#visible-time) and for the **Shown** rows of the [Scarf Plot](/docs/visualizations/scarf-plot/). To count by the outline, change **Counted by** in the AOI library.
- Keyframes decide when an AOI is shown, [as on a screen recording in the folder](#aois-in-the-folder). This holds on a picture too: an AOI without a keyframe is hidden on it.
- AOI Editor saves the point in the video that it showed last. GazePlotter takes this point as the start of the video and shows no AOI before it. The point is ignored when it lies after the first keyframe, or when **Starts at** is already set.
- The command line does not read `.xml` files.

## What comes in

| Data | Experiment folder | Export |
| --- | --- | --- |
| Pictures and videos | yes, with the stimuli | no; attach them in the [stimuli library](/docs/workspace/stimuli-library/#pictures-and-videos) |
| Fixations | yes, as BeGaze detected them | yes, as BeGaze detected them |
| Saccades | yes | yes |
| Blinks | yes | yes |
| Positions | of fixations (the mean of their gaze samples), in stimulus pixels from the top left | of fixations, in stimulus pixels from the top left, if the export has the position columns |
| AOIs | outlines | names per fixation; outlines from AOI files |
| Events | `Left Click`, `Right Click` | each row with a start and `-` as its end, such as `Left Click` |
| Gaze samples | no | no |
| Time 0 | start of the trial, or of the custom trial | start of the trial |
| Checked against | BeGaze's export of [one experiment](/docs/advanced/validation/), settings of version 5 | the export itself: not checked on its own; AOI files: BeGaze's *Visible Time* in one sample study |

Without gaze samples, GazePlotter cannot [classify](/docs/workspace/classification/) the eye movements again.

## Both eyes

GazePlotter reads one eye, so that no fixation is counted twice. When the data hold both eyes, it asks **SMI BeGaze eye**: **Left eye** or **Right eye**. Clicks and other events that belong to no eye are read with either answer.

There is no usual answer. If your lab has a rule, follow it, and take the same eye for every participant. To compare, import once with each eye. On the command line, answer with `--prompt begaze-eye=left` or `--prompt begaze-eye=right`.

After the import, a note gives the eye used and the number of fixations of each eye. For an export, it also gives how many fixations are identical in both eyes (same start and end). Report the eye and these numbers. The note stays in **Import**, under **Current data**.

GazePlotter does not ask in these cases:

| Data | What is read |
| --- | --- |
| An export with both eyes but no column `Eye L/R` | All rows. A fixation that differs between the eyes counts twice |
| An export whose first rows hold one eye only | All rows, of both eyes. A note says so |
| A folder whose first trial holds one eye only | That eye, in every trial. A note says so |

## Not read

- Participant properties, such as age or eyesight. Add groups and values from a [table](/docs/workspace/participant-library/#add-a-table).
- The size of the screen in mm and the distance of the eyes. To get degrees of visual angle, the size of a thing as the eye sees it, type them in the [stimuli library](/docs/workspace/stimuli-library/).
- In the folder: keyboard input, webcam video, audio, and clicks of mouse buttons other than left and right.

## Messages

| Message | What to do |
| --- | --- |
| *Unknown file type* | Folder: pick the one that holds `experiment.sql`. File: export **Event Statistics** with the columns above. `.idf` files are not read. |
| *one BeGaze experiment folder is read at a time* | Load the folders one by one. |
| *AOI ... has shape type ..., which no real file has shown* | The AOI is neither a rectangle nor a polygon. Redraw it as a polygon in BeGaze, or use the export. |
| *AOI ... has ... tracked key frames, which are not read*, or *stimulus ... is of type ..., which no real folder has shown* | Use the export. |
| *custom trial ... has no segments* | Delete the empty custom trial in BeGaze, or use the export. |
| *Column ... not found in header* | Export again with that column, separated by tabs. |
| *... not read (...): a start or end time is not a number* | The other rows are loaded. Export again and import the file unopened. |

GazePlotter reads the experiment folder from a format learned by studying folders we legitimately hold. No vendor program code was decompiled, copied or included. The format is not published and may change.

Sample files of this and other formats are on [OSF](https://osf.io/j58v3).
