# Workspace Overview

The GazePlotter Workspace is your central analysis dashboard. It operates as an interactive single-page canvas where you can arrange plots, configure metrics, and manage your dataset libraries.

## Workspace Layout & Interface Terms

The app has four parts: the header above, the rail on the left, the canvas, and the pane on the right.

```
+------------------------------------------------------------------------+
|  GazePlotter              Import   Prepare   Export   [Read guide]     |
+------------------------------------------------------------------------+
|     |                                                    |             |
|  R  |                                                    |             |
|  A  |                      CANVAS                        |    PANE     |
|  I  |                    (plot grid)                     |             |
|  L  |                                                    |             |
|     |                                                    |             |
+------------------------------------------------------------------------+
```

### Header
Along the **top edge** of the app (icons only on phones):
- **Import**: loads [eye-tracking files](/docs/upload-data/), [event files](/docs/upload-data/events/) or a saved [workspace](/docs/export/workspace/), from your computer, [from a link](/docs/advanced/source-metadata/#loading-data), or from the example studies the site offers. Once data is loaded, it also shows where that data came from and what was left out (see [Current data](/docs/advanced/source-metadata/#current-data)). With no data loaded, files dropped anywhere on the canvas load at once.
- **Prepare**: a short menu of the data libraries: [Stimuli](/docs/workspace/stimuli-library/), [Areas of Interest](/docs/workspace/aoi-library/), [Participants](/docs/workspace/participant-library/), [Events](/docs/workspace/event-library/) (only when the data has events) and [Eye movements](/docs/workspace/eye-movement-type-library/). The one you pick opens in the panel on the left, as a plot's settings do, and shows its data on the grey surface in place of the plots (on a phone, one side at a time). The plots follow every edit. Every **Edit** link in a plot's settings opens the same library on that plot's stimulus, and the back arrow returns to the plot's settings. See [Closing a library](#closing-a-library) and [Undo in Prepare](#undo-in-prepare).
- **Export**: save your [workspace configurations](/docs/export/workspace/), [high-resolution figures](/docs/export/figures/), [segmented gaze data](/docs/export/segmented-data/), letter-coded [ScanGraph sequences](/docs/export/scangraph/), or calculated [metric tables](/docs/export/metric-data/). A dot on the icon marks unsaved changes.
- **Read guide**: opens this guide. Here the same button reads **Launch app** and returns to the app.

### Rail
A narrow column on the **left side** of the canvas (a strip along the bottom on phones):
- **Add Visualization** (`+` icon) lists the [plots](/docs/visualizations/) in three sections, **Where they looked**, **Sequences** and **Metrics**, each with a picture and a one-line description. Type in the search box to filter them by name or by other terms such as "gaze plot" or "dwell time"; Enter adds the first match. Plots the loaded data cannot feed, such as Event Comparison without event data, are listed last under **Not available for this data** with the reason. The new plot lands in the first free space. With one plot selected, the new plot opens on the same stimulus and participant selection. Right-click empty canvas for the same list, without the search box, as **Add visualization here**: the plot lands where you clicked, or at the nearest free spot when something is in the way. With one plot selected, the item says the new plot takes that plot's stimulus and participants. That menu also offers **Select all plots**, **Zoom to fit** and **Download all plots** (the figure export with every plot ticked).
- **Undo** and **Redo**. Their tooltips name the step they take back or bring again. Edits made in Prepare are taken back together: see [Undo in Prepare](#undo-in-prepare).
- **Zoom to fit** shows every plot at once. Below it, **Zoom in**, the current zoom level (click it to return to 100%), and **Zoom out**. Each step zooms by a factor of 1.25.
- On a phone, selecting a plot swaps the strip to **Edit plot settings** and **Deselect**.

### Moving around the canvas
The canvas works like a map:
- **Pan**: drag empty space, drag with the middle mouse button (also over plots), or scroll with the mouse wheel or touchpad (hold `Shift` to scroll sideways). On a touch screen, drag with one finger or two; a finger on a selected plot moves the plot instead.
- **Zoom**: `Ctrl` / `Cmd` + scroll (smooth with a mouse wheel and a touchpad alike), pinch on a touchpad or touch screen, or `Ctrl` / `Cmd` + `+` / `-`. `Ctrl` / `Cmd` + `0` returns to 100%. The Stimuli and AOI libraries zoom and pan their picture the same way.
- **Zoom to fit**: `Shift` + `1`, double-click empty canvas, or the button in the rail. A fit never zooms out further than about 67%, so plot text stays readable (at least 8 pixels); a layout too large for that shows from its top left corner. Zooming by hand can go further out. After a fit the plots stay fitted while the window or the pane changes size, until you pan or zoom.
- You can always pan a little past your plots, but never so far that they all leave the screen. If the selection is out of view, an arrow at the edge of the canvas points to it; click the arrow to bring it back. With several plots selected, the arrow points at the group and brings the whole of it back.

### Canvas
The central area of the screen where plots are arranged.
- **Selection**: Click any card to select it (or hold `Cmd` / `Ctrl` / `Shift` to select multiple). Holding the same keys and dragging across empty canvas draws a selection rectangle: every plot it touches joins the selection. `Ctrl` + `A` (`Cmd` + `A` on Mac) selects every plot. Selection opens the Pane and reveals card controls.
- **Canvas Operations**: Drag, resize, duplicate, or delete cards to arrange your grid. For details, see [Plot Manipulation](#plot-manipulation).

### Pane
A collapsible panel located on the **right side** of the screen.
- **Pane Activation**: Opens automatically when you select any plot card on the canvas.
- **Collapsible Settings**: Customize parameters (e.g. *Stimulus*, *Participant selection*, *Participant*, *Time Range*, *Areas of Interest*, *Events*, *Eye movements*, *Metric*). See [Visualization Configuration Pane](/docs/visualizations/#visualization-configuration-pane) for details.
- **Batch Editing**: Modify settings for multiple selected plots simultaneously (mixed plot types only expose shared options). A setting the selected plots disagree on shows *Mixed*, and a color shows each plot's color as a stripe; editing it applies the new value to all of them.
- **On a phone**: the pane rises as a sheet along the bottom edge. Pull it down by the handle above its title, or tap the canvas behind it, to close it.

## Plot Manipulation

To perform any manipulation (moving, resizing, duplicating, or removing), you must select the target plot card first by clicking it. Clicking empty canvas space deselects it.

### Moving a plot
With the plot selected, the whole card is a drag target: click and drag anywhere on the card frame to move it. Plots snap to a 40×40 pixel grid. Hold a plot near the edge of the canvas and the view moves along, so you can place it anywhere, including above or to the left of all other plots. With several plots selected, drag any one to move them all together. The arrow keys move the selection one grid cell at a time.

### Resizing a plot
Drag any of the four corner handles on a selected plot. The card snaps to the grid as it resizes.

A selected plot carries a small chip that floats just above its outline's top-left corner, holding two buttons: **Duplicate** and **Remove**. Hover either one for its name and shortcut.

Right-click a plot for its verbs at the pointer, grouped: **Settings** and **Zoom to plot** (fits it to the view, at most 100%); **Duplicate**, **Next stimulus** and **Previous stimulus**; **Copy as image** (puts the figure on the clipboard, ready to paste into slides or a document; `Ctrl+C`), **Download plot** and the pane's **Download data** or **Download segments** when the plot has one; and **Remove**. When the plot is the selection, each item shows its shortcut at the right. Right-clicking leaves the selection as it is (**Settings** selects the plot, and is left out while its pane is open); on a plot that belongs to a multi-selection, the items act on the whole selection (there is no **Copy as image**, since the clipboard holds one image).

### Duplicating a plot
Click **Duplicate** in the chip, or press `Ctrl+D` (`Cmd+D` on Mac). The copy keeps every setting: participant selection, stimulus, axis bounds, colors. The copy is selected, so `Alt+Down` (`Option+Down` on Mac) right after puts it on the next stimulus: two keys for a side-by-side comparison.

With several plots selected, the chip moves to the group's outline and duplicates all of them at once, keeping the arrangement they are in: the copies land together, in the same shape, in the first free space that fits them. They become the new selection, and one **Undo** takes them all back.

### Removing a plot
Click **Remove** in the chip, or press `Delete` (`Backspace` on Mac). With several plots selected, the chip on the group's outline removes all of them in one step.

## Keyboard shortcuts

On a Mac, use `Cmd` wherever the table says `Ctrl` (`Delete` is `Backspace`). Shortcuts that act on plots work when no dialog is open and you are not typing in a field. Undo and redo also work in a Prepare library; under any other dialog they do nothing.

| Shortcut | Action |
| --- | --- |
| `Ctrl` + `O` | Import data or a workspace |
| `Ctrl` + `S` | Save the workspace (`Ctrl` + `Shift` + `S`: save as) |
| `Ctrl` + `Z` / `Ctrl` + `Y` | Undo / redo (`Ctrl` + `Shift` + `Z` redoes too). In a text or number field they undo and redo your typing |
| `Ctrl` + `A` | Select every plot |
| `Ctrl` + `D` | Duplicate the selected plots |
| `Ctrl` + `C` | Copy the selected plot to the clipboard as an image (when no text is selected) |
| `Ctrl` + `V` | Add a copied [table about the participants](/docs/workspace/participant-library/#add-a-table) |
| `Delete` | Remove the selected plots |
| Arrow keys | Move the selected plots one grid cell |
| `Alt` + `Up` / `Down` | Show the previous / next stimulus in the selected plots (`Option` on Mac) |
| `Esc` | Close the dialog or pane, or clear the selection. In a library it first goes back one level (see [Closing a library](#closing-a-library)); in a text or number field, it puts back what you typed and leaves the field |
| `Shift` + `1` | Zoom to fit |
| `Ctrl` + `+` / `-` / `0` | Zoom in / out / back to 100% |
| Letters in an open menu | Jump to the item that starts with them |
| `Alt` + `Up` / `Down` on a library row | Move the row up or down the plot order |
| `Up` / `Down`, `Home` / `End` or letters on a focused dropdown | Pick the previous / next, the first / last, or the first option that starts with the letters, without opening it |
| Right-click | A plot: its verbs; empty canvas: add a plot there; a library row: the actions of its page |
| `?` | Open this shortcut list in a new tab |

## Customization Libraries

GazePlotter includes dedicated libraries to customize and configure how your data is grouped, colored, named, and calculated. Open one from **Prepare** in the header, or from a plot's pane.

### How every library works

- **Left: what it is. Right: how it looks in the data.** The list, an item's page and a task take turns on the left. The right shows the item last opened in the data: its picture, its recordings or its occurrences.
- **To change one thing, open it.** Click a row; its page opens where the list was. Rename it in place (the pencil; `Enter` or leaving the field keeps the name, `Esc` puts the old one back; names match whatever their case and the spaces around them, so `p01` to `P01` renames it, while a name another row has offers **Join**), change its colour, and find what else it can do as links at the end of the page. The small back link at the top returns to the list.
- **For the whole list, use Actions.** The **Actions** button above the list holds:
  - **Join several…**: tap rows, or type part of a name in **Pick by name** to tick every match; choose which one they join into; **Join 3 into P07**. In Participants, Stimuli, Events and Eye movements the right shows what the join makes before you commit; in AOIs the picked AOIs light on the picture. When a join cannot be made, the reason shows beside the button. A joined row ends in how many names from your file it holds (**2 names**); its page lists them, each with **Make it its own**.
  - **Rename several…**: **Names like** matches whole names, any case, with `*` for any text (`Recording*` matches `Recording34 P20`); **Change to** may repeat what each `*` matched (`Price *` to `Cost *` turns `Price A` into `Cost A`). Every name's result shows before you commit. A name that lands on one another row has says it joins, and the button names both (**Rename 12 and join 2**).
  - **Sort A to Z**, **Sort Z to A**: numbers sort by value, so `P2` comes before `P10`.
- **To move a row, drag it.** A grip shows at a row's left edge when you point at it (always on touch). `Alt` + `Up` / `Down` moves the focused row. The order is the order of every plot.
- **Selections**: the button at the top of the list (**All 24 AOIs**) lists the saved selections, how many plots use each, and **New selection…**. A plot can show only a selection.
  - A selection may be empty: plots that show it show none of the items.
  - A name the selection holds that the study does not have stays in it, greyed at the bottom of its members as *Not in this study*. No plot counts it. Untick it in **Change members…** to take it out.
- **Every change applies at once.** **Undo** at the foot of the panel names the change it takes back (**Undo delete Price tag**). Deleting needs no confirmation for that reason. When a change cannot be seen where you are, such as a deleted item, a short message says so, with **Undo**.
- **Right-click** a row (long-press on touch) for the same actions as its page.
- On a phone, one side shows at a time: the list or page first, the data one tap away.

* **[AOI Library](/docs/workspace/aoi-library/)**: Draw, name, color, join and order Areas of Interest (AOIs), and keep AOI selections.
* **[Event Library](/docs/workspace/event-library/)**: Rename, color, join and order events, keep event selections, and pair start and end events into events that last.
* **[Eye-movement Type Library](/docs/workspace/eye-movement-type-library/)**: Configure and customize classification categories (like fixations, saccades, and blinks) by renaming, recoloring, joining, or saving selections, across the workspace. Its **Classification** row sets who classifies the eye movements: the files' software, or [GazePlotter's I-VT or I2MC](/docs/workspace/classification/).
* **[Participant Library](/docs/workspace/participant-library/)**: See who took part, add what is known about them (a group, an age) from a table, rename participants one by one or several by a name pattern, join recordings of one person, set their order, and build [named participant selections](/docs/workspace/participant-library/#participant-selections) for cross-cohort comparisons.
* **[Stimuli Library](/docs/workspace/stimuli-library/)**: Rename, join and order stimuli, and attach and line up their pictures and videos.

### Closing a library

- The **back arrow** at the top left of the panel or `Esc` closes the library and returns to where you opened it from: the workspace, or another library, such as Stimuli after **Open AOIs**. The line beside the arrow says where it goes, and what you return to is as you left it.
- `Esc` goes back one level at a time, and closes the library only when there is nothing left to go back from:
  - during a drag, it cancels the drag and puts back what was dragged, and does nothing else;
  - in a task with nothing chosen yet, it leaves the task. Once a task holds something you typed, picked or drew, `Esc` moves to its **Cancel** instead, so a stray key loses nothing;
  - then it closes an open page and returns to the list. A page that another library opened, such as a stimulus's page after **Attach picture or video** in AOIs, goes straight back to that library.
- In a text or number field, `Enter` keeps what you typed and leaves the field; `Esc` puts back what was there and leaves the field. **Find** keeps the focus, since it changes nothing.
- Closing a library ends a running task as **Done** would: what the task already changed stays, and anything unfinished, such as a polygon not yet closed, is dropped.
- The browser's Back button, or the back gesture on a phone, closes the open library or dialog instead of leaving the app.
- A dialog that a library opens, such as the question asked about added event files, opens over the library page. When it closes, the library is there as you left it.

### Undo in Prepare

- Inside a library, **Undo** and **Redo** at the foot of the panel (or `Cmd` + `Z` and `Shift` + `Cmd` + `Z`) go one step at a time, through every library: undoing a change made in another library opens that library on the changed row. Inside Prepare, Undo stops at the last change made on the workspace.
- While a text or number field has focus, those keys undo and redo your typing in the field.
- While you drag, trim or scrub, Undo and Redo wait until you let go. Inside a task, Undo goes only through the task's own steps (see the [AOI Library](/docs/workspace/aoi-library/#tasks)).
- A short message about a change you cannot see, such as a deletion, carries **Undo**. It goes away as soon as Undo would take back another change, so its Undo always takes back the change it names.
- On the workspace, **Undo** takes back everything done in Prepare since the last workspace change, at once. Its tooltip counts the edits (**Undo 12 Prepare edits**), and a message with **Redo** confirms it. **Redo** in the rail brings the same edits back.
- Loading files from a library counts as a Prepare edit.
- The undo history has no fixed number of steps; only the oldest steps of a very long session are dropped, to keep memory in bounds.
