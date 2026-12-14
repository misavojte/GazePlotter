# Event Data Export

The **Events…** export writes every event occurrence with its timing, per participant and stimulus, as CSV. The entry appears in the export menu only when the loaded dataset contains [event data](/docs/upload-data/events/).

## CSV format

| Column | Description |
| :--- | :--- |
| `stimulus` | Stimulus name |
| `participant` | Participant name |
| `eventName` | Event channel name |
| `start` | Occurrence start time in milliseconds |
| `duration` | Occurrence duration in milliseconds; `0` marks an instant event |

> **Round Trip**: A single-file export matches the [Custom CSV event format](/docs/upload-data/events/) and can be re-imported alongside its eye-tracking data.

## Steps

The dialog works as described in [Steps](/docs/export/#steps) and [Pick Lists](/docs/export/#pick-lists).

- **Stimuli**: the stimuli to include (all by default).
- **Participants**: the participants to include; your [participant selections](/docs/workspace/participant-library/#participant-selections) appear as chips.
- **Event channels**: the channels to include, by displayed name (all by default); your [event selections](/docs/workspace/event-library/) appear as chips. A plot's event selection never filters the export; this step does.
- **File**:
  - **Files**: **One CSV file**, or **One CSV file each, zipped**, one per participant and stimulus, named `<stimulus>_<participant>`, without the `stimulus` and `participant` columns.
  - **Delimiter** (comma or semicolon) and **Decimal separator** (dot or comma): start from those of your last CSV export, remembered in this browser; the step's answer names them when they are not comma and dot.
  - **Names**: **Displayed** uses your event names, with events joined into one counted as one, and includes events made by pairing start and end events (the on-screen result); **Imported** uses the original event names with no grouping and leaves out paired events. With **Imported**, every event whose displayed name is ticked is kept, so events joined under one name stay together. Events are managed in the [event library](/docs/workspace/event-library/).
- **Check and export**: where the dialog opens. It says what will be written, for example `The occurrences of 4 event channels on 3 stimuli and 12 participants go into one CSV file.`, then lists the file's columns.

## Exporting

1. Click **Export** in the header.
2. Under **Figures and data**, click **Events…**.
3. Read **Check and export**, and change any step whose answer you want to adjust.
4. Click **Export events**.
