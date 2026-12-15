# Stimuli Library

The Stimuli Library renames, reorders and joins stimuli, attaches their pictures and videos, and keeps [stimulus selections](#stimulus-selections). It works like [every library](/docs/workspace/#how-every-library-works). Renaming changes only the displayed name; the name in your file is kept.

## Opening the library

1. Select a plot to open its [Pane](/docs/visualizations/#visualization-configuration-pane).
2. In the **Stimulus** section, click **Edit stimuli & selections**. It opens in a large dialog; the plots behind it follow every edit.

Or click **Prepare** in the header and pick **Stimuli**. **Close** (`×`) or `Esc` closes it; see [Closing a library](/docs/workspace/#closing-a-library).

## The list and a stimulus's page

Each row shows the stimulus's name and, under it, its file and how many participants were recorded on it ("Picture, 1920 by 1080, 27 of 30 people"; "Video, 0:45.000"; "No picture or video").

Beside the list, every stimulus shows as a tile, in list order: its picture with its fixations over it (a video shows its middle frame under a play badge), its name, and how many fixations it has and what share of them lands on the picture where it sits ("1 204 fixations, 96% on the picture"). A stimulus without one says **No picture or video**. A stimulus with each participant's own video shows as a small stack: the first participant's video in front, with their fixations, and a badge with how many people it holds (or how many videos are missing, such as *6 videos missing*); with no video yet, the stack says **No videos yet**. Pointing at a row lights its tile, and the other way round. Click a row or a tile: the stimulus's page opens on the left and its picture, ready to line up, on the right.

On a stimulus with events, the stage has the events under it, one row per event, each named in its row: every person's occurrences on one time axis from 0 to the longest recording, an instant a thin mark, an event that lasts a faint bar, many together reading darker. Behind them the recordings' length, a heavier grey while everyone still records and lighter as recordings end. Click a row to open that event in the [Event Library](/docs/workspace/event-library/). The rows only show; a plot's [Time range](/docs/visualizations/#time-range) is where an event bounds the gaze.

- **Name**: type to rename; a name another stimulus has offers **Join**.
- **File**, **AOIs** and **Recorded by**: the attached file's name, kind and size (or length), how many AOIs the stimulus has, and how many participants were recorded on it.
- Links at the end: **Open AOIs** (the [AOI Library](/docs/workspace/aoi-library/) on this stimulus), then **Attach picture or video…**, or with a file attached **Replace picture…** (or **Replace video…**), **Reset to its own size** and **Remove picture** (or **Remove video**) in red.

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

By default gaze coordinates are taken as the file's pixels. When the stimulus sat offset on screen or was recorded at another scale, line the picture or video up with its fixations on the right:

- **Move**: drag the picture or video, or use the arrow keys (`Shift` for 10x steps).
- **Resize**: drag a corner. The proportions stay fixed; hold `Shift` to change them.
- **Fixations**: line up against all participants, or one participant's fixations.
- The bar under it:
  - the share of fixations on the picture (or the video) where it sits;
  - **x**, **y**, **w**, **h**: its left, top, width and height in gaze units, typed;
  - **starts at**, for a video: the recording time of its first frame, in ms (negative when the video started first).
- **Axes**: the gaze coordinates along the top and the left, from 0 to the largest fixation value on each axis, as the screen's coordinates run (y grows downward).
- **View**: as on the workspace canvas. `Ctrl` (or `Cmd`) + scroll or pinch zooms; dragging empty space, `Ctrl` (or `Cmd`) + drag, the middle mouse button or two fingers pan; double-click fits.

Every change applies at once, and **Undo** in the header takes it back. Attached files are saved with the workspace, inside its [`.gazeplotter` file](/docs/export/workspace/).

## Each participant's own video

In a study of using an app or a website, each participant sees their own screen, so a stimulus can hold one screen recording per participant instead of one shared file.

- **Attaching**: name each video after the stimulus and the participant, such as `Checkout P05.mp4`, and add them with **Import** or **Actions**, **Add files…** (on a stimulus that already has own videos, **Add files…** on its page). A file whose name holds a participant's name becomes that participant's own; a file named only after the stimulus is shared by everyone. **Attach pictures and videos** shows each file with where it goes before anything is added, says when the picture or video for everyone is removed (its outlines are copied to each participant, not checked), and says why a file goes nowhere (*No participant P33 in this study*); such a file can be given a screen, or left out. Names close to a participant's, such as `P5` for `P05`, are read as that participant only with one choice, **Read the close names as those participants**, off by default.
- **The page**: above the stage, **All participants** shows one lane per participant: their video's span on the recording, or *No video* and *File not found*. The arrows beside it, or `Alt` + `←` `→`, step through the participants one at a time; one participant's page shows their own video with their own fixations and the share of them on it. An own video sits in its own pixels, the screen's; only its **starts at** is set here.
- **A shared video, then own ones**: adding own videos to a stimulus that has a shared one removes the shared one. Its AOI outlines go to every new video, marked *Copied, not checked* (see [Copy to other participants](/docs/workspace/aoi-library#copy-to-other-participants)), in the same **Undo** step.
- **Removing** one participant's video takes the file only: the screen stays, with its outlines and its place, while it has outlines; without any it goes with the file.
- **Plots**: a [Scanpath](/docs/visualizations/scanpath/) shows its participant's own video. A plot over several participants who saw different videos, such as the [Fixation Heatmap](/docs/visualizations/fixation-heatmap/), draws an empty screen in gaze coordinates and says *Each participant saw their own video*.

A participant's video must be recorded at the screen's own size: the gaze coordinates are screen pixels, and a downscaled video puts every fixation and outline in the wrong place. A low share of fixations on the video is the sign; export the recording again at the screen's size.
