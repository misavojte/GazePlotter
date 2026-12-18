# Test eye-tracking metrics in R, jamovi, SPSS or Python

GazePlotter runs no significance test. Export its metrics, such as dwell time, as a CSV table. Add the group of each participant, and test the values in a statistics program.

| Program | Format in the export dialog | One row is |
| --- | --- | --- |
| R, Python | *Long (tidy)*, the default | one metric of one participant on one Area of Interest (AOI) of one stimulus |
| SPSS, jamovi, JASP | *Wide*, with only one stimulus ticked | one participant, with a column for each metric and AOI |

A test of people needs one value per participant, not one per fixation. The metric export gives that. A simple test, such as a t-test, counts each row as a different person. So give it one row per person.

- The export dialog recommends *Long (tidy)* for jamovi and JASP too. This works for two groups after you filter the rows to one metric, one stimulus and one AOI. To compare the same people twice, jamovi and JASP need the two values in two columns, as in *Wide*.
- The AOI column of a long table also holds `Any_Fixation`, `No_AOI` and `Outside_Stimulus`. Remove these rows before you average over AOIs. [All columns](/docs/export/metric-data/#columns) are listed on the page of the metric export.
- A similarity, such as Levenshtein similarity, has one row per pair of participants. Each person is in many pairs, so do not put these rows into a t-test.

## Two groups in R

The example uses the demo study and the groups from [Compare two groups](/docs/guide/compare-groups/): did people who read the captions of the video also look longer at the women's faces in a painting?

1. Click **Export**, then **Metrics…**, then **Export Metrics**. In the ZIP, find the file that ends in `-MetricData.csv` and rename it to `metrics.csv`.
2. Save the table from [Add the groups](/docs/guide/compare-groups/#add-the-groups) as `people.csv`, with the columns `Name` and `Group`. You need this file even if you added the groups in GazePlotter, because the export has [no column for them](/docs/export/metric-data/#add-groups-ages-and-other-variables).
3. Run this in R:

```r
metrics <- read.csv("metrics.csv")
people  <- read.csv("people.csv")
setdiff(metrics$Participant, people$Name)  # names without a group

data  <- merge(metrics, people, by.x = "Participant", by.y = "Name")
faces <- subset(data, Metric == "Relative dwell time" &
                      Stimulus == "Yarbus Remember clothes" &
                      AOI == "Women faces")

table(faces$Group, is.na(faces$Value))  # TRUE: no value
aggregate(Value ~ Group, data = faces, FUN = mean)
t.test(Value ~ Group, data = faces)  # Welch's t-test
```

The readers spent 20.2% of their fixation time on *Women faces* (SD 7.8, n = 8), the skippers 9.3% (SD 3.3, n = 5). Welch's t-test gives t(10.1) = 3.47, p = 0.006. This AOI was picked for the example because its difference is large, so this p value proves nothing. Choose the metric and the AOI before you look at the data. If you test several, correct the p values for multiple comparisons.

- Welch's t-test compares two means without assuming that both groups vary equally. It is only an example: which test fits depends on your design and your values.
- To test several stimuli or AOIs together, use a test for repeated measures, or a mixed model with the participant as a random effect.

## The same people on two stimuli

A paired test looks at the difference within each person, so the two values of each person must stand side by side. The example asks whether the women's faces got the same share with *Yarbus Free viewing* and with *Yarbus Remember clothes*:

```r
faces <- subset(metrics, Metric == "Relative dwell time" & AOI == "Women faces",
                select = c(Participant, Stimulus, Value))
both  <- reshape(faces, idvar = "Participant", timevar = "Stimulus", direction = "wide")
t.test(both[["Value.Yarbus Free viewing"]],
       both[["Value.Yarbus Remember clothes"]], paired = TRUE)
```

The share was 29.5% in free viewing and 16.0% when remembering clothes: t(12) = 3.91, p = 0.002.

For jamovi, JASP or SPSS, export each stimulus as its own *Wide* file. Join the two files by `Participant` in a spreadsheet. Both files have the same column names, so rename the columns of one file. To compare two AOIs on one stimulus, one *Wide* file is enough: it already has both columns.

## The group column in other programs

- Python: `pd.read_csv("metrics.csv").merge(pd.read_csv("people.csv"), left_on="Participant", right_on="Name")`, with pandas as `pd`.
- jamovi, JASP, SPSS: add the column in a spreadsheet before you open the file. A lookup function, such as `VLOOKUP`, finds the group by `Participant`. Do not join by `Participant_ID`, which can differ between studies.

For these programs, keep the delimiter and the decimal separator of the export [at their defaults](/docs/export/#csv-settings).

## Empty cells

An empty cell means there was nothing to measure. A 0 is a measured 0. [Empty and 0](/docs/methods/counting/#empty-and-0) lists which metric gives which.

- Do not fill empty cells with 0. A time to first fixation of 0 ms would mean that the person looked at once.
- A t-test leaves out people with an empty cell. On *Visitor face* of *Yarbus Remember clothes*, only 5 of 8 readers and 3 of 5 skippers have a time to first fixation. Report these numbers.
- First test whether the groups differ in how many people looked at all. Use *Was fixated*, which is 100 or 0 for each person, with a test such as Fisher's exact test. Then compare the times of those who looked.
- A person without a fixation on the stimulus has no row. [Why someone is missing](/docs/guide/missing-data/) lists the causes.

## Check

- In R, `setdiff` gives `character(0)`: every name has a group.
- You test as many rows as you have participants, with each name once.
- For *Fixation duration* and *Visit duration*, your group means can [differ from those in AOI Comparison](/docs/metrics/durations/#mean-in-aoi-comparison-and-mean-of-exported-values), because AOI Comparison averages over single fixations or visits. For the other metrics of a whole recording, the means are equal.

What you can say about a difference between two groups is under [what you may claim](/docs/guide/compare-groups/#what-you-may-claim). What to write is under [what to report](/docs/guide/paper/#what-to-report).
