# GazePlotter workspace: add, change and save plots

The GazePlotter workspace is one page in the browser: a panel on the left with your study, and a grey board beside it with your plots. Click a plot and the panel shows its settings. Click the empty board and the panel shows the study again.

| To | Do this |
| --- | --- |
| Open data | **Import**, or drop the files anywhere on the page |
| Add a plot | **Add plot** at the foot of the panel |
| Change a plot | Click it; its settings open in the panel |
| Rename, join, group or draw AOIs | Click a row under **Data** in the panel |
| Save your work | `Ctrl+S` (`Cmd+S` on a Mac) |

On this page: [The screen](#the-screen), [Add a plot](#add-a-plot), [Change a plot](#change-a-plot), [Plot manipulation](#plot-manipulation), [Download from a plot](#download-from-a-plot), [Save](#save-your-work), [Move around the board](#move-around-the-board), [On a phone](#on-a-phone), [How every library works](#how-every-library-works), [Undo](#undo-and-redo), [Keyboard shortcuts](#keyboard-shortcuts).

## The screen

With no plot selected, the panel shows the study, from top to bottom:

- The name of the study. A dot beside it means unsaved changes.
- **Import** and **Export**. **Import** opens files, a folder or [a link](/docs/upload-data/#open-a-study-from-a-link). Once data is loaded, **Import** also shows [where the data came from and what was left out](/docs/advanced/source-metadata/#current-data).
- **Data**: the libraries, each with what it holds. They are [Stimuli](/docs/workspace/stimuli-library/), [Areas of Interest](/docs/workspace/aoi-library/), [Participants](/docs/workspace/participant-library/), [Events](/docs/workspace/event-library/) (only when the data has events) and [Eye movements](/docs/workspace/eye-movement-type-library/).
- **Plots**: every plot on the board. Click one to select it and bring it into view.
- At the foot: **Add plot**, Undo, Redo, the zoom level and Help (the question mark).

**Collapse the panel**, at the top, folds the panel to a strip of icons.

GazePlotter opens with the demo study. Your own files replace it. To get the demo back, click **Demo study** in **Import**.

## Add a plot

1. Click **Add plot**.
2. Pick a plot from **Where they looked**, **Sequences** or **Metrics**, or type in the search field. The search also knows other names, such as "gaze plot". `Enter` adds the first match.

The plot appears in the first free space, with its settings open. If one plot was selected, the new plot takes that plot's stimulus and participants.

To choose the place yourself, right-click the empty board and pick **Add visualization here**. If that place is taken, the plot goes to a free one.

Plots that your data cannot draw stand at the end of the **Add plot** list, under **Not available for this data**, each with the reason. To find the plot for your question, see [which plot answers which question](/docs/visualizations/).

## Change a plot

Click a plot to open its settings in the panel. Every change applies at once. [Participants](/docs/visualizations/#participants) and [Time range](/docs/visualizations/#time-range) work the same in every plot that has them.

To go back to the study, click the first line of the panel, press `Esc`, or click the empty board.

### Change several plots at once

`Ctrl`-click (`Cmd`-click on a Mac) or `Shift`-click a plot to add it to the selection. To select many, hold the same key and drag a rectangle over the empty board: every plot it touches is selected.

The panel then shows the settings these plots share. A setting with different values reads *Mixed*. A change applies to all of them.

## Plot manipulation

Select a plot first. Everything here except resizing also works on several selected plots.

- Move: drag the plot from anywhere on it, or press the arrow keys. Plots snap to a grid of 50 pixels, and a plot in the way moves aside.
- Resize: drag one of its four corners.
- Duplicate: click **Duplicate** in its settings, or press `Ctrl+D`. The copy keeps every setting, stands next to the original and is selected. Press `Alt+Down` to put the copy on the next stimulus, and the two stimuli stand side by side.
- Remove: click **Remove plot** in its settings, or press `Delete`. Undo brings it back.

Right-click a plot for the same actions, and to zoom to it or step through the stimuli. If the plot is part of a selection, the actions apply to the whole selection.

## Download from a plot

Right-click a plot:

| Item | What you get |
| --- | --- |
| **Copy as image** | A picture on the clipboard, at twice the screen resolution. One plot at a time, and only in browsers that can copy images. |
| **Download plot** | The [figure export](/docs/export/figures/) with this plot chosen. In the plot's settings, the same is **Download as a figure**. |
| **Download data** | The [metric export](/docs/export/metric-data/), set to this plot's metrics, stimulus, participants, time range and AOIs. |
| **Download segments** | The [eye-movement export](/docs/export/segmented-data/), set to this plot's stimulus, participants and AOIs. The file holds whole recordings, not only the plot's time range. |

**Download data** is offered by plots of a metric. **Download segments** is offered by the Scarf Plot, Scanpath, Fixation Heatmap and Recurrence Plot. With several plots selected, only the figure can be downloaded.

To download every plot as figures, right-click the empty board and pick **Download all plots**. **Export** in the panel holds the same downloads for the whole study.

On the board, [comparable plots share one scale](/docs/visualizations/#shared-scales). Exported figures do not. To compare them, type the same range into each plot before you export.

## Save your work

GazePlotter does not save by itself, and the browser keeps nothing of your study. Unsaved work is gone when the tab closes. The browser asks before it closes, except for a demo study that you have never saved.

Press `Ctrl+S`. The first time, choose where to put the file. After that, `Ctrl+S` writes into the same file, and `Ctrl+Shift+S` saves a new file.

In Firefox and Safari, `Ctrl+S` opens **Export** instead. Click **Download** there.

The [.gazeplotter file](/docs/export/workspace/) holds the data, the plots and all your changes. Open it again with **Import**.

## Move around the board

- Pan: drag the empty board or scroll. `Shift` with the scroll wheel moves sideways. Dragging with the middle mouse button pans too, also over a plot. On a touch screen, drag with one or two fingers; one finger on a selected plot moves the plot instead.
- Zoom: `Ctrl` with the scroll wheel, pinch, or click the zoom level at the foot of the panel. Its menu holds **Zoom to fit**, **Zoom to selection** and **Zoom to 100%**. A double-click on the empty board also fits. 100% is the largest zoom.

**Zoom to fit** goes no smaller than about 67%, so that text stays readable. If the plots do not fit at 67%, the view shows their top left part. Zoom out by hand to see all of them.

The pictures in the Stimuli and AOI libraries pan and zoom the same way.

## On a phone

A window up to 768 pixels wide shows this layout.

- The study's name at the top is a button. It opens **Import**, **Export** and the libraries.
- **Add plot**, Undo, Redo and zoom are in a strip along the bottom.
- Tap a plot to select it, then tap **Edit plot settings**. The settings rise from the bottom; pull them down to close them.
- A library shows its list first. The button under the list, such as **Show who took part**, opens the data. Press and hold a row for its actions.
- A plot has no right-click menu and no buttons to duplicate, download or remove it. Do this in a wider window. Downloads are also in **Export**.

## How every library works

A library opens in the panel, and the data it describes shows in place of the board. Open it from **Data**, or with the edit button beside a setting of a plot. The plots follow every change.

A new name or color changes no numbers. A join does: joined items count as one. A selection changes the numbers only of the plots and exports that use it.

- Rename an item: click its row, and its page opens with the name in a field. `Enter` or a click elsewhere keeps the new name; `Esc` brings back the old one. A name that another item already has is refused, and the message offers **Join**.
- Other actions for one item: the links at the end of its page. A right-click on the row lists them too.
- **Actions** holds **Join several…**, **Rename several…**, **Sort A to Z** and **Sort Z to A**. Sorting reads numbers by value, so P2 comes before P10.
- Order: drag a row. Plots list the items in this order. Rows cannot be dragged while a search or a group narrows the list.
- Take a join apart: a joined item says how many names from your file it holds, such as *2 names*. Open it, click **Show** beside **Made from**, then **Make it its own** beside a name.
- Selections: the button above the list, such as **All 13 participants**, holds the saved selections and **New selection…**. A plot can then show only the items of a selection.

[Renaming several](/docs/workspace/participant-library/#rename-several-participants) and [selections](/docs/workspace/participant-library/#participant-selections) are described for participants and work the same in every library. Each library's page says when a join is refused.

Every change applies at once, a deletion too, without a question. Undo takes it back.

### Closing a library

The first line of the panel leads back: to the list, to the library you came from, or to the study. `Esc` goes back one step at a time:

1. out of a field;
2. out of a task, such as a join;
3. from an item's page to the list, and from a group to all items;
4. out of the library.

In a task where you have already picked or typed something, `Esc` only moves to **Cancel**, so that one key cannot throw the work away.

The browser's Back button, or the back gesture on a phone, closes the open library or dialog. It does not leave GazePlotter.

Closing a library ends an open task. Changes already made stay; picks not yet confirmed are lost.

A page that another library opened goes straight back to that library.

## Undo and redo

Undo takes back changes to plots and to the data, one step at a time.

- On the board: all changes made in the libraries since your last change on the board go back in one step. Redo brings them back.
- In a library: Undo takes back one library change at a time, in any library. If the change was made in another library, that library opens. Undo stops at your last change on the board.
- In a task, such as a join or a new selection, Undo is off. While you draw an AOI, Undo takes back the steps of the drawing.

Changes to one setting less than a second apart are one step. Loading a new study clears the history. Adding event files or a table to the open study is one step, which you can undo.

## Keyboard shortcuts

On a Mac, use `Cmd` for `Ctrl` and `Option` for `Alt`. Shortcuts for plots do not work while you type in a field or while a dialog is open.

| Shortcut | Action |
| --- | --- |
| `Ctrl+O` | Choose files to open |
| `Ctrl+S`, `Ctrl+Shift+S` | Save, save as a new file |
| `Ctrl+Z`, `Ctrl+Y` | Undo, redo (`Ctrl+Shift+Z` also redoes) |
| `Ctrl+A` | Select every plot |
| `Ctrl+D` | Duplicate the selected plots |
| `Ctrl+C` | Copy the selected plot as an image |
| `Ctrl+V` | Add a copied [table about the participants](/docs/workspace/participant-library/#add-a-table) |
| `Delete` or `Backspace` | Remove the selected plots |
| Arrow keys | Move the selected plots by one step of the grid |
| `Space` | Play or pause the Scanpath or Fixation Heatmap under the pointer |
| `Left`, `Right` on a focused play bar | Move by 100 ms, with `Shift` by 1000 ms |
| `Alt+Up`, `Alt+Down` | Previous, next stimulus: in the selected plots, or in the open library when no plot is selected |
| `Alt+Up`, `Alt+Down` on a focused row of a library | Move the row up, down |
| `Esc` | Close the settings and clear the selection; in a library, [one step back](#closing-a-library) |
| `Shift+1`, `Shift+2` | Zoom to fit, zoom to the selection |
| `Ctrl` with `+`, `-`, `0` | Zoom in, zoom out, 100% |
| `Up`, `Down`, `Home`, `End`, letters | On a closed dropdown: pick the previous, next, first, last or matching option |
| `Up`, `Down` | In an open menu or a library's list: previous, next row |
| Letters | In an open menu: go to the row that starts with them |
| `?` | Open this list in a new tab |
