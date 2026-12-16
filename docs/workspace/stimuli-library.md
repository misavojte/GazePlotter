# Stimuli Library

The Stimuli Library renames, reorders and joins stimuli, attaches their pictures and videos, and keeps [stimulus selections](#stimulus-selections). It works like [every library](/docs/workspace/#how-every-library-works). Renaming changes only the displayed name; the name in your file is kept.

## Opening the library

1. Select a plot to open its [Pane](/docs/visualizations/#visualization-configuration-pane).
2. In the **Stimulus** section, click **Edit stimuli & selections**. It opens in a large dialog; the plots behind it follow every edit.

Or click **Prepare** in the header and pick **Stimuli**. **Close** (`×`) or `Esc` closes it; see [Closing a library](/docs/workspace/#closing-a-library).

## The list and a stimulus's page

Each row shows the stimulus's name and, under it, its file and how many participants were recorded on it ("Picture, 1920 by 1080, 27 of 30 people"; "Video, 0:45.000"; "No picture or video").

Beside the list, **What people saw** shows every stimulus as a tile, grouped by what its gaze was measured on, each group under its [checks](#checks): its picture on its screen where the experiment showed it, with its fixations over it: dark on the picture, orange off it (a video shows its first frame, with a video mark). The picture's size is written in the top left corner. A stimulus without one says **No picture or video**. A stimulus with each participant's own video shows as a small stack: the first participant's video in front, with their fixations, and a badge with how many people it holds (or how many videos are missing, such as *6 videos missing*); with no video yet, the stack says **No videos yet**. Pointing at a row lights its tile, and the other way round. Click a row or a tile: the stimulus's page opens on the left and its picture on its screen on the right.

On a stimulus with events, the stage has the events under it, one row per event, each named in its row: every person's occurrences on one time axis from 0 to the longest recording, an instant a thin mark, an event that lasts a faint bar, many together reading darker. Behind them the recordings' length, a heavier grey while everyone still records and lighter as recordings end. Click a row to open that event in the [Event Library](/docs/workspace/event-library/). The rows only show; a plot's [Time range](/docs/visualizations/#time-range) is where an event bounds the gaze.

- **Name**: type to rename; a name another stimulus has offers **Join**.
- **File**, **AOIs** and **Recorded by**: the attached file's name, kind and size (or length), how many AOIs the stimulus has, and how many participants were recorded on it.
- **Shown on**: the screen its gaze was measured on, one line per screen when people had different ones; **Measured on**, *The picture itself*, when the export mapped the gaze onto the picture. **Screen…** or **Size…** beside it opens [its size and distance](#screens-real-pictures-and-distance).
- **Placement**: see [Where a picture was shown](#where-a-picture-was-shown).
- Links at the end: **Open AOIs** (the [AOI Library](/docs/workspace/aoi-library/) on this stimulus), then **Attach picture or video…**, or with a file attached **Replace picture…** (or **Replace video…**) and **Remove picture** (or **Remove video**) in red.

## Joining stimuli

**Actions**, **Join several…**, or a stimulus's page. Their recordings are read as one stimulus, and **Make it its own** on the page splits one off again; the recordings themselves never move, so nothing is lost either way. A join is refused when a participant has recordings on more than one of the stimuli. While it runs, the right shows the picked stimuli as tiles, each with how many people were recorded on it, joined by + and = into the stimulus they become: its name, its people, and the picture it keeps with everyone's fixations on it, orange where they fall off that picture. Under the tiles, the people who saw more than one of them, and when the pictures differ, which picture the joined stimulus keeps.

On import, two stimuli whose names differ only in case or in the spaces around them are joined when no participant was recorded on both; otherwise the later one gets a number, such as `Scene (2)`. Each such join or number is listed as a note in the import's details (**Import**, **Current data**).

A joined stimulus shows the picture or video, and the AOI outlines, of the stimulus that comes first in your files. Those of the others are kept and come back when one is made its own. A selection that holds any of the joined stimuli holds the joined one.

## Stimulus selections

Named stimulus subsets work like [participant selections](/docs/workspace/participant-library/#participant-selections). The [Metric Matrix](/docs/visualizations/metric-matrix/) uses them in its **Stimuli** section.

## Pictures and videos

Each stimulus can carry one picture or video, drawn behind gaze data as the [Scanpath](/docs/visualizations/scanpath/) background. The [Fixation Heatmap](/docs/visualizations/fixation-heatmap/) draws a picture under its map; a video only sets its frame.

- Files loaded with **Import** together with eye-tracking data attach on their own when each is named after a stimulus; when any needs a look, the library opens on **Attach pictures and videos** once the data is in.
- Several files dropped on the tiles beside the list, on the workspace, or picked with **Actions**, **Add files…** open **Attach pictures and videos**: a file goes to the stimulus with the same name, with or without its ending (`.png`, `.mp4`). The right shows which file goes to which stimulus, one row each, with in amber why a file goes nowhere (*No stimulus has this name*, *Not a picture, video or AOI file*), and the stimuli still without a picture or video. A file whose name places it nowhere can be given a screen on the left, or left out. **Attach 6** attaches them as one **Undo** step; **Cancel** attaches nothing.
- One file dropped on a stimulus's tile attaches to it at once, as **Attach picture or video…** on its page does.
- A file GazePlotter cannot read is refused with a short message. Videos are read in MP4, MOV, WebM, MKV and AVI files: H.264, HEVC, VP8, VP9 and AV1 where the browser decodes them, and in every browser MPEG-4 Part 2 (Xvid, DivX) and the TechSmith screen codecs (TSCC, TSC2) that Camtasia and Tobii Pro Lab screen recordings use. MP4 (H.264) and WebM open everywhere. WMV, FLV and MPG files are not read: convert them to MP4 first.
- On a joined stimulus, the attached file goes to every stimulus in the join.
- **Undo** names the change, such as **Undo attach pictures to 12 stimuli**.
- When attaching or removing a file changes whether [Outside the stimulus](/docs/workspace/aoi-library#no-aoi-outside-the-stimulus-and-no-gaze-position) can occur on a stimulus, the message after it says so. On attaching it reads *Fixations off the picture or video now count as Outside the stimulus, not No AOI.*, on removing *Outside the stimulus counts as No AOI again.*
- A picture or video whose file the workspace does not hold, such as one left out of a save because it could not be read, shows as *Shelf.png not found*: the study keeps where it sits, but not the file. **Attach picture again…** (or **Attach video again…**) brings it back in the same place.

The stimulus, not its file, holds where it was shown and when its time starts. When a file is first attached, its size sets the stimulus's place, and a video sets its start and its frame times. After that they belong to the stimulus: you line them up here, and replacing or removing the file changes only the backdrop. AOI outlines and the fixations they count stay as they were. A video under moving outlines can only be replaced by one of the same length.

### Where a picture was shown

Gaze is measured on the screen, in its pixels, so AOI hits need to know where on the screen the picture lay. **Placement** on the stimulus's page offers the answers, each with a small drawing:

- **Fitted**: scaled until it meets the screen's edges, proportions kept, centred. What most experiment software calls Fit or Scale to screen.
- **Own size, centred**: its own pixels, in the middle of the screen.
- **Own size, top left**: its own pixels, from the top left corner.
- **Stretched**: filling the whole screen, proportions changed.
- **At a position**: left, top, width and height typed in the screen's pixels, under the picture on the right, for a script that drew it elsewhere.
- **It moved, or not known**: a picture that scrolled, panned or zoomed, as a map often does, or one nobody can place any more. It has no one place, so hits of AOIs drawn on it are missing, not zero. Hits the file itself brings stay. To have them, attach each participant's screen recording (see [Each participant's own video](#each-participants-own-video)), or import gaze that the eye-tracking software already mapped onto the picture.

Until one is picked, the right side draws the first four side by side with the fixations over each. Pick what the experiment did, not what looks best: lining the picture up with the gaze would let the gaze decide its own AOI hits.

The **Placement** check above the tiles opens the same question for every stimulus still open, as one answer and one **Undo** step; exceptions are set on their own pages. **Actions**, **Show every picture as** does it for every stimulus (those of the open selection when one is open). Until a rule is picked a picture counts at its own size, top left, and the codebook of a metric export names the stimuli still open. Not asked about: a picture exactly as large as the screen, which every answer but a typed position puts in the same place; a placement the export states, as a Tobii Pro Lab project does; and gaze without positions. An answer is read on each person's own screen, so a study recorded on screens of two sizes places the picture right on both. Fitted, Own size centred and Stretched need the screen's size. While it is missing, the page asks for it under the answers; the heatmap and the scanpath then draw the gaze without the picture and their settings say why, and hits of AOIs drawn on it are missing, not guessed.

The picture is not dragged into place: lining it up with the fixations would let the gaze decide its own AOI hits. The right side only checks the answer:

- the screen, numbered in its pixels along the top and the left, drawn when its size is known, with the picture where the answer puts it and dashed guides from its edges to the axes;
- the fixations, of everyone or one participant: dark on the picture, orange off it;
- under it, plain counts: fixations **Off the screen** (an offset or drift, looking away, or a wrong screen size or coordinates) and **On the screen, off the picture** (they count as Outside the stimulus);
- **starts at**, for a video: the recording time of its first frame, in ms (negative when the video started first);
- **View**: as on the workspace canvas. `Ctrl` (or `Cmd`) + scroll or pinch zooms; dragging pans; double-click fits.

Gaze that the export already mapped onto the picture (such as Tobii Pro Lab's snapshot mapping) is in the picture's own pixels: there is nothing to place, and the page says so.

## Checks

Above the tiles, each group of stimuli measured on the same thing has its checks: what positions, AOI hits and degrees of visual angle rest on. A study shown on one screen has one group. Stimuli shown on another screen, people of another lab, and real pictures that gaze was mapped onto are groups of their own.

| Check | What it says |
| :--- | :--- |
| **Screen** | Its size in pixels. *Measured on* for real pictures |
| **Real size** | Its width and height in cm, or the pictures' widths |
| **Eye distance** | From the eyes to it: typed, or the median the tracker recorded, with its range |
| **Placement** | Where the pictures were shown on it |
| **Gaze starts** | Where gaze coordinates count from, only where the file does not say |

Each stands in one of four ways, and says where its value comes from (*from the tracker*, *from the file*, *typed* or *assumed*):

- a green tick: known;
- an orange circle: AOI hits or positions may be wrong until you answer. The stimuli concerned carry it too, in the list and on their tiles;
- a plus: nothing is wrong, and filling it in adds degrees of visual angle;
- a dash: it cannot be known, and nothing asks for it.

Click a check to answer it. `inspect` prints the [same checks](/docs/advanced/headless#screens-and-placement) with the line that answers each, so an assistant can fill them in from the paper or the lab's notes, and you look over the result here.

## Screens, real pictures and distance

**Screen**, **Real size** and **Eye distance** open one page: the fields on the left, and beside them the eye and the screen drawn to scale, with what one degree of view spans. [Classification](/docs/workspace/classification/), the heatmap's [automatic radius](/docs/visualizations/fixation-heatmap#choosing-a-radius) and thresholds in degrees use it.

- **Screen**: the resolution the experiment ran at.
- **Real size**: the lit area measured with a ruler, without the frame.
- **Eye distance**: from the eyes to the centre of the screen, as set up in the lab. The eye is then taken to sit straight in front of the centre for the whole recording, so head movement is not followed: a distance 5 cm off changes measured speeds by about 8 %. Where the tracker recorded the eyes' positions, those are used at every sample instead.
- What the eye tracker recorded is used as it is, and what you type fills in the rest. Values that look wrong (a distance outside 300 to 1500 mm, or a pixel density outside 1 to 10 px per mm) are pointed out beside the fields.
- A change that alters a recording's angles classifies its eye movements again with the current setting, and the [methods text](/docs/workspace/classification/) says which recordings used typed values.

**Some were on another screen…** moves some of the stimuli, or some of the people, to a screen of their own: pick them, then pick a screen the study already has, type a new one, or say **None: seen through glasses, or not known**. The last is for gaze over the video of worn glasses: the scene has no one size, so it has no visual angle, and a placement that rests on the screen's size (fitted, centred, stretched) is not known either. The page then lists the screens, and the tiles group by them. A screen typed for stimuli replaces the one the tracker recorded there. **Put back on the first screen** takes it back.

**Real pictures.** When the eye-tracking software mapped the gaze of worn glasses onto a picture, each picture is its own surface: type how wide it really was and how far people stood, one row per picture. Its height follows from the picture. Pictures of different sizes keep different degrees, which also need the picture itself to be attached.

**Gaze starts** asks where the gaze data count from, only for files that do not say, such as a generic CSV: the same gaze is drawn read each way. Until it is answered, values that look like pixels are read as pixels from the top left, marked *assumed*. Values within a few units of zero cannot be pixels. Between 0 and 1 they look like shares of the screen, from the top left or, as Pupil Labs surfaces, the bottom left; around -1 to 1 like PsychoPy's norm or height units, which look alike, so check which the experiment used. When files differ in this, each kind of values gets its own question. Tobii, SMI and OGAMA files state theirs. Every answer but pixels from the top left needs the screen's size, asked on the same page: until it is typed, plots draw the gaze the right way up but without the picture.

Joining stimuli moves nobody to another screen: each recording keeps what was typed for it, and shows in its own group. After studies are combined, each keeps the screens typed in it.

Every change applies at once, and **Undo** in the header takes it back. Attached files are saved with the workspace, inside its [`.gazeplotter` file](/docs/export/workspace/).

## Each participant's own video

In a study of using an app or a website, each participant sees their own screen, so a stimulus can hold one screen recording per participant instead of one shared file.

- **Attaching**: name each video after the stimulus and the participant, such as `Checkout P05.mp4`, and add them with **Import** or **Actions**, **Add files…** (on a stimulus that already has own videos, **Add files…** on its page). A file whose name holds a participant's name becomes that participant's own; a file named only after the stimulus is shared by everyone. **Attach pictures and videos** shows each file with where it goes before anything is added, says when the picture or video for everyone is removed (its outlines are copied to each participant, not checked), and says why a file goes nowhere (*No participant P33 in this study*); such a file can be given a screen, or left out. Names close to a participant's, such as `P5` for `P05`, are read as that participant only with one choice, **Read the close names as those participants**, off by default.
- **The page**: above the stage, **All participants** shows one lane per participant: their video's span on the recording, or *No video* and *File not found*. The arrows beside it, or `Alt` + `←` `→`, step through the participants one at a time; one participant's page shows their own video with their own fixations and the share of them on it. An own video sits in its own pixels, the screen's; only its **starts at** is set here.
- **A shared video, then own ones**: adding own videos to a stimulus that has a shared one removes the shared one. Its AOI outlines go to every new video, marked *Copied, not checked* (see [Copy to other participants](/docs/workspace/aoi-library#copy-to-other-participants)), in the same **Undo** step.
- **Removing** one participant's video takes the file only: the screen stays, with its outlines and its place, while it has outlines; without any it goes with the file.
- **Plots**: a [Scanpath](/docs/visualizations/scanpath/) shows its participant's own video. A plot over several participants who saw different videos, such as the [Fixation Heatmap](/docs/visualizations/fixation-heatmap/), draws an empty screen in gaze coordinates and says *Each participant saw their own video*.

A participant's video must be recorded at the screen's own size: the gaze coordinates are screen pixels, and a downscaled video puts every fixation and outline in the wrong place. A low share of fixations on the video is the sign; export the recording again at the screen's size.
