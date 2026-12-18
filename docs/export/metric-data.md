# Export eye-tracking metrics to CSV for R, SPSS, Python or JASP

The metric export is a CSV table of eye-tracking metrics, such as dwell time or fixation count, with one value per participant, stimulus and Area of Interest (AOI). Open it with **Export**, **Metrics…**.

- Choose *Long (tidy)*, one row per value, for R, Python, JASP and jamovi. It is the default.
- Choose *Wide*, one row per participant and stimulus, for SPSS.
- An empty cell means no value. It is never written as 0 or -1.
- To join this table with another file, use the column `Participant`, not `Participant_ID`.

On this page: [Long format](#long-format), [Columns](#columns), [Wide format](#wide-format), [No value and no row](#no-value-and-no-row), [Number format](#number-format), [Groups and ages](#add-groups-ages-and-other-variables), [Codebook](#codebook), [The dialog](#the-dialog), [What it cannot do](#what-the-metric-export-cannot-do).

## Long format

The rows of one participant of the demo study for three metrics on the stimulus *Yarbus Estimate ages*, with the AOIs *Visitor face* and *Visitor body* ticked:

```csv
Participant_ID,Participant,Stimulus,Classified_By,AOI,Metric,Unit,Value
2,Margot,Yarbus Estimate ages,The file,Visitor face,Fixation count,count,1
2,Margot,Yarbus Estimate ages,The file,Visitor body,Fixation count,count,0
2,Margot,Yarbus Estimate ages,The file,No_AOI,Fixation count,count,21
2,Margot,Yarbus Estimate ages,The file,Outside_Stimulus,Fixation count,count,0
2,Margot,Yarbus Estimate ages,The file,Any_Fixation,Fixation count,count,22
2,Margot,Yarbus Estimate ages,The file,Visitor face,Time to first fixation,ms,283.331
2,Margot,Yarbus Estimate ages,The file,Visitor body,Time to first fixation,ms,
2,Margot,Yarbus Estimate ages,The file,No_AOI,Time to first fixation,ms,0
2,Margot,Yarbus Estimate ages,The file,Outside_Stimulus,Time to first fixation,ms,
2,Margot,Yarbus Estimate ages,The file,Any_Fixation,Time to first fixation,ms,0
2,Margot,Yarbus Estimate ages,The file,,Fixation duration,ms,291.2099
```

Margot never looked at *Visitor body*. Her fixation count there is 0, and her time to first fixation is empty. The last metric has one number for the whole stimulus, so its AOI cell is empty.

`Any_Fixation` holds the value over all fixations together. Remove its rows before you add up or average over AOIs, or every fixation counts twice.

## Columns

The columns are listed in the order of the file. A column that does not apply to a row's metric is empty in that row, such as `From_AOI` for a fixation count.

| Column | Content | In the file |
| --- | --- | --- |
| `Participant_ID` | A number from 0, given in the order in which the recordings were read. The same person can have another number in another study. | always |
| `Participant`, `Stimulus` | The names shown in GazePlotter | always |
| `Time_Range` | The time range in words, such as `During Task 3` | when the time range runs during an event, such as from *Task 3* to *End of Task 3* |
| `Occurrence` | The number of the event's occurrence in the recording: 1 for the first, 2 for the second. Empty when **Start** is *Time*. | when **Rows** is *One per event occurrence* |
| `Occurrence_Start`, `Occurrence_End` | Start and end of the row's time range, in ms from time 0 | when **Rows** is *One per event occurrence* |
| `Classified_By` | What made the eye movements. `GazePlotter I-VT` or `GazePlotter I2MC` if you [classified them in GazePlotter](/docs/workspace/classification/). Otherwise the eye tracker's software, such as `Tobii Pro Lab`, or `The file` if the format does not name the software. | always |
| `Window_Start`, `Window_End` | Start and end of the bin, one of the equal parts a recording is cut into. In ms from time 0, also when a time range is set. For recurrence metrics, in fixations. | for a metric in bins |
| `AOI` | The AOI's name, or `No_AOI`, `Outside_Stimulus` or `Any_Fixation`. Empty for a metric with one number for the whole stimulus. | for a metric per AOI |
| `From_AOI`, `To_AOI` | The two AOIs of a transition, a step from one fixation to the next | for a transition metric per pair of AOIs |
| `Participant_B` | The other participant of a pair. Each pair has one row. | for a similarity metric |
| `Metric` | The metric's name in the metric library. If two have the same name, the second ends in `(2)`; [see below](#metrics-with-the-same-name). | always |
| `Unit` | `ms`, `%` or `count`. Empty for a similarity, which is a number from 0 to 1. | always |
| `Value` | The value. Empty for [no value](#no-value-and-no-row). | always |

Where time 0 lies [depends on the format of your recordings](/docs/methods/counting/#time-0-and-the-end-of-a-recording).

### Metrics with the same name

In a new study, the metric library holds some metrics in two or three versions with one name. If you export them together, a number tells them apart:

- `Fixation count` has one value per AOI, `Fixation count (2)` one for the whole stimulus. Dwell time, visits, durations and Time to first fixation are numbered the same way.
- `Transitions` counts steps between fixations, `Transitions (2)` steps between visits. `Transitions (3)` is one number for the stimulus.
- `Levenshtein similarity (2)` and `Needleman-Wunsch similarity (2)` compare the collapsed strings, in which equal AOIs in a row count once.

Which version gets a number depends on what you tick. The columns `Parameters` and `Projection` of the [codebook](#codebook) say which version each is. To avoid the numbers, tick only the version you need, or [give each its own name](/docs/metrics/#add-or-change-a-metric) in the library.

### AOI names in the table

- AOIs with the same shown name are one AOI, on one stimulus and across stimuli.
- `No_AOI` is gaze on the stimulus but on none of the ticked AOIs. `Outside_Stimulus` is gaze off the picture or video. The [counting rules](/docs/methods/counting/#no-aoi-and-outside-the-stimulus) explain both.
- `Outside_Stimulus` is missing where GazePlotter cannot tell it apart, such as on a picture of unknown size or without gaze positions. Fixations off the picture then count as `No_AOI`.
- For transition metrics, the setting [**Fixations in no AOI**](/docs/metrics/#fixations-in-no-aoi) can take out the rows of `No_AOI`, `Outside_Stimulus` or both.
- `Any_Fixation` is missing for Was fixated, Relative dwell time, Visible time and all transition metrics.
- Do not give an AOI one of these three names.

## Wide format

The wide table has one row per participant and stimulus. With **Rows** on *One per event occurrence*, it has one row per occurrence. The same metrics and AOIs as above, for two participants:

```csv
Participant_ID,Participant,Stimulus,Classified_By,Fixation_count_Visitor_face,Fixation_count_Visitor_body,Fixation_count_No_AOI,Fixation_count_Outside_Stimulus,Fixation_count_Any_Fixation,Time_to_first_fixation_Visitor_face,Time_to_first_fixation_Visitor_body,Time_to_first_fixation_No_AOI,Time_to_first_fixation_Outside_Stimulus,Time_to_first_fixation_Any_Fixation,Fixation_duration
0,Astrid,Yarbus Estimate ages,The file,3,0,39,1,43,339.996,,0,18089.85,0,418.989
2,Margot,Yarbus Estimate ages,The file,1,0,21,0,22,283.331,,0,,0,291.2099
```

The columns up to `Classified_By` are those of the long format. Then comes one column per value, in the order of the metric library:

| Metric | Column |
| --- | --- |
| One number for the stimulus | `Fixation_duration` |
| Per AOI | `Fixation_count_Visitor_face` |
| Per pair of AOIs | `Transitions_Visitor_face_to_Visitor_body` |
| Similarity | `Levenshtein_similarity_Margot`, one column per participant. Together they form the whole matrix, including each participant's similarity to themselves. |

- Spaces become underscores. If two columns would have the same name, the second ends in `_2`.
- A cell is empty where the AOI is not on the row's stimulus.
- The wide format has no unit column. The units are in the [codebook](#codebook).
- A metric in bins can be exported only in the long format.

## No value and no row

An empty value means that there was nothing to measure, such as the time to first fixation of someone who never looked. [Which metrics are 0 and which are empty](/docs/methods/counting/#empty-and-0) is fixed for each metric.

Some rows are missing altogether:

- A participant with no fixation on a stimulus counts as not recorded there for metrics of eye movements. For [event metrics](/docs/metrics/events/), they count as recorded when the imported events name them. A participant recorded for none of the exported metrics has no row in either format; one recorded for some has empty values in the others.
- A recording without the event at which the time range starts or ends has no row in either format, and neither has one that ended before the range starts.
- A metric is [not computed on a stimulus](/docs/metrics/#metrics-that-are-not-computed) where its AOIs do not permit it. For example, transitions are not computed where two ticked AOIs share a fixation.
- Levenshtein, Needleman-Wunsch and Transition similarity are not computed when **Start** is set to *Every* occurrence of an event. Set **Rows** to *One per event occurrence* to get them for each occurrence.
- Only full bins are written. A recording shorter than one bin has no rows for metrics in bins, and a recording that ended early has fewer rows.

Where a metric is not computed, the wide format has empty cells for it. After the export, a message counts the recordings left out and names the metrics not computed, each with the reason.

## Number format

- Whole numbers are written whole. Other numbers have 7 significant digits, such as `479.995` or `0.0001234568`.
- Levenshtein, Needleman-Wunsch and the other similarities are rounded to 3 decimals.
- No number has an exponent or a thousands separator.

## Add groups, ages and other variables

The table has no column for groups, ages or other [participant variables](/docs/workspace/participant-library/#variables), even if you added them to the study. Join them from your own table by the participant's name. In R:

```r
metrics <- read.csv("Study-MetricData.csv")
people  <- read.csv("participants.csv")   # columns Participant, Group, Age

data <- merge(metrics, people, by = "Participant")
```

- The names in your table must be exactly the names shown in GazePlotter, with the same capitals and spaces. `merge` drops the rows of a name it does not find, so compare `nrow(data)` with `nrow(metrics)`.
- For a similarity, join a second time by `Participant_B` to get the group of the other person.
- To export only one group, click its name in the **Participants** step.

The next step, from this table to a test, is under [Statistics](/docs/guide/statistics/).

## Export the values behind a plot

Right-click a plot of a metric and click **Download data**. The dialog opens with the plot's metrics, stimulus, participants, time range, AOIs and **AOIs only** already set, with two exceptions:

- From a Stimulus Comparison or Metric Matrix, the dialog has every stimulus ticked, also when the plot shows only some.
- From a Stimulus Comparison or Metric Matrix with one row or column per event, no time range is set. Choose it in the dialog.

The numbers can still differ from those in the plot:

- The export has one value per participant. For durations, AOI Comparison, Eye-movement Comparison and Event Comparison show the [mean over single fixations, visits, eye movements or events](/docs/methods/counting/#across-participants).
- The export cuts every time range at [the end of each recording](/docs/methods/counting/#fixations-at-the-edge-of-a-time-range). A plot uses the whole range you set.

## Codebook

The codebook is a second CSV file with one row per exported metric: how it was computed, and on what. With **Include metric codebook** ticked, which is the default, the download is a ZIP of three files named after the study, here `Study`:

1. `Study-MetricData.csv`: the table.
2. `Study-MetricData-codebook.csv`: the codebook.
3. `Study-MetricData.analysis.txt`: the [edit log](/docs/export/#edit-log) of the study. It contains participant names and variables, so read it before you publish the ZIP.

| Column | Content |
| --- | --- |
| `Metric` | The name in the table |
| `Metric_ID` | The metric's id in the edit log |
| `Base_Metric`, `Base_Id` | The GazePlotter metric behind it, also if you renamed yours: its name, and its id on the command line |
| `Unit` | `ms`, `%`, `count` or empty |
| `Measurement_Class` | `extensive` (counts and summed times), `intensive` (means, shares, latencies and AOIs fixated), `proportion` (Was fixated) or `relational` (pairs of participants) |
| `Parameters` | The metric's settings. Where a setting is *Auto*, the value it stood for. |
| `Projection` | What the metric is taken for, such as one AOI, the whole stimulus (`any fixation`) or `max across AOIs`. Empty if it is taken for every AOI. |
| `Window` | The bins, such as `500 ms bins`, `1000 ms bins, 100 ms step` or `20 fix bins`. Empty without bins. |
| `Output_Shape` | The form of the result, as a code name |
| `Empty_When` | When the metric has no value. `Never` is about zeros only: a value that [cannot be known](/docs/methods/counting/#empty-and-0) is still empty. |
| `Time_Range` | `full`, or the range, such as `t ∈ [500, 2000] ms` or `t ∈ every Task 3`. For every occurrence of an event, and for one row per occurrence, the counting rules follow in words. |
| `AOIs` | `All`, or the ticked AOIs, and whether No AOI and Outside the stimulus were left out |
| `Participants`, `Stimuli` | Their names |
| `AOI_Missing` | `true` if the metric is set to one AOI, eye-movement type or event, and one of the stimuli lacks it |
| `Precision` | `7 significant digits` |
| `Classification` | How the eye movements were made, as a [paragraph for a methods section](/docs/workspace/classification/#methods-text), and what is not known about gaze positions and the place of pictures |

## The dialog

The dialog opens at **Check and export**, where a sentence says what you will get. [Steps and lists](/docs/export/#steps) work as in every export.

- **Metrics**: the metrics of your [metric library](/docs/metrics/), each with its settings and unit.
  - Metrics in bins are unticked at first.
  - Metrics for which the study has no data are not listed. A grayed metric cannot be exported in the chosen format.
  - To export a metric with other settings, first [add it to the library](/docs/metrics/#add-or-change-a-metric).
- **Stimuli**, **Participants**: all by default.
- **AOIs**, if the chosen stimuli have AOIs: all by default.
  - Only ticked AOIs get rows. Fixations on the other AOIs count as `No_AOI`.
  - **AOIs only**: leaves out the rows `No_AOI` and `Outside_Stimulus`. No other value changes.
- **Time range**: the whole recording by default.
  - **Rows**:
    - *One per recording* (default): with *Every* occurrence of an event, each metric [combines the occurrences](/docs/methods/counting/#several-occurrences-of-an-event) into one value per recording.
    - *One per event occurrence*: one row for each time the event happened. Occurrences that overlap keep their own rows, and each counts the time they share, so the rows can add up to more than the recording.
  - **Start** and **End**: [as in every plot](/docs/visualizations/#time-range).
- **File**:
  - **Format**: *Long (tidy)* (default) or *Wide*. Changing it unticks the metrics that the new format cannot hold.
  - **Delimiter**, **Decimal separator**: see [CSV settings](/docs/export/#csv-settings).
  - **Include metric codebook**: on by default. See [Codebook](#codebook).

Click **Export Metrics**. Without the codebook, the download is `<study>-MetricData.csv`.

## What the metric export cannot do

- It has no means over participants and no significance tests.
- It does not export metrics with one value per eye-movement type or per event. Add the metric with [one type or one event](/docs/metrics/#one-value-per-aoi-or-one-number) to the library, and export that one.
- It takes one time range at a time. Export once per range, or use the [command line](/docs/advanced/headless/#time-range), which writes several ranges into one table.
