# Export eye-tracking data and figures

GazePlotter exports figures as PNG, JPG or SVG, and eye movements, events and metrics as CSV tables for R, Python, SPSS, JASP or jamovi. The whole study is saved as one `.gazeplotter` file.

Click **Export** and choose by what you need:

| You want | Choose | You get |
| --- | --- | --- |
| To go on later, or to send the whole study to someone | **Save…** under **Workspace file** (**Download** in Firefox and Safari), or `Ctrl+S` | [One `.gazeplotter` file](/docs/export/workspace/) with the data, the plots and all your changes |
| Pictures of plots for a paper or slides | **Figures…** | [PNG, JPG or SVG](/docs/export/figures/), one file or a ZIP |
| Numbers for statistics, such as dwell time per participant and AOI (Area of Interest) | **Metrics…** | [A CSV table](/docs/export/metric-data/), in the long or the wide format |
| Every fixation and saccade with its time and AOI | **Eye movements…** | [A CSV table](/docs/export/segmented-data/), one row per eye movement |
| Every event with its start and length | **Events…** | [A CSV table](/docs/export/event-data/), one row per occurrence |
| The order of AOIs as letters, for the ScanGraph tool | **Scanpaths for ScanGraph…** | [A text file](/docs/export/scangraph/), one string per participant |
| A list of what you renamed, joined, selected and defined | **Edit log** | [A text file](#edit-log), one change per line |

Some entries are listed only when the study has something to export:

- **Figures…** needs a plot on the board.
- **Events…** needs events.
- **Eye movements…** and **Scanpaths for ScanGraph…** need eye movements.

To export one plot, or the data behind it, [right-click the plot](/docs/workspace/#download-from-a-plot).

## Steps

Every export dialog opens at its last step, **Check and export**. A sentence there says what will be written. Below it are the columns of the table, or a preview of the figures. If that is what you want, click the export button.

The other steps stand above it, each with its current answer, such as "Experts, 4". To change an answer, click its step.

If a step cannot be used as it is, it shows the reason in place of its answer, such as "Tick at least one stimulus." The export button stays off until you correct it.

## Pick lists

Stimuli, participants, AOIs, metrics, events, eye-movement types and figures are picked in lists that all work the same way:

- **Find by name**: a search field, shown when the list has more than 12 items.
- A button for each of your selections, and for participants also for each [group](/docs/workspace/participant-library/#groups-in-plots-and-exports). The first click ticks all its members, the second unticks them.
- **All**: ticks or unticks every item shown. After a search, that is only the items found.
- A grayed item cannot be picked. Its second line gives the reason.

## CSV settings

The **File** step of the three CSV exports sets how numbers and cells are written:

- **Delimiter**: *Comma (,)* (default) or *Semicolon (;)*.
- **Decimal separator**: *Dot (.)* (default) or *Comma (,)*.

Keep the defaults for R, Python, SPSS, JASP and jamovi. If your Excel writes numbers as 12,5, choose *Semicolon (;)* and *Comma (,)*.

- Whole numbers are written whole. Other numbers have [7 significant digits](/docs/export/metric-data/#number-format).
- The text is UTF-8. With a decimal comma, the file starts with a byte-order mark, so that Excel reads names such as Sofía correctly.
- A cell is in quotation marks only if it contains the delimiter, a quotation mark or a line break.

The browser remembers the settings of your last export: format, delimiter, decimal separator, codebook and figure settings.

## Edit log

**Edit log** downloads at once, without a dialog, as `<study>.analysis.txt`. It has one line for each rename, join, selection, variable, metric definition, screen setting and classification setting of the study. To make the same changes to other recordings, apply the file with the [command line](/docs/advanced/headless/#operations).

- It does not hold AOI outlines, pairs of start and end events, AOI colors or plots. Those are only in the `.gazeplotter` file.
- It names people. A rename line holds the name from the file beside the new one, and the line of a variable lists who has each value.

## What cannot be exported

| Not exported | What to use instead |
| --- | --- |
| Gaze samples, the single measured gaze positions, as CSV | They are in the `.gazeplotter` file; [a Python script reads them](/docs/advanced/sample-format/) |
| AOI outlines as a file of their own | The `.gazeplotter` file |
| Participant variables, such as group or age, as a table or as columns | [Join your own table](/docs/export/metric-data/#add-groups-ages-and-other-variables) to the metric export |
| The results of a significance test | GazePlotter computes none; [test the exported metrics](/docs/guide/statistics/) in a statistics program |
| The grid of values of a fixation heatmap | The figure |
