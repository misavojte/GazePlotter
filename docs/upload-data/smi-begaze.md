# SMI BeGaze upload

GazePlotter supports the upload of data from the SMI BeGaze eye-tracking software, which is currently unfortunately no longer supported. Some researchers still use this software, and we want to support them in visualizing their data.

From SMI BeGaze, you can visualize eye-tracking AOI data with all timeline types (absolute, relative, and ordinal). With fixation positions in the export, the [Scanpath](/docs/visualizations/scanpath/) and [Fixation Heatmap](/docs/visualizations/fixation-heatmap/) work too. You can also upload dynamic AOI visibility information as event data.

## Export & upload basic data

### No overlaying AOIs

If you don't have multiple AOI hits in the same fixation (caused by AOI overlay), the `.csv` file can be exported from the SMI BeGaze software by selecting

1. `Export`
2. `Metrics Export`
3. `Event Statistics`
4. `Single`

In this tab, check the following metrics for export:

| Column Group             | Column Name                                                               |
| ------------------------ | ------------------------------------------------------------------------- |
| Presentation Information | Stimulus                                                                  |
| Participant Information  | Participant                                                               |
|                          | Participant Properties<br>\*if participant attributes needed for analysis |
| General Information      | Category                                                                  |
| AOI Information          | AOI Name                                                                  |
| Event Details            | Event Start Trial Time [ms]                                               |
|                          | Event End Trial Time [ms]                                                 |

Make sure that columns are separated by a tabulator (`tab`) and decimal separator is a point (`.`).

Then click `Export` to export the data.

The exported `.csv` file can be then simply uploaded to the workspace by clicking the `Import` button (see [Workspace Overview](/docs/workspace/)) and selecting this file for upload.

### Fixation positions

To use the plots that need positions, also check `Fixation Position X [px]` and `Fixation Position Y [px]`. Each fixation then stores its position: the mean of its samples, in stimulus pixels with the origin at the top left. Rows other than fixations get no position. The export works without these columns; position-based plots are then unavailable.

### Both eyes

With `Eye L/R` in the export, BeGaze writes every event once per eye. GazePlotter reads one eye, so no fixation is counted twice: when the file holds events of both eyes, the upload asks which eye to use (in the command line, `--prompt begaze-eye=left` or `right`). Closing the question loads nothing. Rows of neither eye, such as separators, are read as before, and an export with one eye, or with binocular events, is not asked.

After loading, a note in Metadata gives the eye used and the fixations of each eye, with how many are identical in both (same start and end), for example `right eye used. Fixations: left 91,556, right 91,484; 90,627 identical in both`. Report the eye and these numbers in your methods.

### Data with overlaying AOIs

If you have multiple AOI hits in the same fixation (caused by AOI overlay), firstly export data as in the previous section.

Then, in the SMI BeGaze software, select:

1. `Export`
2. `Metrics Export`
3. `AOI Statistics`
4. `Single`

| Column Group             | Column Name                                                               |
| ------------------------ | ------------------------------------------------------------------------- |
| Presentation Information | Stimulus                                                                  |
| Participant Information  | Participant                                                               |
|                          | Participant Properties<br>\*if participant attributes needed for analysis |
| General Information      | Category                                                                  |
| AOI Information          | AOI Name                                                                  |
| Event Details            | Event Start Trial Time [ms]                                               |
|                          | Event End Trial Time [ms]                                                 |

Make sure that columns are separated by a tabulator (`tab`) and decimal separator is a point (`.`).

Then click `Export` to export the data.

After that, click the `Import` button (see [Workspace Overview](/docs/workspace/)) and select both the first exported `.csv` file and the second one for starting the upload and visualization.

## Event data

To include dynamic AOI visibility as event data in your scarf plots:

1. In SMI BeGaze, open **AOI Editor**.
2. Click **Save** to export the AOI visibility data as an `.xml` file.
3. When uploading to GazePlotter, select both the eye-tracking `.csv` file(s) and the exported `.xml` file(s) together in the file picker.

GazePlotter automatically detects the `.xml` files as event files. After the eye-tracking data is parsed, the **Map Event Files** modal appears to assign each event file to a stimulus and participant. See [Event Data](/docs/upload-data/events/) for full details.

## Sample data

You can download the sample data, including other formats, from [OSF Sample Data Storage](https://osf.io/j58v3).
