# Workspace Export

Saving the workspace keeps your whole session in one `.gazeplotter` file: data, layout, plot settings, and library customizations. Open the file later to continue exactly where you left off, or send it to a colleague.

GazePlotter does not save automatically and keeps nothing of your study in the browser. Your work lives only in the file you save.

## What it includes

- The full dataset (parsed gaze segments, AOIs, events).
- The gaze samples of sources that have them, and the [classification setting](/docs/workspace/classification/) with the eye movements GazePlotter made, so opening does not classify again. Samples take 56 bytes each with both eyes, and are compressed without loss to about 40 % of that (23.5 MB instead of 60 MB for 13 recordings of about 4.5 minutes at 300 Hz). Opening a workspace does not read them into memory: I-VT and I2MC read one recording at a time when they run. Other programs can read them too: see [Gaze sample format](/docs/advanced/sample-format/).
- Grid layout: each plot's position and size.
- Every plot's settings (group, stimulus, metric, axis bounds, colors, view modes).
- Library customizations: names, colors, order and selections of [participants](/docs/workspace/participant-library/), [stimuli](/docs/workspace/stimuli-library/), [AOIs](/docs/workspace/aoi-library/), [event channels](/docs/workspace/event-library/) and [eye-movement types](/docs/workspace/eye-movement-type-library/).
- [Variables](/docs/workspace/participant-library/#variables) of the participants, such as a group or an age, with their values.
- AOIs drawn in Prepare: their outlines, with keyframes and hidden spans on videos, and how each AOI is counted (by outlines or by the marks in your file).
- [Paired events](/docs/workspace/event-library/#pair-start-and-end-events), as the start and end events they are made from, so they are made again when those change.
- The record of every read the data was made from, shown under **Current data** in [Import](/docs/advanced/source-metadata/#current-data).
- [Reference media](/docs/workspace/stimuli-library/#pictures-and-videos) attached to stimuli, as the original image and video files, with where each picture or video sits and when a video starts.
- Joined participants, stimuli, eye-movement types and event channels: each name in the files is kept with the one it counts for, so every join can be taken apart again after opening.

Because the data is embedded, file size scales with your dataset and its media. The segment data is stored in binary form rather than as text, which keeps the file compact.

## Saving

| Action | Windows / Linux | macOS |
| --- | --- | --- |
| Save | Ctrl+S | ⌘S |
| Save as | Ctrl+Shift+S | ⇧⌘S |

The first **Save** asks where to put the file. After that, every **Save** writes into the same file without asking, and a short confirmation names it. **Save as** always asks for a new file, and later saves go into that new file.

You can also save from the **Workspace file** section of the **Export** dialog. It shows the file you are saving into, whether everything is saved, and the time of the last save.

Opening a `.gazeplotter` file does not make it the save target. The first **Save** after opening asks where to save, suggesting the same name, so a shared or archived file is never overwritten by accident.

### Firefox and Safari

These browsers cannot write to a file you chose, so saving downloads a new copy instead. **Ctrl+S** (or **⌘S**) opens the **Export** dialog, where you name the file and click **Download**. Each download is a separate copy in your Downloads folder.

## Save status

A small dot on the **Export** button in the header shows the state of the workspace:

- **Grey**: the workspace is not saved to a file yet.
- **Amber**: there are unsaved changes.
- **Green**: all changes are saved.

Undoing back to the last save counts as saved again.

## Protection against lost work

- Closing or reloading the tab with unsaved changes asks for confirmation first.
- Opening new data while there are unsaved changes asks before replacing them.
- If the saved file was changed elsewhere since your last save (for example in another tab), GazePlotter asks before overwriting it.
- If a save fails or you cancel its dialog, the changes stay marked as unsaved.
- If an attached picture or video cannot be read, for example because its file was moved, the workspace is still saved without it, and a notice (*Saved without 2 pictures or videos*) offers **Copy details** with the stimuli concerned. The workspace keeps where each sits; reattach the file in the [Stimuli Library](/docs/workspace/stimuli-library/#pictures-and-videos), then save again.
- If new files cannot be read, the study you have open stays as it was, and the error names the problem.
- A workspace saved by a newer GazePlotter does not open ("Made with a newer GazePlotter. Update to open it.").

## Opening

1. Click **Import** in the header, or drop the file onto the page.
2. Select a `.gazeplotter` file.

Opening replaces the current workspace with the saved data, plots, settings, and layout.

Workspaces saved by earlier versions open as before: a single `.json` file, or a `.gazeplotter.zip` archive with media. GazePlotter 2.0 saves in a new layout, which earlier versions cannot open; keep a copy saved by the earlier version if colleagues still use it.

A workspace saved by 1.11 or earlier is read with the counting rules of 2.0 and says, each time it opens until it is saved in 2.0, what that changes in it; see [Notes after a load](/docs/advanced/source-metadata/#notes-after-a-load). Recordings the workspace left out show as *N recordings not imported*, with **Show why**.

### Combining workspaces

Select or drop several workspace files at once to open them as one, for example two data collections of one study. The earliest collection keeps its plots, names and colors. Participants, stimuli, eye-movement types, event channels and AOIs of the same name become one; each name in the files is kept, so a join can be taken apart in its library (*Make it its own*). Opening is refused when one participant would then have two recordings of one stimulus, when only one of the files has timing, or when a later file has outlines drawn on a picture or video that the earliest shows at another size or start, since they would land in the wrong place.

Participants and stimuli are matched by their name in the files, and the name the earliest workspace shows stays. A name that was given different names, such as `map.png` shown as *Pre* in one workspace and *Post* in the other, stands for two things and stays two, whatever the order of the files; a note says so. Two with different names in the files that are shown under the same name, such as `a.png` and `b.png` both renamed to *Map*, become one, and a note says what each is in its file. To keep them apart, give them different names before combining. The same recording is never joined twice: opening is refused when two files hold it, also under other names.

[Variables](/docs/workspace/participant-library/#variables) of the same name become one. A value only one workspace has is filled in; where two differ, the earliest stays and a note names the participant and both values.

Each workspace's record of what it was read from is kept as its own read under **Current data** in [Import](/docs/advanced/source-metadata/#current-data). The [classification setting](/docs/workspace/classification#changing-the-setting) of the earliest workspace that holds gaze samples applies to all of them; when that setting is the files and another workspace has samples but no fixations, the earliest method setting applies instead. Recordings classified with other values are classified again, and a note says so.
