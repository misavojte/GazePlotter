# Export eye-tracking events to CSV

The event export is a CSV table with one row per occurrence of an event, such as a click, a response or a task: who, on which stimulus, when it started and how long it lasted. Open it with **Export**, **Events…**. The entry is listed only if the study has [events](/docs/upload-data/events/).

For counts and times of events per participant, use the event metrics in the [metric export](/docs/export/metric-data/) instead.

## The file

A made-up example:

```csv
stimulus,participant,eventName,start,duration
Poster,P01,Task,120.5,4300
Poster,P01,Click,2610,0
```

| Column | Content | Unit |
| --- | --- | --- |
| `stimulus` | Name of the stimulus | |
| `participant` | Name of the participant | |
| `eventName` | Name of the event | |
| `start` | Start of the occurrence, from [time 0](/docs/methods/counting/#time-0-and-the-end-of-a-recording) | ms |
| `duration` | Length of the occurrence. 0 is an instant, such as a click. | ms |

- The rows are sorted by stimulus, participant and start. Stimuli and participants follow their order in the libraries.
- No cell is empty.
- Events are written as they are in the study. A start can be negative, or later than the last eye movement. The [metric export](/docs/methods/counting/#fixations-at-the-edge-of-a-time-range), by contrast, cuts events at the edges of the recording.

## The dialog

The dialog opens at **Check and export**. [Steps and lists](/docs/export/#steps) work as in every export.

- **Stimuli**, **Participants**: all by default.
- **Events**: all by default, by the names shown in GazePlotter. The events chosen in a plot have no effect here.
- **File**:
  - **Files**:
    - *One CSV file* (default): `<study>-EventData.csv`.
    - *One CSV file each, zipped*: one file per participant and stimulus, named `<stimulus>_<participant>_<study>-EventData.csv`. These files have no `stimulus` and `participant` columns.
  - **Delimiter**, **Decimal separator**: see [CSV settings](/docs/export/#csv-settings).
  - **Names**:
    - *Displayed (joined, renamed)* (default): the names shown in GazePlotter. Joined events have one name. Events you made by [pairing a start and an end](/docs/workspace/event-library/#pair-start-and-end-events) are included.
    - *Imported (as in the file)*: the names in your file. Joined events are separate again, and all events behind a ticked name are kept. Paired events are left out.

Click **Export events**.

## Load the file again

GazePlotter can read the export in one file as an [event file](/docs/upload-data/events/#event-files). Load it together with the eye-tracking data, or add it to a study that is already open.

- Export it with a decimal dot. In an event file with a decimal comma, the rows with a decimal number are skipped.
- The stimulus and participant names must be those of the study you add it to.
- No name may contain the delimiter. The export puts such a name in quotation marks, which the import does not read.
- The files of *One CSV file each, zipped* cannot be loaded, because they do not say whose events they hold.
