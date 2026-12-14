# Metric Data Export

The **Metrics…** export extracts any configured metric from the workspace [metric library](/docs/metrics/) as CSV. It supports both **Long (tidy)** and **Wide** layouts, optional temporal filtering, and a sidecar provenance codebook.

AOIs are identified by their displayed name throughout: AOIs sharing a displayed name are one AOI, within a stimulus and across stimuli, matching the behavior everywhere else in the application. The names `No_AOI`, `Outside_Stimulus` and `Any_Fixation` are reserved: the first two are [No AOI and Outside the stimulus](/docs/workspace/aoi-library#no-aoi-outside-the-stimulus-and-no-gaze-position), the fixations in no AOI on and off the picture or video, and `Any_Fixation` is all fixations together. A metric has `No_AOI` or `Outside_Stimulus` rows only where its results hold values for them: `Outside_Stimulus` only where it can occur, and neither entry where a sequence metric's **Fixations in no AOI** takes it out. Before 2.0 the `Outside_Stimulus` fixations were part of `No_AOI`, so `No_AOI` dwell time, share and fixation count from 2.0 can be smaller than those of an earlier export, and `No_AOI` plus `Outside_Stimulus` gives the earlier values; `No_AOI` visit counts can be larger, because a step to `Outside_Stimulus` and back starts a new visit. See [No AOI, Outside the stimulus and No gaze position](/docs/workspace/aoi-library#no-aoi-outside-the-stimulus-and-no-gaze-position).

## Layout Formats

### Long (tidy) Format

Best suited for analysis in modern statistical languages (R, Python Pandas, Julia) and software like JASP or jamovi. Emits one row per observation. Active dimension columns are dynamically included only when needed by the selected metrics:

- Scalar metrics: stimulus × participant rows.
- AOI-vector metrics: adds the `AOI` column (stimulus × participant × slot).
- AOI-pair-matrix metrics: adds the `From_AOI` and `To_AOI` columns (stimulus × participant × cell).
- Windowed metrics: adds the `Window_Start` and `Window_End` columns (stimulus × participant × window). Windows cover each participant's own recording, so a participant who stopped recording early has fewer window rows, never padded zeros.
- Participant-pair-matrix metrics: adds the `Participant_B` column (stimulus × unordered pair).

Time ranges add columns after the stimulus's conditions, in both layouts:

- `Time_Range`: present when the table is over several time ranges, or over one during a lasting event; each row's range, as the Time range section of a plot names it (`During Task 3`, `During 2nd Task 3`). Each range has its own rows.
- `Occurrence`, `Occurrence_Start`, `Occurrence_End`: present with one row per occurrence (the command line's `--rows occurrence`). The occurrence's number by onset, counted before any overlapping occurrences are joined, and its start and end in ms. Row 2 is exactly the range over the 2nd occurrence. Where occurrences overlap, the overlap counts in each of their rows, so the rows can sum to more than the recording.

Then, in both layouts, `Classified_By`: who classified the eye movements of the row's recording, *Tobii Pro Lab* (or the software that made the files; *The file* when the format does not say, as for a generic CSV), *GazePlotter I-VT* or *GazePlotter I2MC*, empty for a recording left out; see [Classifying eye movements](/docs/workspace/classification/). A table whose recordings come from several sources says so on each row.

A time range over every occurrence of an event, or during a lasting event that occurs several times, joins overlapping occurrences and leaves the time between them out. One occurrence gives the same values as a range over that occurrence alone. Over several, each metric reads them as follows:

- **Counts and durations** (*Fixation count*, *Absolute dwell time*, eye-movement and event counts and times, *Visible time*): summed over the occurrences. A fixation counts in the occurrence that holds its midpoint; an event counts once in each occurrence it is in.
- **Shares and rates** (*Relative dwell time*, eye-movement and event time shares): divide by the time the occurrences cover, the time between them left out. *Trial duration* is that covered time.
- **Per-fixation and per-event values** (fixation, event and eye-movement durations): pooled from all occurrences.
- **Visits**: a visit ends at the end of an occurrence and never joins one in the next; *Visit count* is the sum of the occurrences' counts, and *Visit duration* pools their visits.
- **Transitions**, the transition dwell measures and *Returns*: no transition from the last fixation of one occurrence to the first of the next. Counts are summed; probabilities and relative frequencies come from the summed counts.
- **Was fixated** and *AOIs fixated*: fixated in any occurrence.
- **Latencies and first fixations** (*Time to first fixation*, *First fixation duration*, *Time to first eye movement*, *Time to first event*): from the first occurrence only, counted from its start. A participant whose first hit comes in a later occurrence has no value, so these equal the range over the 1st occurrence.
- **RQA** (*Recurrence rate*, *Determinism*, *Laminarity*): fixations in different occurrences are never compared; each is worked out over the pairs within each occurrence.
- **Heatmap overlap**: the fixations of all occurrences together.
- **Scanpath and transition similarity** (*Levenshtein similarity*, *Needleman-Wunsch similarity*, *Transition similarity*): compare one stretch of gaze per participant, so over every occurrence the column is empty and the export message says why. Take one occurrence instead.

A recording without the event, or without the occurrence or end the range asks for, is left out of that range, and the export message counts it. A range that would begin before the recording started is kept from time 0.

A participant with no fixation on a stimulus was not recorded there and has no rows for it (a zero would read as data). The app's export message and the CLI's run note say how many such recordings there were.

#### Example CSV Output

```csv
Participant_ID,Participant,Stimulus,Classified_By,AOI,Metric,Unit,Value
1,P01,Stimulus1,Tobii Pro Lab,Logo,Fixation count,,3
1,P01,Stimulus1,Tobii Pro Lab,No_AOI,Fixation count,,1
1,P01,Stimulus1,Tobii Pro Lab,,Average fixation duration,ms,250.5
```

Fields are quoted only when they contain the delimiter, quotes, or line breaks.

### Wide Format

Best suited for case-per-row analysis in traditional software like IBM SPSS. Emits one row per participant × stimulus case. Values are expanded into separate columns:

- Scalar metrics → `<Label>` column.
- AOI-vector metrics → `<Label>_<AOI>` column per slot, including `No_AOI` and `Outside_Stimulus` where some of the metric's results hold them (empty on other stimuli), and `Any_Fixation` where the metric has a whole-stimulus value (not *Was fixated* or *Relative dwell time*).
- AOI-pair-matrix metrics → `<Label>_<From>_to_<To>` column per cell.
- Participant-pair metrics (e.g. scanpath similarity) → `<Label>_<Participant>` column per participant in the group. Each row holds participant A's line of the similarity matrix, so the wide file IS the full matrix grid, diagonal included.

Spaces in names become underscores (e.g. `Absolute_dwell_time_Face`), and a header that would repeat gets a `_2`, `_3` suffix.

> **Temporal Exclusion**: Wide format excludes windowed metrics, as mixed-grain wide tables are statistically unsound. Export time series in the long format instead.

#### Example CSV Output

```csv
Participant_ID,Participant,Stimulus,Classified_By,Fixation_count_Logo,Fixation_count_No_AOI,Fixation_count_Any_Fixation,Recurrence_rate
1,P01,Stimulus1,GazePlotter I-VT,3,1,4,12.5
2,P02,Stimulus1,GazePlotter I-VT,5,0,5,8.3
```

## Missing Values

Missing values (for example, a participant who never fixated on an AOI when computing **Time to First Fixation**) are exported as **empty cells**. 

> **No Sentinel Values**: Sentinel values like `-1` are never used, preventing downstream statistical models (such as group means) from being silently poisoned by negative numbers.

## Number Format

Whole numbers are written as they are; any other value to 7 significant digits, and never in exponent form (`479.995`, `0.0001234568`). Times are kept at full precision. Before 2.0 they were rounded to about 7 significant digits, so values can differ from those of 1.11 in the last digits: 100 s into a recording that rounding was about 0.008 ms per time, and sums of many times can differ by more. With a decimal comma, the file starts with a byte-order mark, so Excel reads names such as *Sofía* as UTF-8.

## Sidecar Codebook

Checking the **Include metric codebook** option downloads the export as a ZIP archive containing three files, named after the loaded data file (`data` below; `GazePlotter` when there is none):
1. `data-MetricData.csv`: the dataset itself.
2. `data-MetricData-codebook.csv`: a sidecar table detailing the operational parameters and provenance of every exported column.
3. `data-MetricData.analysis.txt`: the workspace's [operations](/docs/advanced/headless/#operations): the renames, joins, selections, and metric definitions behind the table, one a line, which the command line replays on other recordings.

The codebook contains the following columns:

| Column | Description |
| :--- | :--- |
| `Metric` | The column label used in the data CSV |
| `Metric_ID` | The metric instance's id, as it appears in the operations |
| `Base_Metric` | The metric's original registry name |
| `Base_Id` | The unique recipe identifier |
| `Unit` | Measurement units (e.g. `ms`, `%`, or empty for dimensionless) |
| `Measurement_Class` | Statistical class of the metric: `extensive` (counts, summed durations), `intensive` (rates, averages, latencies), `proportion` (binary indicators), or `relational` (participant-pair) |
| `Parameters` | Active parameters, as shown in the metric library (e.g. `Fixation pairs, Step 2`) |
| `Projection` | Selected projection (e.g. `max across AOIs`) |
| `Window` | Windowing parameters (e.g. `1000 ms window, 100 ms step`) |
| `Output_Shape` | Reshaped dimension classification |
| `Empty_When` | When a value of this metric is empty (undefined) rather than a number, e.g. `The AOI was never fixated (within the time range or window).`; `Never` for a metric that counts what was not observed as 0 |
| `Time_Range` | Range restriction (e.g. `t ∈ [500, 2000] ms`, `t ∈ every Task 3` or `full`; several ranges separated by `;`), followed by the rules over every occurrence and for rows per occurrence when they apply |
| `AOIs` | The AOIs the values were computed on (`All`, or their names), noting when `No_AOI` (and `Outside_Stimulus`) were left out |
| `Participants` | List of participants included |
| `Stimuli` | List of stimuli included |
| `AOI_Missing` | Displays `true` if any stimulus lacked the AOI referenced by a projection |
| `Precision` | How values are written: `7 significant digits` (see [Number Format](#number-format)) |
| `Classification` | The methods paragraph of the eye movements the metrics read, as the Classification page gives it (see [Methods text](/docs/workspace/classification#methods-text)) |

## Steps

The dialog works as described in [Steps](/docs/export/#steps) and [Pick Lists](/docs/export/#pick-lists). Open it from the **Export** menu in the header with **Metrics…**, or with **Download data** in a metric plot's pane: the steps then start preset to that plot's metrics, stimulus, participant selection, time range, AOI selection and **AOIs only** setting.

- **Metrics**: the [metric library](/docs/metrics/) instances to include, each with its parameters, projection and unit as its second line; the help line links to the library. Metrics over time bins are left out by default, and a warning appears in the step when any is ticked, since they export one row per bin and can produce very large files. A metric the chosen format cannot hold is greyed with its reason. After any tick, the metrics follow the library order.
- **Stimuli**: the stimuli to include (all by default).
- **Participants**: the participants to include; your [participant selections](/docs/workspace/participant-library/#participant-selections) appear as chips.
- **AOIs**: present only when the chosen stimuli have AOIs; ticks the AOIs to compute on (all by default), listing only the AOIs of the chosen stimuli, with your [AOI selections](/docs/workspace/aoi-library/) as chips. The metrics are computed exactly as in a plot whose AOI selection holds the ticked AOIs: only they get rows or columns, and fixations on the other AOIs are fixations in no AOI.
  - A transition, scanpath or AOI recurrence metric needs one AOI per fixation: on a stimulus where two of the ticked AOIs share fixations it gets no rows (empty cells in the wide format).
  - Visible time and Time to first fixation counted from when the AOI is visible need to know when each AOI is visible: on a video stimulus where a ticked AOI is counted by the marks in your file, they get no rows, with the reason *AOI visibility is not known*.
  - The export's message names each metric and stimulus left out, and the command line prints each with its reason. See [Metrics that are not computed](/docs/metrics#metrics-that-are-not-computed).
  - **AOIs only**: tick to leave out the `No_AOI` and `Outside_Stimulus` rows and columns, as a plot's **AOIs only** does. No other value changes. The step's answer then ends in *AOIs only*.
- **Time range**: the part of each recording the rows cover, with the rows of a plot's [Time range](/docs/visualizations/aoi-comparison#time-range), starting from the plot's range when opened with **Download data**. The step's answer is the range in words and the rows, for example *During every Task 3, one row per occurrence*.
  - **Rows**: **One per recording** (default), or **One per event occurrence**: a row per occurrence of the start event, with the `Occurrence` columns.
  - **Start** and **End**: each **Time** or an event of the chosen stimuli, with a number. **Time** counts in milliseconds from time 0 (an empty **End** is the end of the recording); an event makes the number a shift in ms from it, which may be negative. Picking an event that lasts at **Start** sets **End** to its end. Without events on the chosen stimuli, a note says that event files are imported in the workspace (Ctrl+O).
    - Under a bound with an event: which occurrence, **Every** (start only), **1st**, **2nd** and so on, or **Last**; and for a lasting event not taken whole, **Onset** or **End**.
- **File**:
  - **Format**: **Long (tidy)** or **Wide**, starting from your last export's. Switching unticks the metrics the new format cannot hold and says so; **Download data** on a plot whose metrics only fit the long format starts in **Long (tidy)**.
  - **Delimiter** (comma or semicolon) and **Decimal separator** (dot or comma): start from those of your last CSV export, remembered in this browser; the step's answer names them when they are not comma and dot.
  - **Include metric codebook**: downloads a ZIP with the data, the [codebook](#sidecar-codebook), and the operations; remembered like the format.
- **Check and export**: where the dialog opens. It says what will be written, for example `3 metrics on 2 stimuli and 12 participants go into one CSV file, in the long format.`, then lists the exact columns the file will contain.

**Download data** from a plot carries its time range over. Recordings without a chosen event have no range and are left out; the export's message says how many, and the codebook's `Time_Range` reads, for example, `t ∈ [Task start +200 ms, Response]`.

## Exporting Data

1. Click **Export** in the header and, under **Figures and data**, click **Metrics…**, or click **Download data** in a metric plot's pane.
2. Read **Check and export**, and change any step whose answer you want to adjust.
3. Click **Export Metrics**.
