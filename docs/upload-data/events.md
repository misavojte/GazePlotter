# Event data

GazePlotter supports the upload of event data files that add time-based information layers to scarf plots. Event channels represent temporal intervals, for example dynamic AOI visibility periods, and are rendered as colored lines beneath each participant's gaze sequence.

## Supported sources

Event data can be exported from the following eye-tracking platforms:

- **[SMI BeGaze](/docs/upload-data/smi-begaze/)**: XML export from the AOI Editor
- **[Tobii Pro Lab](/docs/upload-data/tobii-pro-lab/)**: JSON export from the AOI tab

Additionally, GazePlotter accepts a **Custom CSV** format for manual event definitions. See [Custom CSV event format](#custom-csv-event-format) below. GazePlotter's own [Event Data export](/docs/export/event-data/) produces this format, so a single-file event export can be re-imported alongside its eye-tracking data.

### Exporting from SMI BeGaze

1. Open **AOI Editor** in the SMI BeGaze software.
2. Click **Save** to export the AOI visibility data as an `.xml` file.

### Exporting from Tobii Pro Lab

1. Open the **AOI** tab in Tobii Pro Lab.
2. Click **Export** to export the AOI data as a `.json` file.

## Uploading event files

XML and JSON event files must be uploaded together with eye-tracking data files in the same file selection: they are mapped onto the loaded stimuli and participants. Custom CSV event files carry their own stimulus and participant names, so they can also be uploaded on their own; see [Event-only datasets](#event-only-datasets) below.

1. Click **Import** in the workspace header.
2. In the file picker, select both your eye-tracking data files and your event files.
3. Click **Open** to start the upload.

GazePlotter automatically separates event files from eye-tracking data:

- All `.xml` files are classified as event files (SMI BeGaze format).
- `.json` files are classified as event files when they match the Tobii AOI format and either several files are selected or eye-tracking data is already loaded. Otherwise a single `.json` file is treated as a workspace import.

After the eye-tracking data is parsed and loaded, the **Map Event Files** modal appears automatically.

### Adding events to loaded data

With eye-tracking data already loaded, you can import event files on their own (**Import**, `Ctrl+O`, or a drop) without replacing the data. GazePlotter asks **Add events to the loaded data?** and says how many of the files match the loaded stimuli, naming those that do not:

- **Add to loaded data** adds the events to the current dataset. AOI names, plots, selections, merges and the metric library stay as they are. Custom CSV rows are matched to stimuli and participants by name; rows that match none are skipped and reported. XML and JSON files are assigned in the **Map Event Files** modal. A channel with the same name as an existing one joins it. The whole import is one step: **Undo** removes it, and **Save** keeps it in the workspace.
- **Open as a new dataset** (only for Custom CSV files) replaces the loaded data with an [event-only dataset](#event-only-datasets).
- **Cancel** leaves everything as it was.

With data loaded, a single `.json` file is read before it is opened: Tobii AOI event data is offered for adding, and anything else opens as a workspace. A selection that also holds eye-tracking data replaces the loaded data, as described above.

## Mapping event files

The **Map Event Files** modal assigns each detected event file to a stimulus and participant scope.

For each event file, select:

- **Stimulus**: the stimulus the event file belongs to.
- **Participant**: one of:
  - **Skip this file** (default): the file is not imported.
  - **All participants**: apply the event data to every participant.
  - A specific participant name: apply only to that participant.

> **Note**: When any file is set to **All participants**, individual participant options are hidden for other files targeting the same stimulus.

Click **Load events** to process the mapping. The event channels are immediately added to the scarf plot for the assigned stimulus.

## Custom CSV event format

You can define event channels manually using a CSV file with the following required columns:

| Column | Type | Description |
| :--- | :--- | :--- |
| `stimulus` | string | Must match a stimulus name in the loaded data |
| `participant` | string | Must match a participant name, or `*` to apply to all participants |
| `eventName` | string | Event channel name |
| `start` | number | Start time in milliseconds |
| `duration` | number | Duration in milliseconds (use `0` for instant events) |

Example:

```
stimulus,participant,eventName,start,duration
Image1,P01,AOI_Face,0,500
Image1,P01,AOI_Face,1200,300
Image1,*,Marker,2000,0
```

The delimiter is auto-detected (`,` or `;`). Columns can appear in any order.

Events need not come from the eye tracker. Moments found in another signal, such as galvanic skin response crossing a threshold or a change in heart rate variability (HRV), can be saved from your physiology software as rows of this file (an instant event has duration `0`; a period above the threshold has its length). The [Time range](/docs/visualizations/aoi-comparison#time-range) of a plot or an export can then start or end at them.

Custom CSV event files are self-describing. They contain stimulus and participant information directly, so the **Map Event Files** modal does not appear for them. Rows referencing unrecognized stimulus or participant names are skipped with a warning.

Custom CSV event files can be uploaded together with SMI or Tobii event files in the same file selection. All sources are merged before being applied.

## Event-only datasets

A file selection containing only Custom CSV event files loads as an event-only dataset (with eye-tracking data loaded, choose **Open as a new dataset**): stimuli and participants are taken from the CSV rows themselves. Since such a dataset carries no gaze recording, gaze analysis stays hidden; the workspace opens with an [Event Comparison](/docs/visualizations/event-comparison/) plot and the metric library offers the [event metrics](/docs/metrics/events/). XML and JSON event files cannot stand alone, as they rely on already-loaded stimuli for mapping.

## After uploading

Event channels appear as colored lines in the scarf plot beneath each participant's gaze row. To modify event channel names, colors, ordering, or visibility, use **Edit events & selections** in the scarf plot settings. See [Event Library](/docs/workspace/event-library/) for details.

> **Note**: When multiple event files target the same stimulus, channels with the same name are merged. Their event buffers are concatenated per participant rather than overwritten.
