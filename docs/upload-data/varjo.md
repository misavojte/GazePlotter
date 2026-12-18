# Open Varjo eye-tracking data

Open eye-tracking data from a Varjo headset in the browser from a CSV file that names the object looked at in each row.

GazePlotter needs a file with the columns `Time` and `Actor Label`, written by the application that shows your scene. The log that Varjo Base writes itself is not read: its [columns](https://developer.varjo.com/docs/get-started/gaze-data-collection), such as `gaze_forward_x`, say where the gaze points, not which object is there.

The file holds no fixations. Each run of rows on one object becomes one fixation, so Fixation count, Fixation duration, transitions and recurrence metrics describe looks at objects, not fixations.

If your application writes other columns, save them as a [time series CSV](/docs/upload-data/custom-csv/#time-series), with the time in ms and the object in the column `AOI`. That layout also takes several scenes, and it counts gaze on no object as No AOI.

## The file

```csv
Time;Actor Label
2022:11:11:15:50:18:000;
2022:11:11:15:50:18:020;Dashboard
2022:11:11:15:50:18:030;Dashboard
2022:11:11:15:50:18:040;Dashboard
2022:11:11:15:50:18:050;Dashboard
2022:11:11:15:50:18:060;Mirror
2022:11:11:15:50:18:070;Road
2022:11:11:15:50:18:080;Road
```

| Column | Content | Unit |
| --- | --- | --- |
| `Time` | Date and time as `year:month:day:hour:minute:second:millisecond` | ms in the last part: `:30` is 30 ms |
| `Actor Label` | The object looked at. Empty when there is none | none |

The columns are separated by semicolons. Other columns are not read.

The sample gives three fixations: *Dashboard* from 20 to 50 ms, *Mirror* for 0 ms and *Road* for 10 ms.

- A run lasts from its first row to its last, so a run of one row lasts 0 ms.
- The time between two runs is not counted.
- A row without a label ends the run. It gives no fixation, not even one in No AOI. Relative dwell time is therefore a share of the time on labeled objects, not of the recording.
- The recording ends with the last labeled row.
- A row with an empty `Time` is left out without a message. A row with a time in another form is left out and counted in a note.

## Load the files

1. Name each file after its participant, such as `P01.csv`. The participant's name is the file name up to its first dot, so two files named `gaze.csv` become one participant, *gaze*.
2. Click **Import**, then **Choose files**, and pick the files of all participants at once.
3. Check under **Data** in the panel: **Participants** has one name per file, **Stimuli** has the one stimulus *VarjoScene*, and **Areas of Interest** (AOIs) lists your objects.
4. Go on: [add groups](/docs/workspace/participant-library/#add-a-table) or [add a plot](/docs/workspace/#add-a-plot), such as a [Scarf Plot](/docs/visualizations/scarf-plot/).

## What comes in

| Data | From the file |
| --- | --- |
| Pictures and videos | no, [attach a video](/docs/workspace/stimuli-library/#pictures-and-videos) to *VarjoScene* |
| Fixations | no. Runs on one object count as fixations |
| Saccades | no |
| Blinks | no |
| Positions | no. There is no Scanpath and no Fixation Heatmap, and an AOI that you draw counts no fixation |
| AOIs | the names in `Actor Label`, one per run. An object that nobody looked at is missing |
| Events | no, use an [event file](/docs/upload-data/events/#event-files) with the stimulus *VarjoScene* |
| Gaze samples | no |
| Time 0 | the first row with a readable time, with or without a label |
| Checked against | nothing: the import was not compared with other software |

All files go to one stimulus. To compare scenes, use the [time series CSV](/docs/upload-data/custom-csv/#time-series) and its column `Stimulus`.

How times count from time 0: [time 0 and the end of a recording](/docs/methods/counting/#time-0-and-the-end-of-a-recording).

## Messages

| Message | What to do |
| --- | --- |
| *Unknown file type*, or *No recording format reads ...* when a study is open | The column `Time` or `Actor Label` is missing. A log of Varjo Base has neither. |
| *Column Time not found in header* | Separate the columns with semicolons. |
| *... rows skipped: Time is not in yyyy:MM:dd:HH:mm:ss:SSS format* | The other rows are loaded. Write the time in that form. |
| *... cell held by ... and ... joined* | Two files have the same name. Rename them after their participants. |
