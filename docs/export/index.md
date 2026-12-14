# Export

GazePlotter provides seven export options for different eye-tracking analysis use cases. Access them through the **Export** button in the header.

## Export Types

### [Workspace Export](/docs/export/workspace/) (Primary)

Save your complete workspace as one `.gazeplotter` file with **Ctrl+S** (**⌘S** on macOS). This is the **preferred way** to save and share GazePlotter work: it keeps the data, all visualization settings, layouts, customizations, and reference media.

### [Figure Export](/docs/export/figures/)

Render all or selected workspace plots as PNG or JPG images at a chosen resolution, with a live preview. A single figure downloads directly; several bundle into one ZIP archive. Regenerates a complete figure set in one pass.

### [Segmented Data Export](/docs/export/segmented-data/)

Export processed eye-tracking data as CSV files. Available as one file or one file per participant and stimulus.

### [Event Data Export](/docs/export/event-data/)

Export event occurrences with their timing per participant and stimulus. Available when the loaded dataset contains event data; single-file exports can be re-imported as event files.

### [Metric Data Export](/docs/export/metric-data/)

Export statistical eye-tracking metrics in long (tidy) or wide CSV formats for analysis in R, Python, SPSS, JASP, or jamovi. Includes participant-pair metrics such as scanpath similarity, exported as pair rows (long) or a similarity matrix (wide).

### [ScanGraph Export](/docs/export/scangraph/)

Export fixation sequences for scanpath analysis in the ScanGraph tool. Converts gaze data to letter-coded sequences.

### [Edit Log](/docs/advanced/headless/#operations)

Export the workspace's analysis as operations, one line each: the renames, joins, selections, and metric definitions, by name. The [command line](/docs/advanced/headless/) replays them on other recordings of the same study.

## Export Access

1. Click **Export** in the header.
2. Save from the **Workspace file** section, or pick an entry under **Figures and data**: **Figures…**, **Eye movements…**, **Events…**, **Metrics…**, **Scanpaths for ScanGraph…**, or **Edit log**. **Figures…** needs at least one plot, **Events…** needs event data, and **Eye movements…** and **Scanpaths for ScanGraph…** need eye-movement data.
3. Read **Check and export**, change any step if needed, then click the dialog's export button.

## Steps

Every export dialog lists its steps as rows, each with its current answer, for example `All 12`, `Experts, 4`, `3 of 12`, or `One CSV file, displayed names`. Every step starts with a good default, so the dialog opens at its last step, **Check and export**. It says in one sentence what will be written, for example `3 metrics on 2 stimuli and 12 participants go into one CSV file, in the long format.`, and shows the evidence: the figure preview or the file's columns. The export button works while **Check and export** is open.

- **Change**: clicking a row opens its step as a card with its choices.
- **Next** returns to **Check and export**, which then reflects the change.
- A step whose choice is not valid, such as a list with nothing ticked, shows the reason in place of its answer, and the export button stays off until it is fixed.

## Pick Lists

Every list of stimuli, participants, AOIs, metrics, event channels, eye-movement types, or figures works the same way:

- **Find**: filters the list by name; shown when the list has more than 12 items.
- **Saved selections**: chips above the list; a chip ticks all its members, or unticks them when they are all ticked.
- **All**: ticks or unticks every item shown (after Find, only the matches); it reads as mixed when some are ticked. Beside it, a count such as `3 of 12 picked`.
- An item that cannot be picked is greyed, with the reason as its second line.
