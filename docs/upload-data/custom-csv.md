# Open eye-tracking data from CSV files

Open data from any eye tracker in the browser from a CSV file in one of three layouts. Use a CSV file for software that has no page of its own, such as EyeLink, or for the output of your own script. EyeLink `.edf` and `.asc` files are not read.

| Your rows | Layout | What it holds |
| --- | --- | --- |
| One row per fixation, with its start and end | [Start and end](#start-and-end), the usual choice | fixations |
| One row per fixation, saccade or blink, with its start and length | [Start and duration](#start-and-duration) | all eye movements |
| One row per gaze sample (one measured gaze position), with the AOI (area of interest) it is on | [Time series](#time-series) | runs of rows on one AOI, not fixations |

GazePlotter does not detect fixations in CSV data. If you have raw gaze samples, detect the fixations in another program and load one row per fixation.

On this page: [load the file](#load-the-file), [shared rules](#shared-rules), [start and end](#start-and-end), [start and duration](#start-and-duration), [time series](#time-series), [what comes in](#what-comes-in), [messages](#messages).

## Load the file

1. Give the file the exact column names of one layout, and follow the [shared rules](#shared-rules).
2. Click **Import**, then **Choose files**, and pick all files of the study at once. One file can hold many participants, or each participant can have a file.
3. Check under **Data** in the panel: **Participants** and **Stimuli** list your names.
4. Compare the number of fixations of one participant with your file, for example in a [Stimulus Comparison](/docs/visualizations/stimulus-comparison/) with the metric Fixation count. Rows that GazePlotter cannot read are left out, mostly [without a message](#rows-that-are-left-out).
5. Go on: [attach the pictures](/docs/workspace/stimuli-library/#pictures-and-videos), [draw AOIs](/docs/workspace/aoi-library/#draw-aois), [add groups](/docs/workspace/participant-library/#add-a-table) or [add a plot](/docs/workspace/#add-a-plot).

Use one layout for all files of a study. Time 0 differs between the layouts, so the command line refuses a mix.

## Shared rules

- Times are in milliseconds (ms) in every layout. Decimals are allowed.
- Column names must match exactly, including upper and lower case. Only `X` and `Y` may also be written `x` and `y`. The columns may stand in any order, and other columns are ignored.
- Separate the columns with commas or semicolons. Tabs do not work. The time series layout needs commas.
- Write decimals with a point. A decimal comma works only when the columns are separated by semicolons.
- Write each number alone in its cell. `12ms`, `1 200` and `3.IX` (a decimal that a spreadsheet turned into a date) are not read.
- Do not separate thousands: `1.200` is read as 1.2.
- Do not put quotation marks around names or column names, and do not use the separator inside a name. In R, save with `write.csv(data, "study.csv", row.names = FALSE, quote = FALSE, na = "")`.
- Save the file as UTF-8 (in Excel: *CSV UTF-8*). Older encodings, such as Windows-1250, damage accented letters.
- Write each participant and stimulus the same way in every row, without spaces around the name. Otherwise one person can become two, such as *P01* and *p01 (2)*.

Every layout also has these columns:

| Column | Content | Unit | When empty |
| --- | --- | --- | --- |
| `AOI` | The AOI the gaze is on. Several names are separated by a vertical bar, as in the samples | none | the gaze is in No AOI |
| `X`, `Y` (optional) | Gaze position | pixels from the top left of the screen. For another unit or corner, [set **Gaze starts**](/docs/workspace/stimuli-library/#where-the-gaze-data-start) after loading | no position. A row with only one of the two numbers has none either |

- The `AOI` column is required, even when all its cells are empty.
- An AOI name means one AOI on all stimuli. To make one name two AOIs on two stimuli, see [Split](/docs/workspace/aoi-library/#split-move-and-delete).
- An AOI that appears in no row does not exist in the study, so it never counts as 0. To have it count as 0, [draw it](/docs/workspace/aoi-library/#draw-aois) in GazePlotter.
- Without `X` and `Y`, AOIs that you draw count no fixation, and there is no Scanpath and no Fixation Heatmap.
- If a participant saw a stimulus twice, give the second showing a stimulus name of its own. Otherwise the two showings are read as one recording.

### Rows that are left out

- A row without a readable time, participant or stimulus is left out without a message. The time columns are `From` and `To`, `timestamp` and `duration`, or `Time`, by layout.
- A row that ends before it starts is left out, and a note says how many: *1 segment skipped: end time before start time*.

In the start and end layout and the start and duration layout, rows that agree in participant, stimulus, start, end and type are one eye movement. It is on all the AOIs that these rows name.

## Start and end

Each row is one fixation, so this layout has no saccades and no blinks.

```csv
From;To;Participant;Stimulus;AOI;X;Y
0;240;P01;Map;;512;300
280;470;P01;Map;Legend;820;640
510;800;P01;Map;Legend|Title;760;90
```

| Column | Content | Unit |
| --- | --- | --- |
| `From` | Start of the fixation | ms |
| `To` | End of the fixation | ms |
| `Participant`, `Stimulus` | Names | none |
| `AOI`, `X`, `Y` | See [shared rules](#shared-rules) | |

Time 0 is the time 0 in your file. Write each participant's times on each stimulus from the moment that stimulus appeared. Otherwise Time to first fixation does not count from the stimulus.

## Start and duration

Each row is one eye movement of any type. The [eye-movement export](/docs/export/segmented-data/) writes this layout, so you can [edit an export and load it again](/docs/export/segmented-data/#edit-the-file-and-load-it-again).

```csv
stimulus,participant,timestamp,duration,eyemovementtype,AOI
Map,Anna,226.2,72,1,
Map,Anna,298.2,96,0,Legend
Map,Anna,394.2,28,1,
Map,Anna,422.2,88,0,Legend|Title
```

| Column | Content | Unit |
| --- | --- | --- |
| `stimulus`, `participant` | Names | none |
| `timestamp` | Start | ms |
| `duration` | Length | ms |
| `eyemovementtype` | See below | none |
| `AOI`, `X`, `Y` | See [shared rules](#shared-rules) | |

| `eyemovementtype` | Read as |
| --- | --- |
| `0`, or the word `fixation` in any case | Fixation |
| any other number written in digits, such as `1`, or an empty cell | Saccade |
| other text, such as `Blink` or `Unclassified` | a type of that name |

Time 0 is the `timestamp` of a participant's first row on a stimulus, whatever its value. In the sample the first row is at 226.2, so the fixation at 298.2 starts at 72 ms. Make the first row the one in which the stimulus appeared.

- Keep all rows of one participant on one stimulus together. Time starts at 0 again whenever the participant or stimulus changes from one row to the next.
- Sort these rows by time. A row earlier than the first one gets a time before 0, which a metric export leaves out.

## Time series

Each row is one gaze sample. Consecutive rows with the same `AOI`, `Participant` and `Stimulus` become one fixation, from the time of the first row to the time of the last. Fixation count and Fixation duration then describe these runs.

```csv
Time,Participant,Stimulus,AOI
1000,P01,Map,Legend
1020,P01,Map,Legend
1040,P01,Map,Legend
1060,P01,Map,
1080,P01,Map,
1100,P01,Map,Title
```

| Column | Content | Unit |
| --- | --- | --- |
| `Time` | Time of the row | ms |
| `Participant`, `Stimulus` | Names | none |
| `AOI`, `X`, `Y` | See [shared rules](#shared-rules) | |

The sample gives three fixations: 40 ms on *Legend*, 20 ms in No AOI and 0 ms on *Title*.

- A run of one row lasts 0 ms.
- The time between two runs is not counted. In the sample, the 20 ms from 1040 to 1060 belong to no fixation.
- Saccades are not detected: their rows join a run like any other row. So two fixations on one AOI become one, unless a row on another AOI or in No AOI lies between them.
- The position of a run is its first row with both `X` and `Y`, not the center of a fixation. For the [Scanpath](/docs/visualizations/scanpath/) and the [Fixation Heatmap](/docs/visualizations/fixation-heatmap/), use a layout with one row per fixation.

Time 0 is the participant's first row on the stimulus. Keep and sort the rows as in [Start and duration](#start-and-duration).

## What comes in

| Data | Start and end | Start and duration | Time series |
| --- | --- | --- | --- |
| Pictures and videos | no, [attach the files](/docs/workspace/stimuli-library/#pictures-and-videos) | no, attach the files | no, attach the files |
| Fixations | yes, one per row | yes, rows of type fixation | no, runs of rows on one AOI count as fixations |
| Saccades | no | yes | no |
| Blinks | no | yes, as a type of your name | no |
| Positions | if the file has `X` and `Y` | if the file has `X` and `Y` | if the file has `X` and `Y`, from the first row of a run |
| AOIs | names | names | names |
| Events | no, use an [event file](/docs/upload-data/events/#event-files) | no, use an event file | no, use an event file |
| Gaze samples | no | no | no |
| Time 0 | 0 in your file | the participant's first row on the stimulus | the participant's first row on the stimulus |
| Checked against | no other software | no other software | no other software |

How times count from time 0: [time 0 and the end of a recording](/docs/methods/counting/#time-0-and-the-end-of-a-recording). No layout brings gaze samples, so GazePlotter cannot [classify](/docs/workspace/classification/) eye movements with I-VT or I2MC in CSV data.

## Messages

| Message | What to do |
| --- | --- |
| *Unknown file type*, or *No recording format reads ...* when a study is open | A column is missing or spelled differently, or the columns of a time series are not separated by commas. |
| *Column ... not found in header* | Correct that name. If it looks right, remove quotation marks and spaces, and replace tabs with commas. |
| *No stimuli found* | No row could be read. Check the times, the participants and the stimuli. |
| *... segments skipped: end time before start time* | In those rows, `To` is smaller than `From` or `duration` is negative. In a time series, the rows are not sorted by time. |

To see which layout GazePlotter recognized, click **Import** and open **Current data**. **Format** says *CSV (segmented, From/To)*, *CSV (segmented, duration)* or *CSV (time series)*.
