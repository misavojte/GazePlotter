# AOIs: draw areas of interest on pictures and videos

The AOI library holds the Areas of Interest (AOIs) of your study: the parts of a picture or video for which you want fixations counted. Open it with **Areas of Interest** in the panel, or with **Edit AOIs & selections** in a plot's settings.

| You have | Do this |
| --- | --- |
| AOIs marked in the eye tracker's file | Nothing. They are in the list after import |
| A picture and gaze positions | [Draw the AOIs](#draw-aois) |
| A video and gaze positions | [Draw the AOIs and move them with keyframes](#video-stimuli) |
| AOI files from SMI BeGaze or Tobii Pro Lab | [Import them](#import-aoi-files) |
| A name, color or order to change | [Change it](#name-color-and-order) |
| Several AOIs that should count as one | [Join them](#join-aois) |
| A plot that should show only some AOIs | [Make an AOI selection](#aoi-selections) |
| A plot that is not drawn because two AOIs share fixations | [Leave one out, or join them](#aois-that-overlap) |

Drawing, joining and deleting AOIs changes your numbers. A new name, color or order does not.

Also on this page: [change an outline](#change-an-outline), [copy an outline](#copy-an-outline-to-other-stimuli), [marks or outlines](#count-by-marks-or-by-outlines), [split, move, delete](#split-move-and-delete), [No AOI](#no-aoi-outside-the-stimulus-and-no-gaze-position), [what the library shows](#what-the-library-shows), [what it cannot do](#what-the-library-cannot-do).

## Draw AOIs

An outline is the shape you draw around a thing on the picture. Every fixation inside the outline counts for its AOI.

To draw, the stimulus needs an [attached picture or video](/docs/workspace/stimuli-library/#pictures-and-videos) and fixations with X and Y positions from your data file. If one of them is missing, there is no **New AOI…** button, and a note says what is missing, such as "No picture or video for Shelf A."

For a picture, the stimuli library may ask [where on the screen it was shown](/docs/workspace/stimuli-library/#where-a-picture-was-shown). Answer that first, because the answer decides which fixations lie inside an outline.

### New AOI

1. Pick one stimulus in the dropdown. You cannot draw while it says **All stimuli**.
2. Click **New AOI…** and type a name that no other AOI has.
3. Pick a shape and draw it:
   - **Box** or **Oval**: drag across the picture, or press `Enter` to put one in the middle.
   - **Polygon**: click each corner, then click the first one again to close it. `Backspace` removes the last corner.
4. Under **Check**, see how many fixations the AOI counts. Correct the outline if you need to.
5. Click **Done**.

### More outlines for one AOI

The same name on several stimuli is one AOI, with one color. It can also have several outlines on one stimulus, such as two logos on one page. A fixation inside any of them counts for the AOI.

To add an outline, click the AOI in the list, then **Add outline…**. On a stimulus where the AOI has no outline yet, click **Draw it here…**.

## Name, color and order

- Name: click the AOI, type the new name and press `Enter`. The name changes on every stimulus. If another AOI already has the name, GazePlotter offers **Join**.
- Color: click the AOI and pick a color under **Colour**. Every plot uses it.
- Order: drag the AOI up or down in the list. Plots list the AOIs in the same order.
- Many names at once: see [rename several](/docs/workspace/participant-library/#rename-several-participants).

GazePlotter ignores capital letters, and spaces at the start or end of a name. So `logo` and `Logo` are one AOI. If your file has both names on the same stimulus, they stay two AOIs, and the later one is called `logo (2)`. **Import**, under **Current data**, lists these cases.

## Change an outline

Click the outline on the picture to open its page. Every change applies at once, and Undo takes it back.

| To | Do this |
| --- | --- |
| Move it | Drag it. On a picture you can also use the arrow keys: 1 pixel a press, 10 pixels with `Shift` |
| Resize it | Drag a square on its frame. Hold `Shift` to keep the proportions |
| Turn it | Drag the round handle. Within about 2 degrees of a multiple of 15 degrees, it snaps to it. Hold `Shift` to turn freely |
| Change the kind | Under **Shape**, pick **Box**, **Oval** or **Polygon** |
| Move or add a corner | Set **Drag moves** to **Corners**. Drag a corner, or click the dot in the middle of an edge to add one |
| Delete a corner | Click the corner, then **Delete corner**. At least three must stay |
| Set exact numbers | Type the center, the size (both in pixels) or the angle (in degrees) and press `Enter` |
| Draw it again | Click **Redraw…**. On a video, only an outline that does not move can be redrawn, at a time when it is shown |
| Remove it | Click **Delete Outline 1**. The button names the outline |

Where outlines lie over each other, click the same spot again to pick the one below.

**Inside the outline** is the number of fixations inside this one outline. On a participant's own video, it counts only that participant.

## Copy an outline to other stimuli

1. On the outline's page, click **Copy to other stimuli…**.
2. Tick the stimuli. You can copy only to pictures of the same size in pixels, or to videos of the same size and length.
3. Check the table and click the button, such as "Copy to 3 stimuli".

The copy is added to the outlines already on each stimulus. It replaces none of them.

## Video stimuli

On a video, an outline can move, and you can hide it for a time. You set both with keyframes. A keyframe stores the outline's place and shape at one moment. Between two keyframes, the outline's place, size and angle change evenly from one to the other.

> An outline is at 100 px in a keyframe at 2 s, and at 300 px in a keyframe at 4 s. At 3 s it is at 200 px.

If the outline should jump instead, tick **Hold until next keyframe** on the first keyframe. In the example, the outline then stays at 100 px until 4 s.

### Follow something that moves

1. Go to a frame where you see the thing, and [draw the AOI](#new-aoi) there.
2. Click **Add keyframe**. If you skip this step, dragging the outline moves it for the whole video.
3. Go to a later frame and drag the outline to where the thing is now. This adds a keyframe by itself.
4. Play the video. Where the outline drifts off the thing, stop and drag it again.

### Show an AOI only for a time

A new outline counts during the whole video. If the thing is not in the picture from the start:

1. Go to the first frame, select the outline and click **Hide from here**.
2. Go to the frame where the thing appears and click **Show from here**.
3. Go to the frame where it disappears and click **Hide from here** again.

A hidden outline counts no fixations. To edit it, go to a time when it is shown.

The time for which the outline is shown is the AOI's [visible time](/docs/metrics/durations/#visible-time). [Time to first fixation](/docs/metrics/counts-latency/#time-to-first-fixation) can count from the moment the AOI appears: choose **From when the AOI is visible**.

A moving outline can cover only a part of a fixation. The fixation still counts, but only [the covered part](/docs/methods/counting/#which-aoi-a-fixation-counts-on) is dwell time.

### Change keyframes

On the picture, a line shows the path of a moving outline, with a dot for each keyframe. Click a dot to go to that keyframe.

- To change a keyframe, go to it and drag the outline. Filled handles show that you are on a keyframe.
- If you drag the outline between two keyframes, where the handles are hollow, you add a new keyframe there.
- To delete a keyframe, go to it and click **Delete keyframe**.
- A change of **Shape** applies to all keyframes.
- Adding or deleting a corner changes every keyframe that the outline moves through evenly. It stops at a keyframe with **Hold until next keyframe**. If the outline needs a different number of corners from some moment on, tick **Hold until next keyframe** on the keyframe before that moment.

### The timeline

Each outline of the open AOI has a row. The bar shows when the outline counts, and hatching shows when it is hidden. A diamond is a keyframe, and a square is a keyframe that holds.

- To move a keyframe in time, drag its diamond.
- To change when the outline is shown, drag an end of the bar.
- To go to a time, click the ruler or type the time, such as `0:05.000`. The ruler stops at keyframes. Hold `Shift` to pass them.
- To zoom, use the plus and minus buttons or `Ctrl` + scroll. The strip below is the whole video: drag its grey window to see another part.

If the recording has click events, such as *Left Click* from BeGaze, **Clicks** shows the clicks of the participant whose video is open. In a study of an app, the screen often changes at a click, so the outline may need a keyframe there.

| Key | Does |
| --- | --- |
| `Space` | Play or pause |
| `Left`, `Right` | Go to the previous or next frame. With `Shift`, to the previous or next keyframe |
| Arrow keys, with a corner selected | Move the corner |
| `Home`, `End` | Go to the first or last frame |
| `K` | Add a keyframe |
| `H` | Hide or show from here |
| `C` | Go to the first frame after the next click |
| `Delete` | Delete the selected corner. If none is selected, delete the keyframe at this frame |
| `Esc` | During a drag, put the outline back. Otherwise go [one step back](/docs/workspace/#closing-a-library) |

### Copy to other participants

If [each participant has their own video](/docs/workspace/stimuli-library/#each-participants-own-video), pick one participant above the video and draw the AOI on that video. Then copy the outline to the others and correct it there:

1. On the outline's page, click **Copy to other participants…**, tick the participants and confirm. If their videos start at different times in the recording, the copies are shifted to match each video.
2. Open the next participant and play the video. Correct the outline where it does not fit.
3. Click **Looks right**, or **All look right** if there are several AOIs. The next participant with unchecked copies opens.

A copy counts fixations before you check it. Until you do, it is marked *Copied, not checked*, and plots that use it say so: "Not checked on 3 participants".

To see who has an outline and who has *Not drawn*, open an AOI and click **All participants**. `Alt+Left` and `Alt+Right` go to the previous and next participant.

## Import AOI files

If you drew the AOIs in SMI BeGaze or Tobii Pro Lab, you can import them with their keyframes. GazePlotter reads the `.xml` files of the BeGaze AOI Editor, and the `.aois` and `.json` files of Pro Lab. How to export them: [BeGaze](/docs/upload-data/smi-begaze/#aoi-files), [Tobii Pro Lab](/docs/upload-data/tobii-pro-lab/#aoi-files).

1. Name each file after its stimulus. If the AOIs are on one participant's own video, add the participant's name, such as `Checkout P05.xml`.
2. Drop the files on the page, together with the recordings or later.
3. If **Attach pictures and videos** opens, check where each file goes and confirm.
4. Look at the outlines over the picture or video. GazePlotter does not check that they fit.

- If your recordings also mark the AOI, the AOI still counts by those marks. To count by the imported outlines, [change the rule](#count-by-marks-or-by-outlines).
- If the stimulus already has outlines of these AOIs, you choose: **Keep the outlines there** (the default) or **Replace them with the files' outlines**.
- Colors are not imported.

## Count by marks or by outlines

An AOI counts fixations in one of two ways. The AOI's page shows which one under **Counted by**.

| Counted by | A fixation counts when | The AOI is on |
| --- | --- | --- |
| *Tobii marks* or *File marks* | the eye tracker's software marked the AOI in your file at any moment during the fixation | every stimulus where the file names it |
| *Outlines* | its position is inside an outline you drew or imported | only the stimuli where it has an outline |

Keep the marks if the AOIs were right in the other software. Use outlines if you want another shape.

If an AOI has both marks and outlines, click **Change** to switch. After a switch to outlines, the AOI is only on the stimuli where it has an outline. On the other stimuli it has [no value, not 0](/docs/methods/counting/#empty-and-0). GazePlotter names those stimuli before you switch, such as "With no outline on Shelf B, Logo is not there."

While an AOI counts by marks, its outlines are dashed and count no fixations. They are used only for the AOI's [visible time](/docs/metrics/durations/#visible-time).

## AOIs that overlap

A fixation inside two AOIs counts in both, for dwell time, fixation counts and visits. The dwell times of the AOIs can then add up to more than the time on the stimulus, and their fixation counts to more than its fixations.

Transitions, scanpath similarity and other metrics about the order of fixations need one AOI per fixation. They are [not computed](/docs/metrics/#metrics-that-are-not-computed) on a stimulus where two AOIs shown in the plot share a fixation.

To find the overlap, open the AOI. **Shares** names up to three AOIs it shares fixations with, such as "2 fixations with L Target". Then leave one of the two out of the plot with an [AOI selection](#aoi-selections), or [join them](#join-aois).

## Join AOIs

1. Click **Actions**, **Join several…** and pick the AOIs.
2. Choose how they join:
   - **Make them one AOI** is the usual choice. One AOI stays and takes in the others.
   - **Keep them as AOIs too** adds one more AOI that counts them all, such as *Faces* for *Face 1* and *Face 2*. All three stay in the list, and *Faces* shares fixations with the other two.
3. Pick the AOI that stays, or type a name for the added one.
4. Check the result and confirm.

To join only two AOIs, open one of them and click **Join into another AOI…**.

- If the AOI that stays counts by outlines, the marks of the others add no fixations to it.
- An AOI that counts others, such as *Faces*, cannot itself be counted in another AOI.
- To take *Face 1* out of *Faces* again, open *Face 1* and click **Stop** beside **Also counted in**.
- To undo **Make them one AOI**, use [**Made from**](#split-move-and-delete).

## Split, move and delete

- To give an AOI its own name and color on one stimulus, open it there and click **Make it its own on Shelf A…**. The button names the stimulus. The AOI on Shelf A becomes a separate AOI.
- To give one outline to another AOI or to a new one, open the outline and click **Move…**. Its keyframes move with it.
- To split a joined AOI, open it. **Made from** lists the names it was joined from. Click one to make it an AOI of its own, or to move it into another AOI.
- To delete an AOI, click **Delete Logo** on its page. The button names the AOI. Its outlines are deleted too, and only Undo brings them back. Its fixations count as No AOI, unless they are also on another AOI.

If your file marked the AOI you deleted, you can get it back later: open **No AOI** in the list and click the name under **Made from**.

## No AOI, Outside the stimulus and No gaze position

Under the list of AOIs stand the fixations that are on none of them. Click an entry for its counts.

| Entry | Holds |
| --- | --- |
| **No AOI** | Fixations on the picture or video, but on no AOI. You can change its name and color |
| **Outside the stimulus** | Fixations off the picture or video, or while the video was not on screen |
| **No gaze position** | Fixations without X and Y, where an AOI outline needs them. AOI and fixation metrics leave them out |

A fixation counts as Outside the stimulus only if the stimulus has a picture or video. For a picture, GazePlotter also needs gaze positions and [where the picture was shown](/docs/workspace/stimuli-library/#where-a-picture-was-shown). Until then, fixations off the picture count as No AOI. So the numbers for No AOI can change when you attach or remove a picture.

How metrics use the entries is in [No AOI and Outside the stimulus](/docs/methods/counting/#no-aoi-and-outside-the-stimulus).

## AOI selections

A selection is a saved set of AOIs. A plot that uses it shows only those AOIs. Fixations on the others count as No AOI.

1. Click the button above the list, then **New selection…**.
2. Tick the AOIs, check the result and click **Create**.
3. In the plot's settings, pick the selection under **Areas of Interest**.

If you rename or join AOIs, the selection follows. The rest works as for [participant selections](/docs/workspace/participant-library/#participant-selections).

## What the library shows

Each row says how many participants looked at the AOI on the open stimulus, such as "14 of 15 people". With **All stimuli**, it says how many looked at the AOI on any stimulus. **Not here** means that the AOI is not on this stimulus.

On the picture, each dot is a fixation. A video shows the fixations of the current moment.

| Dot | Means |
| --- | --- |
| Colored | On the AOI of that color. On several AOIs, the color of the one highest in the list |
| Grey | On no AOI |
| Empty ring | Outside the stimulus |
| Pale | On another AOI than the one you have open |

`Ctrl` + scroll zooms the picture. Drag to move it, and double-click to see all of it again.

## What the library cannot do

- It does not find AOIs in a picture, or follow things in a video, by itself.
- It cannot correct drift, the slow error of an eye tracker. Do not move an outline to fit the fixations: the gaze would then decide its own hits.
- It has no freehand shape. Use a polygon.
