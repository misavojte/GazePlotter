# Eye-tracking metrics and their units

GazePlotter computes 35 eye-tracking metrics: dwell time, counts, time to first fixation, transitions, recurrence, scanpath similarity, and measures of eye movements and events.

On this page: [All metrics](#all-metrics), [One value per AOI or one number](#one-value-per-aoi-or-one-number), [Time bins](#time-bins), [Add or change a metric](#add-or-change-a-metric), [Fixations in no AOI](#fixations-in-no-aoi), [Metrics that are not computed](#metrics-that-are-not-computed).

## All metrics

Each value below is for one participant on one stimulus. AOI means Area of Interest. The fourth column gives the value for an AOI the participant never looked at, or for something that never happened. A participant with no value is left out of every mean: a mean time to first fixation covers only those who looked. Other cases are under [Empty and 0](/docs/methods/counting/#empty-and-0).

| Metric | One value is | Unit | Never looked, or never happened | In time bins | Command-line id |
| --- | --- | --- | --- | --- | --- |
| [Absolute dwell time](/docs/metrics/durations/#absolute-dwell-time) | summed time of the fixations on the AOI | ms | 0 | yes | `absoluteTime` |
| [Relative dwell time](/docs/metrics/durations/#relative-dwell-time) | dwell time as a percentage of all fixation time | % | 0 | yes | `relativeTime` |
| [Fixation duration](/docs/metrics/durations/#fixation-duration) | mean duration of the fixations on the AOI | ms | no value | yes | `fixationDuration` |
| [First fixation duration](/docs/metrics/durations/#first-fixation-duration) | duration of the first fixation on the AOI | ms | no value | no | `firstFixationDuration` |
| [Visit duration](/docs/metrics/durations/#visit-duration) | mean duration of the visits to the AOI | ms | no value | yes | `visitDuration` |
| [Trial duration](/docs/metrics/durations/#trial-duration) | time from time 0 to the last record on the stimulus | ms | not per AOI | no | `trialDuration` |
| [Visible time](/docs/metrics/durations/#visible-time) | time the AOI was visible during the recording | ms | the time the AOI was visible; looking does not matter | no | `visibleTime` |
| [Time to first fixation](/docs/metrics/counts-latency/#time-to-first-fixation) | time until the first fixation on the AOI begins | ms | no value | no | `timeToFirstFixation` |
| [Fixation count](/docs/metrics/counts-latency/#fixation-count) | number of fixations on the AOI | count | 0 | yes | `fixationCount` |
| [Visit count](/docs/metrics/counts-latency/#visit-count) | number of visits to the AOI | count | 0 | yes | `visitCount` |
| [Was fixated](/docs/metrics/counts-latency/#was-fixated) | 100 if the AOI was fixated, else 0 | % | 0 | yes | `fixated` |
| [AOIs fixated](/docs/metrics/counts-latency/#aois-fixated) | number of different AOIs fixated | count | 0 | yes | `fixatedAoiCount` |
| [Transitions](/docs/metrics/transitions/#transitions) | number of steps from one fixation to the next, for each pair of AOIs | count | 0 | yes | `transitionCount` |
| [Transition probability](/docs/metrics/transitions/#transition-probability) | of the steps leaving an AOI, the percentage that go to the other | % | from the AOI: no value; to the AOI: 0 | yes | `transitionProbability` |
| [Transition relative frequency](/docs/metrics/transitions/#transition-relative-frequency) | the percentage of all steps that are from one AOI to the other | % | 0; no value if there is no step at all | yes | `transitionRelativeFrequency` |
| [Mean transition dwell time](/docs/metrics/transitions/#mean-transition-dwell-time) | mean time on the first AOI before a step to the other | ms | no value | yes | `transitionDwellMean` |
| [Transition dwell sum](/docs/metrics/transitions/#transition-dwell-sum) | summed time on the first AOI before steps to the other | ms | 0 | yes | `transitionDwellSum` |
| [Returns](/docs/metrics/transitions/#returns) | number of times gaze went from one AOI to another and straight back | count | 0 | yes | `returnCount` |
| [Recurrence rate](/docs/metrics/rqa/#recurrence-rate) | percentage of fixation pairs that are on the same AOI | % | 0; no value with fewer than 2 fixations in the sequence | yes | `rqaRec` |
| [Determinism](/docs/metrics/rqa/#determinism) | percentage of recurrent pairs that lie on diagonal lines | % | no value if no AOI recurs | yes | `rqaDet` |
| [Laminarity](/docs/metrics/rqa/#laminarity) | percentage of recurrent pairs that lie on vertical or horizontal lines | % | no value if no AOI recurs | yes | `rqaLam` |
| [Levenshtein similarity](/docs/metrics/scanpath-similarity/#levenshtein-similarity) | likeness of two participants' AOI sequences, by edit distance | 0 to 1 | per pair of participants, not per AOI | no | `scanpathLevenshteinSimilarity` |
| [Needleman-Wunsch similarity](/docs/metrics/scanpath-similarity/#needleman-wunsch-similarity) | likeness of two participants' AOI sequences, by alignment | 0 to 1 | per pair of participants, not per AOI | no | `scanpathNeedlemanWunschSimilarity` |
| [Transition similarity](/docs/metrics/scanpath-similarity/#transition-similarity) | likeness of two participants' mix of transitions | 0 to 1 | no value if one of them has no transition | no | `transitionSimilarity` |
| [Heatmap overlap](/docs/metrics/scanpath-similarity/#heatmap-overlap) | overlap of two participants' heatmaps | 0 to 1 | per pair of participants, not per AOI | no | `heatmapOverlap` |
| [Eye-movement count](/docs/metrics/eye-movement/#eye-movement-count) | number of eye movements of one type, such as saccades | count | 0 | yes | `movementCount` |
| [Eye-movement time](/docs/metrics/eye-movement/#eye-movement-time) | summed time of the eye movements of one type | ms | 0 | yes | `movementTime` |
| [Eye-movement time share](/docs/metrics/eye-movement/#eye-movement-time-share) | eye-movement time as a percentage of the recording | % | 0 | yes | `movementTimeShare` |
| [Eye-movement duration](/docs/metrics/eye-movement/#eye-movement-duration) | mean duration of the eye movements of one type | ms | no value | yes | `movementDuration` |
| [Time to first eye movement](/docs/metrics/eye-movement/#time-to-first-eye-movement) | time until the first eye movement of the type begins, such as saccadic latency | ms | no value | no | `movementLatency` |
| [Event count](/docs/metrics/events/#event-count) | number of times the event occurs | count | 0 | yes | `eventCount` |
| [Event time](/docs/metrics/events/#event-time) | summed time the event lasts | ms | 0 | yes | `eventTime` |
| [Event time share](/docs/metrics/events/#event-time-share) | event time as a percentage of the recording | % | 0 | yes | `eventTimeShare` |
| [Event duration](/docs/metrics/events/#event-duration) | mean duration of the event | ms | no value | yes | `eventDuration` |
| [Time to first event](/docs/metrics/events/#time-to-first-event) | time until the event first occurs | ms | no value | no | `eventLatency` |

GazePlotter has no metric of saccade amplitude, velocity or pupil size. How the values of several participants are combined is under [Across participants](/docs/methods/counting/#across-participants).

## One value per AOI or one number

A metric gives one value per item, such as per AOI, per event or per pair of AOIs, or it gives one number per participant. This form decides which plots can draw the metric.

| The metric gives | Plot of the whole range | Plot in time bins |
| --- | --- | --- |
| one value per AOI | [AOI Comparison](/docs/visualizations/aoi-comparison/) | [AOI Timeline](/docs/visualizations/aoi-timeline/) |
| one number per participant | [Stimulus Comparison](/docs/visualizations/stimulus-comparison/), [Metric Matrix](/docs/visualizations/metric-matrix/), [Metric Correlation](/docs/visualizations/metric-correlation/) | [Metric Timeline](/docs/visualizations/metric-timeline/) |
| one value per eye-movement type | [Eye-movement Comparison](/docs/visualizations/eye-movement-comparison/) | none; pick one type |
| one value per event | [Event Comparison](/docs/visualizations/event-comparison/) | none; pick one event |
| one value per pair of AOIs | [Transition Matrix](/docs/visualizations/transition-matrix/) | none; pick one AOI or one transition |
| one value per pair of participants | [Scanpath Similarity](/docs/visualizations/scanpath-similarity/) | none |

The [metric export](/docs/export/metric-data/) takes every form except one value per eye-movement type and one value per event. To export those, add the metric once for each type or event you need.

For a metric of AOIs, you choose the form in **What this produces** when you [add the metric](#add-or-change-a-metric). It offers only the forms that the plot you came from can draw. From AOI Comparison that is **Per AOI**. From Stimulus Comparison it is the forms that give one number. From the metric export it is all forms. Where only one form is possible, the choice is not shown.

| What this produces | Gives | Offered for |
| --- | --- | --- |
| **Per AOI** | one value for each AOI | every metric of an AOI |
| **One AOI** | the value at one AOI; no value on a stimulus without it | every metric of an AOI |
| **Whole stimulus** | one number from all fixations, also those on no AOI | Absolute dwell time, Fixation duration, First fixation duration, Visit duration, Fixation count, Visit count, Time to first fixation |
| **Highest / lowest AOI** | each participant's highest or lowest value among the AOIs, such as *First-reached AOI (min)*. An AOI at 0 counts, an AOI without a value is skipped, and No AOI is never taken | Absolute and Relative dwell time, Fixation count, Visit count, Was fixated, Time to first fixation |
| **AOI matrix** | every pair of AOIs | transition metrics |
| **From an AOI**, **To an AOI**, **Self-transitions** | one value per AOI: steps leaving one AOI, steps arriving at it, or steps within each AOI | transition metrics |
| **One transition** | one pair of AOIs | transition metrics |
| **Matrix summary** | one number for all pairs: *Max* or *Min*; for Transitions, Returns and Transition dwell sum also *Sum* and *Mean*. **Exclude self-transitions** leaves out steps within an AOI | transition metrics |

Eye-movement and event metrics have no such choice. A metric added in Eye-movement Comparison or Event Comparison gives a value for each type or event. A metric added anywhere else is for one type or event, which you pick in **Eye-movement type** or **Event**.

Trial duration, AOIs fixated and the recurrence metrics are always one number. The similarities are always per pair of participants.

Fixation, Visit, Eye-movement and Event duration have a **Summary** when they give one number: *Mean* (default), *Median*, *Max* or *Min* of the participant's fixations, visits, eye movements or events. With one value per AOI, type or event, the value is always the mean.

## Time bins

A metric in time bins has one value for each bin, an equal stretch of time such as 500 ms. AOI Timeline and Metric Timeline draw only metrics in bins. No other plot draws such a metric. A metric added from either timeline always has bins. The [metric export](/docs/export/metric-data/) writes bins only in its long format: there, tick **Over time** when you add the metric.

- **Bin (ms)** is the length of one bin, at least 100 ms.
- **Step (ms)** is the distance from the start of one bin to the start of the next. With Step equal to Bin, bins stand side by side. With a smaller Step they overlap, and the curve is smoother.
- Both start at 500 ms for a metric per AOI, and at 2000 ms for a metric that gives one number.
- Recurrence metrics have bins of fixations instead: **Bin (fixations)** and **Step (fixations)**, both 20 at first.

Only full bins are computed. A shorter rest at the end is left out. In overlapping bins one fixation counts several times, so the bins do not add up to the total. What happens to a fixation across the edge of a bin is under [Fixations at the edge of a time range](/docs/methods/counting/#fixations-at-the-edge-of-a-time-range).

## Add or change a metric

The metric library is the list of your study's metrics. Every plot and export uses this one list, and the study file saves it. A new study lists every metric of the table above, some in several versions. Only Visible time and Transition dwell sum have to be added. A study saved by an earlier version keeps its old list, so you may have to add newer metrics.

To add a metric:

1. Click a plot that can draw it, then **Edit metric library** under **Metric**. The [metric export](/docs/export/metric-data/) opens the library too.
2. Click **Add metric** and pick one. Metrics your data cannot give are folded at the end of the list, with [what is missing](#metrics-that-are-not-computed).
3. Set the parameters and **What this produces**. Under **Options**, set the AOI, type or event, the bins and [**Across participants**](/docs/methods/counting/#across-participants).
4. Give it a **Label** and click **Add metric**. The plot now draws it.

The library lists only the metrics this plot can draw. If a metric is missing, open the library from a plot of the form you need.

| To | Do this |
| --- | --- |
| Change a metric | Click **Edit**, then **Save changes**. Every plot that uses the metric changes |
| Change it in this plot only | Click **Edit**, then **Save as new**. The old metric stays, and this plot takes the new one |
| Start from an existing metric | Click **Duplicate** |
| Remove a metric | Click **Delete**. It is gone from the whole study, and other plots that use it ask for another metric. Undo brings it back |
| Change the order | Drag a metric by its handle. Lists and exports follow the order |

**Edit** cannot change whether a metric gives one value per AOI or one number, or whether it has bins. For that, add a new metric.

A plot of one metric lists the metric's settings under its name, on a line that begins *Parameters*. Report these settings with the number. The line also lists settings left at their default, with three exceptions: **Fixations in no AOI**, **From when the AOI is visible** and the mean across participants.

## Fixations in no AOI

**Fixations in no AOI** is a setting of every metric that reads fixations as a sequence, such as transitions. It decides whether fixations [on no AOI and outside the stimulus](/docs/methods/counting/#no-aoi-and-outside-the-stimulus) stay in the sequence.

- *Keep*: each stays in the sequence. No AOI and Outside the stimulus are separate steps.
- *Skip Outside the stimulus*: fixations off the picture or video are taken out. Those on no AOI stay.
- *Skip*: both are taken out.

They are taken out before anything else is counted. With *Skip*, the sequence A, no AOI, B is read as A, B, which is one transition from A to B.

| Metrics | Default | Reason |
| --- | --- | --- |
| Transition metrics, Returns, Transition similarity | *Keep* | They show where gaze went, and looking away is part of that |
| Levenshtein and Needleman-Wunsch similarity, the [ScanGraph export](/docs/export/scangraph/) | *Skip Outside the stimulus* | They compare the order of attention on the picture |
| Recurrence rate, Determinism, Laminarity, the [Recurrence Plot](/docs/visualizations/recurrence-plot/) by AOI | *Skip* | No AOI would count as one more AOI that recurs, and raise the values |

- Keep the default unless your question needs another one, and report the setting. A value other than the default stands on the *Parameters* line: *Fixations in no AOI kept*, *Fixations in no AOI skipped* or *Outside the stimulus skipped*.
- *Skip Outside the stimulus* needs a picture or video of known size. On a stimulus without one, it works as *Keep*.
- The option is offered for a metric only if some stimulus of the study has such a picture or video. The Recurrence Plot offers it only if the stimulus of its recording has one, and the ScanGraph export only if the exported stimulus has one.
- Where the option is not offered, a Levenshtein or Needleman-Wunsch metric left at its default shows *Keep*, and works as *Keep*.
- Attaching a picture can change the values of similarity metrics left at their default: they start to skip the fixations outside the picture. No message says so.
- **AOIs only** in a plot is different: it hides No AOI and Outside the stimulus, but the other values still count those fixations.

## Metrics that are not computed

Some metrics cannot be computed on some stimuli. A plot then shows a message instead of the figure. Plots and exports over several stimuli leave out only those stimuli and name them. Other metrics on the same stimulus, such as dwell time and counts, are computed as usual.

| Message | Metrics | What to do |
| --- | --- | --- |
| "Logo and Text share 12 fixations. This plot needs one AOI per fixation." | Transition metrics, Returns, all similarities except Heatmap overlap, recurrence metrics. Also the ScanGraph export and the Recurrence Plot by AOI | Make an [AOI selection](/docs/workspace/aoi-library/#aoi-selections) with only one of the two AOIs and pick it in **Areas of Interest**. Fixations on the other one then count as No AOI |
| "When Logo is visible on this stimulus is not known: it counts marks from a file and has no outline here." | [Visible time](/docs/metrics/durations/#visible-time), and [Time to first fixation](/docs/metrics/counts-latency/#time-to-first-fixation) with **From when the AOI is visible**, on a video | [Draw the AOI's outline](/docs/workspace/aoi-library/#video-stimuli) on the video, or [import it from an AOI file](/docs/workspace/aoi-library/#import-aoi-files). The AOI can go on counting its fixations by the marks. Or pick an AOI selection without the AOI |
| "Scanpath similarity compares one stretch of gaze per participant. Choose one occurrence." | Levenshtein, Needleman-Wunsch and Transition similarity, over *Every* occurrence of an event | Pick one occurrence |

Stimulus Comparison and Metric Matrix have no AOI selection. There, [join the two AOIs](/docs/workspace/aoi-library/#join-aois) if one AOI answers your question. Otherwise take the values from a [metric export](/docs/export/metric-data/) with only one of the two ticked under **AOIs**.

To see which AOIs share fixations, click **Import** and open **Current data**: the list **AOIs that share fixations** covers all stimuli. In the [AOI library](/docs/workspace/aoi-library/#aois-that-overlap), the page of an AOI names up to three of them under **Shares**.

A metric that no data of the study can give is not in a plot's list. **Add metric** shows it folded at the end of its list. Event metrics need [events](/docs/upload-data/events/). All other metrics need eye movements, and Heatmap overlap also needs gaze positions.
