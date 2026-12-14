# Event data

GazePlotter supports the upload of event data files that add time-based information layers to scarf plots. Events are instants or things that last, for example task markers, responses or clicks, and are rendered as colored lines beneath each participant's gaze sequence.

AOI files from SMI BeGaze and Tobii Pro Lab are no longer event data: they come in as AOI outlines. See [SMI BeGaze AOI files](/docs/upload-data/smi-begaze#aoi-files) and [Tobii Pro Lab AOI files](/docs/upload-data/tobii-pro-lab#aoi-files).

## Supported sources

- **Custom CSV**: GazePlotter's own event format, with stimulus and participant names in each row. See [Custom CSV event format](#custom-csv-event-format) below. GazePlotter's own [Event Data export](/docs/export/event-data/) produces this format, so a single-file event export can be re-imported alongside its eye-tracking data.
- **Events inside eye-tracking files**: such as Tobii's Event column or SMI BeGaze's click and keyboard rows, read with the data.

## Uploading event files

Event files carry their own stimulus and participant names, so they can be uploaded with the eye-tracking data or on their own; see [Event-only datasets](#event-only-datasets) below.

1. Click **Import** in the workspace header.
2. Click **Choose files** and select your eye-tracking data files and your event files, or drop them on the dialog.

### Adding events to loaded data

With eye-tracking data already loaded, you can import event files on their own (**Import**, `Ctrl+O`, or a drop) without replacing the data. GazePlotter asks **Add events to the loaded data?** and says how many of the files match the loaded stimuli, naming those that do not:

- **Add to loaded data** adds the events to the current dataset. AOI names, plots, selections, joins and the metric library stay as they are. Rows are matched to stimuli and participants by name; rows that match none are skipped and reported. A channel with the same name as an existing one joins it. For each recording and channel, the newest import that has events for it wins: its events replace the ones loaded before, so adding the same file again changes nothing and a corrected export replaces exactly what it corrects. A file never deletes events: recordings and channels it has no events for keep theirs. To take events away, use **Delete…** on the channel in the [Event Library](/docs/workspace/event-library/#deleting-an-imported-channel), or **Undo** the import. A file with nothing new is refused ("Nothing new in these files."). The whole import is one step: **Undo** removes it, and **Save** keeps it in the workspace.
- **Open as a new dataset** replaces the loaded data with an [event-only dataset](#event-only-datasets).
- **Cancel** leaves everything as it was.

Rows that match no loaded stimulus or participant, and warnings about the files, are counted in a short message ("3 event rows matched nothing."); its **Copy details** puts the full list on the clipboard.

Started from a Prepare library, this question opens over the library, which is there as you left it when it closes.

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

Custom CSV event files are self-describing: they contain stimulus and participant information directly. Rows referencing unrecognized stimulus or participant names are skipped with a warning.

Custom CSV event files can be uploaded together with SMI or Tobii event files in the same file selection. All sources are merged before being applied.

## Event-only datasets

A file selection containing only Custom CSV event files loads as an event-only dataset (with eye-tracking data loaded, choose **Open as a new dataset**): stimuli and participants are taken from the CSV rows themselves. Since such a dataset carries no gaze recording, gaze analysis stays hidden; the workspace opens with an [Event Comparison](/docs/visualizations/event-comparison/) plot and the metric library offers the [event metrics](/docs/metrics/events/). XML and JSON event files cannot stand alone, as they rely on already-loaded stimuli for mapping.

## After uploading

Event channels appear as colored lines in the scarf plot beneath each participant's gaze row. To modify event channel names, colors, ordering, or visibility, use **Edit events & selections** in the scarf plot settings. See [Event Library](/docs/workspace/event-library/) for details.

Files added together are one import: when two of them give a recording the same channel, the events of both count. Between imports, the newest one wins for each recording and channel, as described in [Adding events to loaded data](#adding-events-to-loaded-data).

To pair start and end events into events that last, see [Pair start and end events](/docs/workspace/event-library/#pair-start-and-end-events). Pairing follows one rule: each start pairs with the first end after it, and a second start before that end, an end with no start before it, and a start never ended are skipped and counted.

Some formats name their start and end markers, and the import pairs them for you by the same rule: a Tobii Pro Lab export's `<name> IntervalStart` and `<name> IntervalEnd` events become the lasting event `<name>` (see [Stimulus parsing](/docs/upload-data/tobii-pro-lab/#stimulus-parsing)). It is the same as one made in the Event Library, and the markers stay as they are.
