# How GazePlotter counts: time 0, time ranges, AOI hits and missing values

Every metric, plot and export in GazePlotter follows the same counting rules: where time starts, which fixations are in a time range, which Area of Interest (AOI) a fixation counts on, and when a value is 0 or empty.

On this page: [Time 0 and the end](#time-0-and-the-end-of-a-recording), [Edge of a time range](#fixations-at-the-edge-of-a-time-range), [Which AOI](#which-aoi-a-fixation-counts-on), [No AOI and Outside the stimulus](#no-aoi-and-outside-the-stimulus), [Several occurrences of an event](#several-occurrences-of-an-event), [Empty and 0](#empty-and-0), [Across participants](#across-participants).

The rules that most often change a result:

- For a participant who never looked at an AOI, dwell time, Fixation count and Visit count are 0. Fixation duration, First fixation duration, Visit duration and Time to first fixation are empty.
- A participant without a fixation on a stimulus is left out there, never counted as 0. [Three plots](#empty-and-0) keep them.
- A fixation on two AOIs counts on both. Under an outline that moves on a video, an AOI gets only the dwell time for which the outline covers the fixation. Sequence metrics, such as transitions, are not computed where two AOIs share a fixation.
- A mean is taken over the participants who have a value, and each participant weighs the same. AOI Comparison, Eye-movement Comparison and Event Comparison are different: there, [the mean of a duration](#across-participants) is taken over single fixations, visits, eye movements or events.

## Time 0 and the end of a recording

Time 0 is the moment from which latencies, time ranges and time axes count, for one participant on one stimulus. A latency is the time until something first happens, such as Time to first fixation. With a time range, latencies count from the start of the range. With **From when the AOI is visible**, Time to first fixation counts from the moment the AOI first became visible.

Where time 0 lies depends on the imported file:

| Imported from | Time 0 is | Is it the stimulus onset? |
| --- | --- | --- |
| Tobii Pro Lab project | the stimulus's first frame on the screen | yes |
| Tobii Pro Lab export (TSV) | halfway between the last gaze sample before the stimulus and the first gaze sample on it; two exceptions are below the table | yes, within half a sample interval |
| Tobii Pro Lab export, web pages | the `URLStart` event | yes |
| Tobii Pro Lab export, gaze mapped onto a Snapshot | the start of the marked interval | no |
| SMI BeGaze export or experiment folder | the start of the trial, one showing of a stimulus to one participant | yes |
| SMI BeGaze experiment folder, custom trial | the start of the custom trial | only if it was cut at the onset |
| Gazepoint | the 0 of the file's clock; a later stimulus starts later than 0 | no |
| Varjo | the first row with a time | no |
| Pupil Cloud | the start of the participant's first fixation | no |
| CSV, time series | the participant's first row on the stimulus | if the file starts there |
| CSV, timestamp and duration | the timestamp of the participant's first row on the stimulus | if the file starts there |
| CSV, From and To | the 0 of the times in the file | if the file counts from it |
| OGAMA | the first fixation; the file has no times, so each fixation is one step long | no |

A gaze sample is one measured gaze position. In a Tobii Pro Lab TSV export, time 0 differs from the table in two cases:

- The recording starts with the stimulus: time 0 is the first gaze sample.
- The stimulus follows a gap in the gaze samples: time 0 is half a sample interval before the first gaze sample on the stimulus.

Do not compare latencies between files whose time 0 differs. Where time 0 is the first fixation, Time to first fixation of the whole stimulus is always 0.

In every format, the end of a recording is the end of the participant's last eye movement on the stimulus, of any type. The time from there until the stimulus left the screen is not counted.

Times in a separate [event file](/docs/upload-data/events/) count from the same time 0.

## Fixations at the edge of a time range

A time range includes its start and not its end. Bins, the equal steps of time in a timeline, follow the same rules. The recurrence metrics are an exception: their bins are numbers of fixations.

How a fixation across the edge counts depends on the metric. In the example columns, one fixation on an AOI lasts from 900 to 1200 ms, with its midpoint at 1050 ms.

| Rule | Metrics | Range 0 to 1000 ms | Range 1000 to 2000 ms |
| --- | --- | --- | --- |
| Only the part inside is added | Absolute dwell time, Relative dwell time, Eye-movement time, Eye-movement time share, Event time, Event time share, Visible time, Heatmap overlap | 100 ms | 200 ms |
| Counted where its midpoint lies | Fixation count, Eye-movement count, Visit count (the midpoint of any one fixation of the visit) | 0 | 1 |
| Any part inside: its full length is used | Fixation duration, First fixation duration, Visit duration, Eye-movement duration, Event duration | 300 ms | 300 ms |
| Counted as present if any part is inside | Was fixated, AOIs fixated, Event count | present | present |
| In the sequence if any part is inside | Transitions, Transition probability, Transition relative frequency, Mean transition dwell time, Transition dwell sum, Returns, Transition similarity, Recurrence rate, Determinism, Laminarity | in the sequence | in the sequence |
| In the sequence if it starts inside | Levenshtein similarity, Needleman-Wunsch similarity | in the sequence | not in the sequence |
| Counted from the start of the range, 0 if in progress | Time to first fixation, Time to first eye movement, Time to first event | 900 ms | 0 ms |
| The length of the range itself | Trial duration | 1000 ms | 1000 ms |

- In the range 0 to 1000 ms, the example fixation makes Was fixated 100% while Fixation count is 0. Its **Min dwell** is compared with the part of the fixation inside the range.
- A visit is one or more fixations in a row on the same AOI. A visit across the edge keeps only the fixations that are at least partly in the range, each at full length.
- A visit across two bins counts in both if each bin holds the midpoint of one of its fixations. The bins of Visit count can therefore add up to more than the total.
- A transition is a step from one fixation to the next. It is in a bin only if both fixations are, at least in part. If the edge falls between the two fixations, the transition is in neither bin.
- An instant event or a fixation of 0 ms that lies exactly on an edge belongs to the range that starts there. At the very end of the recording, it belongs to the range that ends there.
- Only full bins are computed. A shorter rest at the end is left out.

A metric export always stops at time 0 and at the end of the recording. A plot does not, so the two can differ:

- When a recording stops before the **End** you set, a plot divides time shares by the whole range and shows the whole range as Trial duration. An export uses the time up to the end of the recording.
- Events can lie before time 0 or after the last eye movement. A plot of the whole recording includes them in full. An export leaves that part out, also without a time range.

> A recording lasts 4000 ms, and 3600 ms of it are fixations. With **End** at 10000 ms, the time share of fixations is 36% in a plot and 90% in an export.

To get the same number from both, leave **End** empty, or set it to a time when every recording still runs. For event metrics, set both **Start** and **End** inside every recording.

## Which AOI a fixation counts on

Most metrics count a fixation on every AOI it touches, so overlapping AOIs can add up to more than the whole stimulus.

An AOI counts fixations either by its outline or by marks from your file. An outline is the shape of the AOI, drawn on the picture or video. Marks are the AOI names that the eye tracker's software wrote for each fixation or gaze sample. What touching means:

- An outline on a still picture: the fixation's position is inside the outline. The whole fixation counts.
- An outline on a video: the fixation's position is tested in every frame. Only the time for which the outline covers the fixation is dwell time.
- Marks from your file: a marked fixation counts whole. When GazePlotter [classified the eye movements](/docs/workspace/classification/) itself, a fixation counts only for the time the marks cover.

If an outline on a video reaches a fixation in the middle of it, Time to first fixation is the start of the fixation, not the moment the outline arrived.

Sequence metrics need one AOI per fixation. They are the transition metrics, Returns, all similarities except Heatmap overlap, and the recurrence metrics. In them, a fixation belongs to the AOI it was on longest. If two AOIs have equal time, it belongs to the one it entered first. It counts as No AOI or Outside the stimulus only when more of its time was on no AOI than on any single AOI.

> A fixation lasts 300 ms, and a moving outline covers it for the first 100 ms. The AOI gets 100 ms of dwell time and 1 fixation. No AOI gets 200 ms and 0 fixations. In transitions the fixation is No AOI, because 200 ms is longer than 100 ms.

At the edge of a time range, only the part of the fixation inside the range decides which AOIs it is on. Levenshtein and Needleman-Wunsch similarity are the exception: there the whole fixation decides.

Sequence metrics are not computed on a stimulus where two shown AOIs share a fixation, that is, both hold it at the same time. A fixation that passes from one AOI to the other is not shared. GazePlotter checks all participants and the whole recording, whatever the plot shows. To get a value, pick an [AOI selection](/docs/workspace/aoi-library/) without one of the two.

## No AOI and Outside the stimulus

*No AOI* is gaze on the stimulus but on none of the shown AOIs. *Outside the stimulus* is gaze off the picture or video. Both are listed beside the AOIs.

- In counts, visits and durations, No AOI holds the fixations that touch no shown AOI and are not outside. In dwell time, No AOI also gets the part of a fixation that a moving outline does not cover.
- AOIs left out by an AOI selection count as No AOI.
- A fixation is outside when its position is off the picture, even if an outline reaches past the edge. On a video, a fixation wholly before the video starts or after it ends is outside too.
- Outside the stimulus needs a picture or video of known size. For a picture, it also needs gaze positions and where on the screen the picture was shown. For a video, the time when it was shown is enough. Where Outside the stimulus cannot be told, the entry is missing, and these fixations count as No AOI.
- A fixation off the picture that your file marks on an AOI counts on that AOI, not as outside. If the mark covers only a part of the fixation, that part counts on the AOI and the rest as outside.
- No AOI and Outside the stimulus are two places, so going from one to the other starts a new visit.
- **AOIs only** hides both entries and changes no other value. Relative dwell time still divides by all fixation time.

A fixation without a gaze position cannot be judged by an outline. On a stimulus where an AOI counts by outlines, such a fixation is left out of every AOI and fixation metric, also of the total for the whole stimulus. It stays in only if your file marks it on an AOI that counts by marks. A fixation that is left out does not end a visit. The eye-movement metrics count all fixations, with or without a gaze position. The [AOI library](/docs/workspace/aoi-library/) counts these fixations under **No gaze position**.

In sequence metrics, the setting **Fixations in no AOI** can take fixations on No AOI and Outside the stimulus out before anything is counted. Its options and defaults are under [Metrics](/docs/metrics/#fixations-in-no-aoi).

## Several occurrences of an event

An occurrence is one time that an event happened in a recording. A time range during an event takes either one occurrence or *Every* occurrence. With *Every*, the time between occurrences is left out, and each participant still has one value. A [metric export](/docs/export/metric-data/) can also write one row per occurrence.

| Metrics | With *Every* |
| --- | --- |
| Counts and times | summed over the occurrences. A fixation counts in the occurrence that holds its midpoint. An event counts in each occurrence it is in |
| Shares | the summed time divided by the summed length of the occurrences. Relative dwell time is divided by the summed fixation time |
| Fixation, Visit, Eye-movement and Event duration | taken over all occurrences together |
| Was fixated, AOIs fixated | judged over all occurrences together |
| Latencies, First fixation duration | from the first occurrence only. A first look in a later occurrence gives no value |
| Transition metrics, Returns, recurrence metrics | never between fixations of different occurrences. Transition shares and probabilities come from the summed counts |
| Heatmap overlap | one map from all occurrences |
| Levenshtein, Needleman-Wunsch and Transition similarity | not computed: "Scanpath similarity compares one stretch of gaze per participant. Choose one occurrence." |

> A task occurs twice, for 700 and 600 ms, with 3 and 2 fixations. With *Every*, Fixation count is 5 and Trial duration is 1300 ms.

- Overlapping occurrences are joined, so no time counts twice. An occurrence of 0 ms gives no time.
- A visit ends where its occurrence ends.
- A recording without the event is left out. So is a recording where the start and end marks of the event do not pair up. GazePlotter never uses the whole recording instead.
- A range that would begin before time 0 begins at 0.

## Empty and 0

A value is 0 when the participant was recorded and the thing did not happen. It is empty when there is nothing to measure. An empty value is an empty cell in an export, and it is in no mean.

| The participant | 0 | Empty |
| --- | --- | --- |
| never fixated the AOI | Absolute dwell time, Relative dwell time, Fixation count, Visit count, Was fixated | Fixation duration, First fixation duration, Visit duration, Time to first fixation |
| never fixated any AOI | AOIs fixated | for each AOI, the metrics in the row above |
| has no eye movement of the type | Eye-movement count, time and time share | Eye-movement duration, Time to first eye movement |
| has no such event | Event count, time and time share | Event duration, Time to first event |
| has no transition from A to B, but others from A | Transitions, Transition dwell sum, Returns, Transition probability, Transition relative frequency | Mean transition dwell time |
| has no transition from A | Transitions from A | Transition probability from A |
| has no transition at all | Transitions, Transition dwell sum, Returns | Transition probability, Transition relative frequency, Mean transition dwell time, Transition similarity |
| has no recurrence | Recurrence rate | Determinism, Laminarity |
| has fewer than 2 fixations in the sequence | none | Recurrence rate, Determinism, Laminarity |
| has no fixation time in the range | Absolute dwell time | Relative dwell time |

A participant without a fixation on a stimulus counts as not recorded there, even if the file has their other eye movements. They are in no mean and have no rows in a metric export. Three plots keep them:

- Event Comparison, if they have an event.
- Metric Timeline, if they have other eye movements. In counts and times they are 0 in every bin of their recording, and [these zeros are in the mean](/docs/visualizations/metric-timeline/#who-is-in-the-mean) of *Overlay*.
- Scanpath Similarity, if they have other eye movements.

Levenshtein and Needleman-Wunsch similarity are 0 when one of the two participants has no fixation in the sequence. They are empty when neither has one. Heatmap overlap is empty when one of the two has no fixation with a gaze position.

Some values cannot be known. They are empty, not 0:

- an AOI that is not on the stimulus, or is drawn only on other participants' videos
- Outside the stimulus, for a recording where it cannot be told
- where it is not known where on the screen the picture was shown:
  - every AOI that counts by outlines
  - No AOI, AOIs fixated and the visits of the whole stimulus
  - the sequence metrics, if they need an AOI that counts by outlines

When a recording ended before the time range starts, its counts and dwell time are 0, not empty. These zeros enter the mean. To find them, look for a Trial duration of 0 in an export. Timelines have no such zeros: a participant has bins only up to the end of their own recording.

## Across participants

Each participant first gets one value. These values are then combined.

- The mean is the default. Every participant with a value weighs the same. Zeros stay in and empty values drop out, so two means in one study can rest on different people.
- The total adds the values up. Transition Matrix and AOI Timeline offer it for Transitions, Transition dwell sum and Returns. AOI Timeline also offers it for Absolute dwell time, Fixation count and Visit count.
- A total grows with the number of participants, so do not compare totals of groups of different size.
- The total is the default for Transitions, Transition dwell sum and Returns. It is also the default for three ready-made metrics of AOI Timeline: *Time on AOI*, *Fixation count per AOI* and *Visit count per AOI*. To get the mean, change **Across participants** in the metric's settings.
- The mean of Was fixated is the percentage of participants who fixated the AOI.
- A similarity belongs to a pair of participants and is not averaged.

> Four participants look at an AOI for 0, 200, 400 and 600 ms. The mean dwell time is 300 ms, over four. Time to first fixation is a mean over three.

AOI Comparison, Eye-movement Comparison and Event Comparison combine Fixation, Visit, Eye-movement and Event duration differently. They draw every single fixation, visit, eye movement or event and average over all of them, so people with more of them weigh more. Every other plot of a metric uses one value per participant, and so does an export.

> One participant has four fixations of 200 ms, another has one of 400 ms. AOI Comparison shows a mean of 240 ms. The mean of the two exported values is 300 ms.

In a timeline, later bins average fewer participants, because recordings end at different times. For this reason alone, a total falls in later bins.
