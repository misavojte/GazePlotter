# Import

**Import** in the header loads data and says where the loaded data came from. Everything is read in your browser; nothing is uploaded.

## Loading data

- **Drop files** on the dialog, or anywhere on the workspace, or use **Choose files**. What happens depends on the files:
  - Eye-tracking exports and saved workspaces replace the current data, asking first when you have unsaved changes.
  - Event files on their own are offered to add to the loaded data, or to open as new data.
  - A [table about the participants](/docs/workspace/participant-library#add-a-table) on its own, with a study loaded, opens in the Participant Library.
  - Images and videos attach to the stimuli they match.
- **From a link**: paste the web address of an export or a `.gazeplotter` workspace and choose **Open**. The site must allow other sites to load its files (CORS); if it does not, download the file and drop it instead.
- **Examples**: studies the site offers, such as the demo study. Opening one, or a link, asks first when you have unsaved changes.

Each load closes the dialog and shows its progress on the workspace. A failed download over loaded data leaves that data as it was.

## Current data

Once data is loaded, the dialog shows a folded line, **Current data**, with the name of the loaded file or folder. Opened, it lists every read the study was made from, oldest first: the original eye-tracking export, recordings or events added later, and each workspace combined into it.

- **Workspace**: when the data was opened from a saved workspace, its file comes first, and the original export follows under **Original export**.
- With several reads, each is titled by its format and date, such as *Tobii Pro Lab, read 3 December 2026*.
- Under each read: the files it read, with their sizes. A BeGaze or Tobii Pro Lab folder is read in part: its event files, indexes and gaze data. Videos are kept in the workspace and opened when shown; pictures, webcam recordings and other files are not read. A folder is one line, such as *BEGAZE_URBANPLANNER, 52 files, 151 MiB*, which opens to the files read from it. Then
  - **Format**;
  - **Read**: when it was read, how long it took, and the GazePlotter version;
  - the answer to the format's question, under the question's title (for example where Tobii Pro Lab stimuli come from);
    - a **Note** after an answer the format no longer offers, saying what it did and what a new import gives instead (for example a Tobii Pro Lab study whose stimuli GazePlotter 1.x made from `IntervalStart` and `IntervalEnd` events: the note says that a new import lists them under Events as events that last, usable as a time range). The note is worked out when the fold opens and is not saved;
  - **Columns separated by**, **Rows separated by** and **Text encoding**;
  - a **Note** for each note of the read;
  - a **Note** when the read stopped before the end of its files, such as *read 3.8 GiB of 7.8 GiB in gaze.csv: the files were not read to their end*. It is worked out when the fold opens and is not saved.
- **AOIs that share fixations**: for each stimulus where two or more AOIs count the same fixations, which AOIs and how many fixations, such as *On Shelf 3, Logo and Price share 6 fixations.* Plots that need one AOI per fixation stop on these stimuli (see [Metrics that are not computed](/docs/metrics#metrics-that-are-not-computed)). The list is worked out from the current AOIs each time the fold opens and is not saved.

Data first read before GazePlotter 1.7.0 has no record of its original export.

The record of the reads is saved in the workspace file, so it travels with the study.

## Not imported

Shown only when part of the data was left out. **Not imported** with the count heads a table of each recording (a participant on a stimulus) whose start and end markers did not pair, such as a Tobii web page or snapshot frame: **Stimulus**, **Participant**, **Issue** and the time of the marker, in seconds. A snapshot frame's rows sit under the scene recording they come from, the scene's stimulus heading them, so a frame never reads as a stimulus of its own. The scene is found from the frame's start marker (`Shelf A IntervalStart`), which stays an event on the participant's scene recording; with that event deleted, the frame's row stands on its own. Their gaze data is not part of the dataset. The same list shows after opening a saved workspace that left recordings out.

## Notes after a load

All notes from one load arrive in a single message, such as *3 notes on this file*. They can be import warnings, the note about an older workspace, or pictures and videos missing from the file. **Copy details** puts every note on the clipboard. Recordings left out show *N recordings not imported* with **Show why**, which opens Import at the table above. Other warnings with a long list, such as event rows that matched nothing or files the browser cannot open, also carry **Copy details**.

A workspace saved by GazePlotter 1.11 or earlier notes what 2.0 counts differently in it:

- where AOIs share a fixation, plots that need one AOI per fixation now stop instead of counting the fixation twice (or, for AOI recurrence metrics, leaving it out);
- fixations off the picture or video now count as [Outside the stimulus](/docs/workspace/aoi-library#no-aoi-outside-the-stimulus-and-no-gaze-position), no longer as No AOI, with their number and the stimuli concerned;
- on videos with AOIs counted by the marks in your file, when those AOIs were on screen is not known, since the file has no record of it.

The note is not saved: it shows each time such a file is opened, until the workspace is saved again in 2.0.

## When something fails

Errors show a **Copy details** action: it puts the message, the error ID, the GazePlotter version, the browser and the technical detail on the clipboard, ready to paste into a [problem report](/docs/#report-a-problem).
