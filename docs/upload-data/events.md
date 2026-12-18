# Event files: tasks, clicks and responses

An event file is a CSV file that adds events to your eye-tracking data. An event is a moment, such as a click, or lasts for a time, such as a task.

You can then draw the events under each participant's row in the [Scarf Plot](/docs/visualizations/scarf-plot/), [measure](/docs/metrics/events/) how often and how long they happened, and limit a plot or an export to [the time of an event](/docs/visualizations/#time-range).

Two formats bring events of their own, and you can add an event file to them too:

- [Tobii Pro Lab export](/docs/upload-data/tobii-pro-lab/#events): the `Event` column.
- [SMI BeGaze](/docs/upload-data/smi-begaze/#what-comes-in): mouse clicks, and in an export also key presses.

The `.xml`, `.aois` and `.json` files of SMI and Tobii hold AOIs (areas of interest), not events. See [SMI AOI files](/docs/upload-data/smi-begaze/#aoi-files) and [Tobii AOI files](/docs/upload-data/tobii-pro-lab/#aoi-files).

## Event files

Each row is one occurrence of an event, that is, one time it happened.

```csv
stimulus,participant,eventName,start,duration
Map,P01,Task 1,0,5000
Map,P01,Click,1200,0
Map,*,Sound,2000,0
```

| Column | Content | Unit |
| --- | --- | --- |
| `stimulus` | A stimulus of the study | none |
| `participant` | A participant of the study, or `*` for every participant | none |
| `eventName` | Name of the event. Rows with the same name are one event | none |
| `start` | When it began, from [time 0](/docs/methods/counting/#time-0-and-the-end-of-a-recording) of the participant on the stimulus | ms |
| `duration` | How long it lasted, 0 for a moment | ms |

- All five columns are needed, with exactly these names. Their order is free, and other columns are ignored.
- Separate the columns with commas or semicolons. Write decimals with a point: a row with a decimal comma in a number is skipped.
- Do not use quotation marks, and do not use the separator inside a name. Save the file as UTF-8.
- Upper and lower case do not matter in stimulus and participant names. A name that you changed in GazePlotter works as well as the one from your files.
- An empty `start` or `duration` counts as 0. A negative `start` is allowed: the event began before time 0. A row with a negative `duration` is skipped.
- `*` gives the event to every participant of the study, including those who never saw the stimulus. Event Comparison then counts these participants on that stimulus too.

Where time 0 lies depends on the [format of your recordings](/docs/methods/counting/#time-0-and-the-end-of-a-recording). In Pupil Cloud data, for example, it is the first fixation, not the start of the stimulus.

A participant the event file names, but without a row for an event, counts as 0 for that event in Event count, Event time and Event time share. A participant the file does not name has no value in them: their events were [not recorded](/docs/visualizations/event-comparison/#who-counts-as-0), as far as GazePlotter knows.

An event that starts after the end of the participant's recording on the stimulus is in no time range. The import says how many there are.

Events can also come from other devices, such as a period in which skin conductance (GSR) was above a threshold. Write their times in ms from the same time 0.

## Load event files

1. Click **Import**, then **Choose files**, and pick the event files together with the recordings. You can also drop all the files on the page while no library is open under **Data**.
2. Check under **Data** in the panel: **Events** lists your events.
3. Go on: pick an event at **Start** in a plot's [time range](/docs/visualizations/#time-range), or add an [Event Comparison](/docs/visualizations/event-comparison/).

On the [command line](/docs/advanced/headless/): `gazeplotter set study.gazeplotter recording.tsv events.csv`.

Change an event's name, color and order in the [event library](/docs/workspace/event-library/).

If your file has separate start and end events, such as *Task 1 start* and *Task 1 end*, [pair them](/docs/workspace/event-library/#pair-start-and-end-events) in the event library. GazePlotter pairs them by itself only for the intervals in a [Tobii Pro Lab export](/docs/upload-data/tobii-pro-lab/#events).

## Adding events to loaded data

To add events to a study that is open, import the event files on their own, with no recordings, pictures or videos in the same selection. GazePlotter asks **Add events to the loaded data?** and offers:

- **Add to loaded data** adds the events. AOI names, plots, selections, joins and metrics stay as they are. Undo takes the whole import back.
- **Open as a new dataset** replaces the open data with the [events alone](#event-only-datasets).
- **Cancel** changes nothing.

When the study already has events, the new rows replace the old ones for each participant, stimulus and event that the new file has rows for. This also holds for events that came with the recordings. So to correct a file, change it and import it again.

> P01 has *Click* at 1200 and 1300 ms. A new file holds one *Click* for P01, at 1200 ms. After the import, P01 has one *Click*. The clicks of P02 stay.

- Everything the new file has no row for stays. A file never deletes an event: to do that, delete the event in the [event library](/docs/workspace/event-library/).
- Event files picked together are one import. If two of them have rows for the same participant, stimulus and event, all these rows are kept.

## Event-only datasets

Event files also open on their own, without eye-tracking data. The stimuli and participants are then those named in the files.

- The board opens with an [Event Comparison](/docs/visualizations/event-comparison/), the only plot that needs no eye movements. Only the [event metrics](/docs/metrics/events/) have values.
- *Event time share* is empty until you set an **End** in the time range, because without gaze the recording has no end.
- A metric export has no rows. Use the [event export](/docs/export/event-data/).
- A participant without any row on a stimulus is left out there, not counted as 0.
- If every row has `*`, there is one participant, *Participant*.
- Recordings or event files that you import later replace this data. Load everything that belongs together at once.

## Messages

| Message | What to do |
| --- | --- |
| *... event rows matched nothing.* | Click **Copy details**. Compare the stimulus and participant names listed there with those under **Data**. |
| *... warnings in the event files.* | Click **Copy details**. It gives each skipped row and why, for example *Row 3: invalid start or duration, skipped*. Row 1 is the one with the column names. |
| *Nothing new in these files.* | These events are already in the data. |
| *Unknown file type*, or *No recording format reads ...* | One of the five columns is missing or misspelled, the names are in quotation marks, or the columns are separated by tabs. |
| *No valid event data found ...* | No row could be read. Check `stimulus`, `eventName`, `start` and `duration`. |

The [event export](/docs/export/event-data/) writes this format. To load its file again, export one CSV file with a point as the decimal separator.
