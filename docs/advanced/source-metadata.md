# Import record: what was left out and why

The import record says which files a study was read from, how they were read, and what was left out. Click **Import** and open **Current data**. Recordings that were left out are listed below it, under **Not imported**.

On this page: [not imported](#not-imported), [notes after a load](#notes-after-a-load), [current data](#current-data), [when a load fails](#when-a-load-fails), [studies saved by 1.11 or earlier](#studies-saved-by-111-or-earlier).

| What was left out | Where you see it |
| --- | --- |
| A whole file or folder | The load stops, and the [error](#when-a-load-fails) says why |
| A recording whose start and end markers do not pair | [Not imported](#not-imported) |
| Recordings, pictures or screen recordings of a project that could not be used | A [note](#notes-after-a-load) with their number |
| A stimulus that begins before the one before it has ended | A note with its name |
| Rows whose start or end is not a number, or whose end is before the start | A note with their number. In CSV and Gazepoint files, rows without a readable time are left out [without a note](/docs/upload-data/custom-csv/#rows-that-are-left-out) |
| Events outside every stimulus, and event rows that match nothing | A note with their number |
| AOIs of an AOI file that could not be used | A message with their number |
| A picture or video that the browser cannot open | A message with its name |
| The end of a file, when the reading stopped early | Only a note in [Current data](#current-data), such as *read 3.8 GiB of 7.8 GiB in gaze.csv: the files were not read to their end* |

A recording that is left out gives no value in plots and exports, not a 0. An event that is left out is not counted, so Event count can be lower, or 0.

Columns and files that GazePlotter never reads give no note. The page of each [format](/docs/upload-data/) lists them under Not read.

## Not imported

**Not imported** appears only when recordings were left out. It concerns two kinds of stimuli in Tobii Pro Lab exports: [web pages](/docs/upload-data/tobii-pro-lab/#recordings-and-stimuli) and [snapshots](/docs/upload-data/tobii-pro-lab/#snapshots-and-frames). Each begins and ends with a marker in the `Event` column. When the two markers do not pair in a recording, GazePlotter cannot tell when the stimulus was shown, and leaves it out for that participant.

| Issue | What it means |
| --- | --- |
| *started but never ended* | The end marker is missing, for example because the recording stopped. |
| *an end occurred with no open start* | The start marker is missing. |
| *a new start occurred while one was still open* | Two starts follow each other without an end. |

Each row names the **Stimulus**, the **Participant**, the **Issue** and the time of the marker in seconds (**Marker at / s**). A snapshot is listed under the scene video of its recording.

To get the recording back, correct the markers in Pro Lab and export again. The list is saved with the study.

## Notes after a load

The notes on a file come in one message, such as *3 notes on this file*, and **Copy details** copies them all. Left-out recordings have their own message, *2 recordings not imported*. Its **Show why** opens the list above.

Notes on recordings that you load as a new study stay in [Current data](#current-data). Notes on event files, pictures, AOI files and saved studies are shown only in the message, so copy them when it appears. The exception is two notes on [older studies](#studies-saved-by-111-or-earlier), which stay in Current data.

These notes say something about your numbers:

| Note | What to do |
| --- | --- |
| *4 event(s) occurred outside any stimulus and were dropped* | Nothing, if they belong to breaks between stimuli. |
| *... held by a.csv and b.csv joined ...* | Two files have rows for the same participant and stimulus. Identical rows are kept once. If the note also says *rows that overlap in time but differ*, check that these are not two sessions of one participant. |
| *... event rows matched nothing.* | Click **Copy details** for the names. Compare the participant and stimulus names in the [event file](/docs/upload-data/events/) with those in the study. |
| *... is not in this file, so it is not shown.* | The saved study lacks a picture or video. [Attach it again](/docs/workspace/stimuli-library/#pictures-and-videos). |

Some facts are only in **Current data**, without a message:

- Names that differ only in capitals, or in spaces at the ends, count as one participant or stimulus: *Joined p01 into P01*.
- If p01 and P01 both have a recording of the same stimulus, they stay apart: *p01 and P01 both recorded Shelf, kept apart as p01 (2)*. The same happens to a second recording of one participant on the same stimulus.
- A stimulus shown twice in one recording is split in two, such as *Map (2)*.
- Events that last were made from [pairs of markers](/docs/upload-data/tobii-pro-lab/#events), or could not be made.

## Current data

The line **Current data** shows the name of the loaded file or folder. Open it to see every load that the study was made from, oldest first: the first recordings, then recordings, events or studies added later. When there are several, each has a title such as *Tobii Pro Lab, read 3 December 2026*.

| Row | Content |
| --- | --- |
| **Workspace** | The saved study you opened. What it was made from follows under **Original export**. |
| Files | Names and sizes. A folder is one line, such as *52 files, 151 MiB*. It counts only the files that were read; open it to see them. |
| **Format** | The format GazePlotter recognized |
| **Read** | The date, how long it took and the GazePlotter version |
| A question, such as **Tobii Pro Lab stimuli** | The answer you gave when loading |
| **Columns separated by**, **Rows separated by**, **Text encoding** | How a text file was read |
| **Note** | One row per note. A note also explains an answer that GazePlotter no longer offers |

For a methods section, you need **Format**, the answers and the version under **Read**. See [what to report](/docs/guide/paper/#what-to-report).

The record is saved in the `.gazeplotter` file. It includes the browser that read the data: see [what a saved file holds](/docs/about/privacy/#what-a-saved-file-holds).

### AOIs that share fixations

**AOIs that share fixations** appears below the loads when one fixation counts on two AOIs, such as *On Shelf 3, Logo and Price share 6 fixations.* Nothing was left out. Plots that need one AOI per fixation [are not computed](/docs/metrics/#metrics-that-are-not-computed) for these stimuli. The list changes when you change the AOIs.

## When a load fails

A study that was open stays as it was, and a message names the error. If nothing was open, you see *The data could not be loaded* with **Choose other files**, and after a failed download also **Try again**.

**Copy details** copies the message, the error ID, the GazePlotter version, the browser and technical details. Paste them into a [problem report](/docs/#report-a-problem).

## Studies saved by 1.11 or earlier

A study saved by GazePlotter 1.11 or earlier is counted by the rules of 2.0. What can change:

- Plots that need one AOI per fixation are not computed where AOIs share a fixation. In those versions, the fixation was counted twice, or left out of the recurrence metrics. A message says so each time you open the file, until you save it in 2.0.
- Fixations off the picture or video count as [Outside the stimulus](/docs/methods/counting/#no-aoi-and-outside-the-stimulus), no longer as No AOI. A note in **Current data** gives their number and the stimuli: *Counts changed: ...*
- For AOIs on a video that came as names in the file, it is not known when they were on screen. A note in **Current data** names the videos: *Not known: ...*

No message appears for the two notes in **Current data**, so open it once after loading an old study. They stay when you save the study in 2.0.

Data first read before 1.7.0 has no record of its original export.
