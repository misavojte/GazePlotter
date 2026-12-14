# Segmented Data Export

Segmented Data Export writes raw, row-level gaze segments as CSV for spreadsheets or custom scripts (Python, R). The layout matches the [Segmented Duration CSV](/docs/upload-data/custom-csv/#format-3-segmented-duration-csv) import format, so you can export, edit, and re-upload (see [Segmented Data workflows](/docs/advanced/segmented-data-workflows/)).

## CSV structure

| Column | Description |
| :--- | :--- |
| `stimulus` | Stimulus name |
| `participant` | Participant name |
| `timestamp` | Segment start time |
| `duration` | Segment duration |
| `eyemovementtype` | Eye-movement type name (e.g. Fixation, Saccade), displayed or imported per **Names** |
| `AOI` | AOI name(s); several are joined by a pipe, as the import expects |
| `x`, `y` | Segment coordinate, when spatial data is available; empty for segments without coordinates |
| `classifiedby` | Who classified the recording's eye movements: *Tobii Pro Lab* (or the software that made the files; *The file* when the format does not say, as for a generic CSV), *GazePlotter I-VT* or *GazePlotter I2MC*; see [Classifying eye movements](/docs/workspace/classification/) |

## Steps

The dialog works as described in [Steps](/docs/export/#steps) and [Pick Lists](/docs/export/#pick-lists).

- **Stimuli**: the stimuli to include (all by default).
- **Participants**: the participants to include; your [participant selections](/docs/workspace/participant-library/#participant-selections) appear as chips.
- **Eye-movement types**: the categories to include, such as fixations, saccades, and unclassified (all by default); a renamed type shows its original name as its second line. Your [eye-movement type selections](/docs/workspace/eye-movement-type-library/) appear as chips, such as the ready-made *Just fixations*.
- **AOIs**: present only when the chosen stimuli have AOIs; ticks the AOIs the `AOI` column may name (all by default), listing only the AOIs of the chosen stimuli, with your [AOI selections](/docs/workspace/aoi-library/) as chips. Every segment stays in the file; unticked AOIs are only left out of the column, so a segment on them alone reads as no AOI, as in a plot using that selection. With **Imported** names, every original AOI behind a ticked displayed name is kept.
- **File**:
  - **Files**: **One CSV file**, or **One CSV file each, zipped**, one per participant and stimulus, named `<stimulus>_<participant>`, without the `stimulus` and `participant` columns.
  - **Delimiter** (comma or semicolon) and **Decimal separator** (dot or comma): start from those of your last CSV export, remembered in this browser; the step's answer names them when they are not comma and dot.
  - **Names**: **Displayed** uses your names for stimuli, participants, eye-movement types and AOIs, and the `AOI` column holds the AOIs as GazePlotter counts them, AOIs joined under one name as one and AOIs counted by outlines drawn in Prepare included. **Imported** uses the names in your file, and the `AOI` column lists only the AOI labels your file gave the segment (drawn outlines are not listed).
- **Check and export**: where the dialog opens. It says what will be written, for example `The segments of 3 eye-movement types on 2 stimuli and 12 participants go into one CSV file.`, then lists the file's columns.

## Exporting

1. Click **Export** in the header.
2. Under **Figures and data**, click **Eye movements…**.
3. Read **Check and export**, and change any step whose answer you want to adjust.
4. Click **Export Segments**.

**Download segments** in the pane of a Scarf Plot, Fixation Heatmap, Scanpath or Recurrence Plot opens the same dialog preset to that plot's stimulus, participants and, where it has one, AOI selection. The file holds whole recordings: a plot's time range is not applied.
