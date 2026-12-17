# AOI Library

The AOI Library lists the study's Areas of Interest (AOIs) beside the stimulus picture. It works like [every library](/docs/workspace/#how-every-library-works). An AOI is one name: the same name on several stimuli is the same AOI, with one colour everywhere. Names match whatever their case and the spaces around them, so "logo" and "Logo" are one AOI, as everywhere in GazePlotter. When your file spells one AOI name two ways, the two spellings are one AOI, unless both are on the same stimulus: then the later one is kept apart with a number, such as `logo (2)`. Each such join or number is listed in the import's details.

## Opening the library

1. Select a plot to open its [Pane](/docs/visualizations/#visualization-configuration-pane).
2. In the **Areas of Interest** section, click **Edit AOIs & selections**. It opens on that plot's stimulus; the plots behind it follow every edit.

Or click **Prepare** in the header and pick **Areas of Interest**. The dropdown in the header switches the stimulus, or picks **All stimuli** (`Alt` + `Up` / `Down` steps through them); the open page stays. While you draw an outline, the dropdown stays on the stimulus you draw on.

## The AOI list

- Every AOI is a row in plot order, with how many people looked at it on the open stimulus, out of every participant in the dataset (**14 of 15 people**; nobody, in grey). Under **All stimuli**, on any stimulus. An AOI not on the open stimulus stays in its place, greyed, with **Not here**.
- Click a row for the [AOI's page](#an-aois-page). Pointing at a row lights its outline on the picture. Drag a row to change the order.
- On the picture each dot is a fixation in the colour of the AOI it counts for, the first in plot order when it counts for several; grey in no AOI, an empty ring outside the stimulus. On an AOI's page the fixations it counts keep their full colour and the others fade. The line above the picture says the same.
- Under the rows, in the same unit: **No AOI**, **Outside the stimulus** where it can occur, and **No gaze position** where some fixations lack one (see [below](#no-aoi-outside-the-stimulus-and-no-gaze-position)). Each opens its page, with its fixation counts. No AOI is renamed and recoloured there, in all plots.
- Deleting an AOI keeps the names your file marked it with. They wait on the No AOI page under **Made from**; click one to [move it](#move) back into an AOI of its own or into another.
- **Actions**: **Join several…**, **Rename several…**, **Sort A to Z**, **Sort Z to A**.
- **New AOI…** starts a [new AOI](#new-aoi). It shows only where an outline can be drawn; otherwise the note in its place says why (pick a stimulus, no picture or video, or no gaze X and Y).

## No AOI, Outside the stimulus and No gaze position

Each fixation has one label: the AOI it stayed in longest, or, when its time in no AOI is longer than its time in any one AOI, one of the entries below.

- **No AOI**: a fixation in no shown AOI. Where Outside the stimulus can occur, only those on the picture or video. You set its name and colour on its page.
- **Outside the stimulus**: a fixation off the attached picture or video, or, on a video, one that lies wholly before the video starts or after it ends. Its time in no AOI counts here, not under No AOI. If it also touches an AOI, the rule above decides its label. The name is fixed, and plots draw it in dark grey.
- **No gaze position**: a fixation without a gaze position where an AOI outline needs one. Its page counts them; no measure, sequence or plot includes them.

Outside the stimulus can occur on a recording when its stimulus has a picture or video of known size and either it is a video or the recording has gaze positions. The size tells on from off; a video's **starts at** and length tell when. On a stimulus where no recording meets this, plots and exports have no Outside the stimulus entry, and every fixation in no AOI is No AOI. Attaching or removing a picture or video in the [Stimuli Library](/docs/workspace/stimuli-library/) says so when it changes this: *Fixations off the picture or video now count as Outside the stimulus, not No AOI.* or *Outside the stimulus counts as No AOI again.*

**Fixations in no AOI** means No AOI and Outside the stimulus together. Wherever a plot or an export has a No AOI entry (a series, an axis row, a legend item, a row or a column), Outside the stimulus follows it with the same treatment, and a plot's **AOIs only** hides both. Sequence measures (transitions, scanpath similarity, recurrence) choose what to do with them in one setting, see [Fixations in no AOI](/docs/metrics#fixations-in-no-aoi).

Before 2.0, Outside the stimulus counted as No AOI. No AOI is now smaller by it: for dwell time, its share and fixation count, No AOI plus Outside the stimulus equals the old No AOI, and values for the whole stimulus do not change. For visits and first fixations the two are separate regions, so a step from one to the other starts a new visit, and No AOI visit counts can be higher. A workspace saved by 1.11 or earlier says, each time it opens until it is saved in 2.0, how many fixations moved to Outside the stimulus and on which stimuli.

## An AOI's page

The back link at the top names the stimulus (**AOIs on Shelf 11**); every number on the page is about it.

- **Name**: type and press `Enter`, or leave the field, to rename the AOI on every stimulus. A name another AOI has offers **Join**.
- **Colour**: the picker offers the AOI colours by name; a dot marks one another AOI uses.
- **Looked at by** and **Fixations**, on this stimulus and on all stimuli.
- **Shares**: the AOIs this one shares fixations with, and how many, at most three, for example *2 fixations with L Target*. A fixation then counts in both, which is fine for dwell or fixation counts, but plots that need one AOI per fixation (transitions, scanpaths, AOI recurrence, the stacked AOI Timeline) stop on such a stimulus until a selection leaves one of the two out.
- **Counted by**: **Outlines**, or your file's marks (**Tobii marks**). When the AOI has both marks in your file and an outline, **Change** opens the two rules; picking one applies at once, and the sentence under them says what switching would change:
  - **Marked in your Tobii file**: a fixation counts when your file marks the AOI at any moment during it. The marks stay in your file.
  - **Inside the outlines drawn here**: a fixation counts when its point is inside an outline drawn for the AOI. The AOI is then on a stimulus only where it has an outline.
- **Also counted in** another AOI, with **Stop**, when that AOI counts this one too.
- **Made from**, when the AOI gathers more than its own name: a tree with the AOI at the top and, under it, each name it is made from (a name in your file, or a name outlines were drawn under), with its fixations. Click a name to [move it](#move) to an AOI of its own or into another.
- **Outlines on** the stimulus: a miniature per outline, and **Add outline…**. Outlines that do not count (the AOI counts its file marks) are dashed, here and on the picture, and their miniature says **Not counted**; on a video it says **Moves** or **Still**. On a stimulus without the AOI: **Not on Shelf B yet**, and **Draw it here…**. On a stimulus without a picture or video: **Attach picture or video**.
  - **Make it its own on** the stimulus**…** splits the AOI on this stimulus into an AOI of its own (when the AOI is on more stimuli).
- At the end: **Join into another AOI…**, and **Delete** in red, which deletes the AOI at once; **Undo** brings it back.

On the picture, drag the open AOI's outline to move it; it saves when you let go. Other AOIs' outlines are not shown on an AOI's page; in a task they show faded. The selected outline wins a click over outlines above it; a second click on the same spot picks the next outline under it. On a picture, the arrow keys move the selected outline (`Shift` for 10 pixels); the move saves as one change when you let go of the arrows. A click on empty picture goes back from an outline's page and drops the handles; a drag there only pans.

The selected outline shows its frame, turned with it:

- **Resize**: drag one of the eight squares. The frame keeps its angle and grows along its own sides. Dragged past the opposite side, it stops at its smallest size and never flips. `Shift` keeps the proportions. On a small outline the middle squares hide first, then the corner squares.
- **Rotate**: drag the round handle above the frame (below it when the top is off screen). The angle snaps to every 15 degrees within about 2 degrees; `Shift` turns freely.

An outline hidden at the frame shown is dotted and takes no edits. A polygon whose edges cross shows them in red, and **Done** is refused until no keyframe crosses.

The picture moves as the workspace canvas does: `Ctrl` (or `Cmd`) + scroll or pinch zooms, dragging empty picture pans (while drawing, the middle mouse button or two fingers), double-click fits.

## An outline's page

- **Inside the outline**: how many fixations fall inside it, whatever its AOI counts. On a participant's own video, only that participant's fixations.
- **Counted**: **Yes**, or **No** when the AOI counts its file marks. When the AOI can count either way, the **Counted by** link opens the AOI's page with its rules open.
- **Counts when**, on a video: a fixation counts when its point is inside the outline in any frame it lasts; hidden time does not count.
- **Shape**, at the frame shown: **Box**, **Oval** or **Polygon**. Each change is one step and changes every keyframe.
  - **Drag moves** (polygon): **Frame** resizes and turns it as a whole; **Corners** shows its corners instead. Choosing **Polygon** opens on **Corners**.
    - Drag a corner on its own, for example to follow a surface seen at an angle.
    - Click the dot in the middle of an edge to add a corner there.
    - Click a corner to select it; `Tab` steps through the corners and the arrows move the selected one. **Delete corner**, or `Delete`, removes it (a polygon keeps three). On a video it reads **Delete from N keyframes** when the corner goes from every keyframe the shape glides through.
- **Centre x, y**, **Width, height** in pixels and **Angle** in degrees (from -180 to 180). Type a number and press `Enter`, or leave the field: one step. `Esc` puts the number back. On a video between keyframes it adds a keyframe there, like a drag.
- **Redraw…**, on a still outline only: it replaces the whole outline, in any shape. While the outline is hidden at the playhead it is greyed (**Hidden at 0:07**). A moving outline has no Redraw: you edit it at the playhead (see [Video stimuli](#video-stimuli)).
- At the end: **Copy to other stimuli…**, **Move…**, and **Delete Outline 1** in red, at once, with **Undo**.

## New AOI

1. **Name the AOI**: a name no AOI has yet. To give an existing AOI another outline, use **Add outline…** on its page.
2. **Draw the outline**: pick **Box**, **Oval** or **Polygon**.
   - A box or an oval: drag on the picture, or press `Enter` for one in the middle.
   - A polygon: click each corner, then the first one again, **Close the outline** or `Enter`. `Backspace` removes the last corner.

   When you let go, the AOI exists with its outline.
3. **Check**: the AOI, its outline, the fixations it counts now and its shape, with the same controls as on an outline's page. **Done** ends the task.

From the moment it is drawn the outline is a real one: move it, resize it, turn it and, on a video, give it keyframes and hide it, right away. Each change is one step.

**Add outline…** and **Redraw…** work the same way: **Draw the outline** (for Redraw, **Draw the new outline**, with the old one faint on the picture), then **Check** and **Done**.

When the AOI counts its file marks, the Check says so: "Not counted: Popup counts its Tobii marks." Its **Counted by** link ends the task and opens the AOI's page with its rules open.

The picture stays beside the task while you draw. Under **All stimuli**, pick a stimulus first. A stimulus without a picture or video offers **Attach picture or video** on the AOI's page: it opens that stimulus in the [Stimuli Library](/docs/workspace/stimuli-library/#pictures-and-videos) over the AOIs, and closing it returns you to the AOI as you left it.

## Copy

**Copy to other stimuli…** on an outline's page copies the outline to stimuli with the same kind of file at the same size (and, for a video, the same length).

1. **Pick the stimuli**: every stimulus that can take it. One that has this outline already is greyed, with **Already there**.
2. **Check and copy**: the stimuli and how many outlines of the AOI each has after, and where the fixations come from.

A copy only adds: it never replaces an outline already on a stimulus. The button names the count (**Copy to 3 stimuli**). When no other stimulus fits, or every one has the outline already, **Copy to other stimuli…** is greyed and says why.

### Copy to other participants

On a stimulus where [each participant has their own video](/docs/workspace/stimuli-library#each-participants-own-video), the AOI page shows the participant whose video you draw on, with **All participants** and the arrows above it, and the link reads **Copy to other participants…**:

1. **Pick the participants**: every participant with a video here. One that has this outline already is greyed, with **Already there**.
2. **Check and copy**: the participants and how many outlines of the AOI each has after.

The copy keeps the outline's times on the screen: each video's **starts at** is taken into account, so a key 2 s into one video lands 2 s into the other. Each participant's screen differs, so a copy is marked *Copied, not checked* until someone looks at it. On that participant's page, the bar above the stage names them (*Menu copied, not checked*, or *4 AOIs copied, not checked*). Step through the video and press **Looks right** (**All look right** for several) once the outlines fit: it marks every copy on that participant's video as checked, and the next participant with copies to check opens. Copies that nobody checked still count fixations; plots that read AOIs say on how many participants under **Copied outlines** in their subtitle.

With **All participants** chosen, one lane per participant shows when the open AOI is shown on their video, how many outlines it has there, or *Not drawn* and *Copied, not checked*.

## Move

**Move…** takes something out of its AOI, whole, in steps:

- On an outline's page, it moves that outline, with its keyframes and hidden spans. **Pick where it goes**: **A new AOI** (then **Name the AOI**) or another AOI.
- On a name under **Made from** (on an AOI's page or on No AOI), it moves that name from your file: to **Its own AOI**, or into another AOI.

**Check and move** shows where it goes, the stimulus and the fixations that move. It also says, only when true:

- that the AOI loses its last outline on the stimulus and so leaves it ("Shelf leaves Shelf 11.");
- that an outline moved into an AOI that counts its file marks will not count ("Not counted: Popup counts its Tobii marks.");
- that a name moved into an AOI that counts its outlines brings no fixations.

## Tasks

New AOI, **Add outline…**, **Redraw…**, **Copy to other stimuli…**, **Move…** and **Make it its own on** a stimulus run as numbered steps beside the picture: where things stand, a choice, and **Check**, which says what changes with the same numbers the change will produce; the fixations that would move are ringed on the picture. **Join several** and **Rename several** work as in [every library](/docs/workspace/#how-every-library-works); tapping an AOI lights it on the picture. A join of AOIs asks how they join. **Make them one AOI** keeps one of them and folds the others into it. **Keep them as AOIs too** keeps each of them, and one AOI counts them all; their pages list it under **Also counted in**. Joining into an AOI that counts its outlines warns that the marks of the joined AOIs will not count.

- **Cancel** leaves the task. A drawing task's Cancel takes back everything it drew and changed; one **Redo** brings it all back.
- **Undo** inside a drawing task steps through the task's own steps, one at a time: each corner placed, the drawing, each later edit. It stops at the task's start; once the drawing is taken back, you are at **Draw the outline** again. The header's Undo names the step (**Undo place corner**).
- Inside the other tasks, **Undo** and **Redo** are off; untick or pick again instead.
- `Esc` with nothing chosen yet leaves the task. Once you have drawn, typed or picked something, `Esc` moves to **Cancel** instead, so that nothing is lost by a stray key.
- Closing the library ends a running task as **Done** does: what it already changed stays, and a polygon not yet closed is dropped.

## Video stimuli

Under a video, **Play**, **Previous frame** and **Next frame** step through it; the time field shows the current frame and the length (type a time and press `Enter` to go there). Outlines are always edited at the frame shown: pressing an outline while the video plays pauses it on that frame.

Below them sits the timeline:

- **The ruler**: press or drag on it to move the playhead. Near a keyframe or the end of a shown span, the playhead snaps to it (hold `Shift` to place it freely). Zoomed in far enough, each frame gets its own short tick.
- **One row per outline** of the open AOI:
  - a bar where the outline counts;
  - hatching where it is hidden;
  - a diamond for each keyframe (a square for one that holds);
  - a line between two keyframes where the outline moves smoothly, and a dashed line where it holds until the next.

  Click a row to move the playhead there and select its outline. With one outline it is selected already. While you redraw an outline, its row only shows it and takes no edits.

  Where keyframes sit closer together than a diamond is wide (an outline keyed on every frame of a long video), the row shows one diamond for them; zoom in to reach each one. The keyframe at the playhead always shows. **Previous keyframe** and **Next keyframe** step through every keyframe at any zoom.
- **The overview** under the rows is the whole video. Its grey window is the stretch the rows show: drag it to move along the video, or drag one of its ends to zoom. The **-** and **+** buttons to its left zoom out and in, stepping between 15 minutes, 5, 2 and 1 minute, 15, 5 and 1 second, centered on the playhead. `Ctrl` or `Cmd` with the mouse wheel, or a pinch on a trackpad, zooms where the pointer is; a sideways scroll moves along. While the video plays, the rows page along with the playhead. Zoom never enters Undo.

- **Clicks**: when the participant's recording has click events (such as BeGaze's *Left Click*), a row marks each one. In an app study the screen usually changes at a click, so these are where an outline most likely needs a key. `C` jumps to the first frame after the next click.

Keyframes, in the row of buttons above the timeline once an AOI with outlines is open:

- **Add keyframe** marks the selected outline's shape at this frame; the first one makes a still outline move. On a keyframe the button turns into **Delete keyframe**.
- A moving outline is edited at the playhead. Dragging it, its handles or its corners on a frame without a keyframe adds one there; on a keyframe it changes that keyframe. The handles tell you which before you drag: filled on a keyframe, hollow between keyframes.
- **Previous keyframe** and **Next keyframe** jump between them. Click a diamond to select it and jump there; drag it to move the keyframe, up to its neighbours.
- **Hold until next keyframe** keeps the shape still from this keyframe, then jumps at the next one.
- Between keyframes the outline glides: its place, size and angle change evenly, so a shape that turns keeps its size all the way. Adding or deleting a corner changes every keyframe the shape moves smoothly through, so they keep the same corners. Only after a keyframe that holds may the next one have a different number of corners.
- On the picture, a moving outline that is selected shows its path: its center at each keyframe, joined in time order. Click a dot to jump to that keyframe.
- **Hide from here** hides the outline from this frame on; **Show from here** shows it again. On the selected row, drag the handles at a bar's ends, or press the arrows on them, to trim it.

The keys below work on the picture and anywhere in the video bar, except while you type in a field. After you click a button in the bar, its keys still work.

| Key | Does |
|---|---|
| `Space` | Play or pause |
| `←` `→` | Previous or next frame; with `Shift`, previous or next keyframe |
| `Home` `End` | First or last frame |
| `K` | Add a keyframe to the selected outline |
| `H` | Hide or show the selected outline from here |
| `C` | The first frame after the next click |
| `Delete` | Delete the selected corner; with none selected, the keyframe at the playhead |
| `+` `-` on the overview window | Zoom in or out; `←` `→` move along |
| Arrows, on a still picture | Move the selected outline, or its selected corner (`Shift` for 10 pixels) |
| Arrows, on a video | Step frames; with a corner selected, move that corner |
| `Tab`, on a polygon's corners | Select the next corner |
| `Enter`, while drawing | Place a box or an oval in the middle, or close a polygon |
| `Backspace`, while drawing a polygon | Remove the last corner |
| `Esc` | During a drag: put the outline back where it was, and nothing else. Otherwise it goes back one level: a task (see [Tasks](#tasks)), then an outline's page, then an AOI's page |
| `Cmd` `Z`, `Shift` `Cmd` `Z` | Undo, redo: it opens the AOI, the stimulus and the time of the change |

While you drag, trim or scrub, **Undo** and **Redo** wait until you let go.

## AOI selections

A selection is a named set of AOIs a plot can focus on. In a plot's **Areas of Interest** section, picking a selection keeps only those AOIs; fixations on all others count as **No AOI**. Selections follow renames. They work like [participant selections](/docs/workspace/participant-library/#participant-selections): the button at the top of the list holds them and **New selection…**, and a selection's page has **Change members…** and **Delete**.

![Workspace plot controls used to open the AOI Library.](/docs/images/1.png)
