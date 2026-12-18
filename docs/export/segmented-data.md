# Export fixations and saccades to CSV

The eye-movement export is a CSV table with one row per fixation, saccade or other eye movement: its start, length, type, position and the Areas of Interest (AOIs) it was on. Open it with **Export**, **Eye movements…**.

For totals and means per participant, such as dwell time, use the [metric export](/docs/export/metric-data/) instead. Gaze samples, the single measured gaze positions, are not exported as CSV. They can be [read from the `.gazeplotter` file](/docs/advanced/sample-format/).

## The file

A made-up example:

```csv
stimulus,participant,timestamp,duration,eyemovementtype,AOI,x,y,classifiedby
Poster,Anna,0,96,Fixation,Logo|Text,410,92.5,Tobii Pro Lab
Poster,Anna,96,28,Saccade,,,,Tobii Pro Lab
Poster,Anna,124,88,Fixation,,655,90.5,Tobii Pro Lab
```

| Column | Content | Unit | Empty when |
| --- | --- | --- | --- |
| `stimulus` | Name of the stimulus | | never |
| `participant` | Name of the participant | | never |
| `timestamp` | Start of the eye movement, from [time 0](/docs/methods/counting/#time-0-and-the-end-of-a-recording) | ms | never |
| `duration` | Length of the eye movement | ms | never |
| `eyemovementtype` | Type of the eye movement, such as `Fixation` or `Saccade` | | never |
| `AOI` | The AOIs the eye movement was on, separated by a vertical bar | | it was on no AOI |
| `x`, `y` | Gaze position, from the top left corner [of the screen or the picture](#gaze-positions) | pixels | the eye movement has no position |
| `classifiedby` | What made the eye movements of the recording, as in the [metric export](/docs/export/metric-data/#columns) | | never |

- The rows follow the order of the stimuli and participants in the libraries, then time.
- An eye movement that was on an AOI for only part of its time lists that AOI too. The file does not say for how long.
- An empty `AOI` cell does not tell No AOI from Outside the stimulus.
- The file always covers whole recordings. A time range cannot be set.

### Gaze positions

- The columns `x` and `y` are in the file only if the study has gaze positions.
- They count from the top left corner of the screen. If the eye tracker's software had already mapped the gaze onto a picture, they count from the top left corner of that picture.
- [Where on the screen the picture was shown](/docs/workspace/stimuli-library/#where-a-picture-was-shown) is not taken into account. Convert the positions yourself if the picture was not shown in the corner of the screen, or was shown larger or smaller than its own size.
- Your file may give positions in another unit, such as shares of the screen. The export writes them in pixels only when GazePlotter knows the screen size and [where the gaze data start](/docs/workspace/stimuli-library/#where-the-gaze-data-start).

## The dialog

The dialog opens at **Check and export**. [Steps and lists](/docs/export/#steps) work as in every export.

- **Stimuli**, **Participants**: all by default.
- **Eye-movement types**: all by default. For fixations only, click *Just fixations*. A renamed type is written under its new name.
- **AOIs**, if the chosen stimuli have AOIs: the AOIs that the `AOI` column may name, all by default. Unticking an AOI removes its name from the column. It removes no rows.
- **File**:
  - **Files**:
    - *One CSV file* (default): `<study>-SegmentedData.csv`.
    - *One CSV file each, zipped*: one file per participant and stimulus, named `<stimulus>_<participant>_<study>-SegmentedData.csv`. These files have no `stimulus` and `participant` columns.
  - **Delimiter**, **Decimal separator**: see [CSV settings](/docs/export/#csv-settings).
  - **Names**:
    - *Displayed (joined, renamed)* (default): the names shown in GazePlotter. Joined items have one name. AOIs drawn as outlines are included.
    - *Imported (as in the file)*: the names in your file. The `AOI` column lists only AOIs that came from the file, not AOIs drawn as outlines. If you joined several AOIs, a ticked AOI is written under each of its old names.

Click **Export Segments**.

**Download segments** opens the same dialog from a plot: right-click a Scarf Plot, Scanpath, Fixation Heatmap or Recurrence Plot. The plot's stimulus, participants and AOIs are set. The plot's time range is not used.

## Edit the file and load it again

GazePlotter can open the export in one file as a [CSV with start and duration](/docs/upload-data/custom-csv/#start-and-duration). Before you load it, you can edit it in a spreadsheet or text editor:

- To cut the start of a recording, such as a calibration, delete its first rows.
- To split a recording into phases, give the rows of each phase its own name in `stimulus`, such as `Shop choose` and `Shop pay`. Each name becomes a stimulus with its own time 0.

Before you load the file, check that:

- the rows of one participant on one stimulus stand together, in order of time;
- every row has a name in `stimulus` and `participant`;
- the times in `timestamp` are unchanged. GazePlotter subtracts the start itself;
- no name contains the delimiter. The export puts such a name in quotation marks, which the import does not read, and the row is lost without a message.

What changes in the new study:

- Time 0 moves to the first row left for each participant and stimulus. Events exported separately then no longer fit. If you export only fixations, time 0 becomes the first fixation.
- The new study has only what is in the table. Pictures, AOI outlines, events, gaze samples, variables, selections and plots are lost, and `classifiedby` is not read. Keep the `.gazeplotter` file.
- An AOI in the table counts for the whole eye movement. Under an outline that moved on a video, dwell time can therefore become longer than before.
