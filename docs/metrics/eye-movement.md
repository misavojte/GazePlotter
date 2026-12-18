# Saccade, fixation and blink metrics

Eye-movement metrics measure each type of eye movement in a recording, such as fixations, saccades or blinks: how many there were, how long they lasted, and when the first one began. For saccades, the time to the first one is the saccadic latency. The metrics do not read Areas of Interest (AOIs).

| Metric | One value, for one type, is | Unit | The participant has no eye movement of the type | Command-line id |
| --- | --- | --- | --- | --- |
| [Eye-movement count](#eye-movement-count) | the number of eye movements of the type | count | 0 | `movementCount` |
| [Eye-movement time](#eye-movement-time) | the summed time of the eye movements of the type | ms | 0 | `movementTime` |
| [Eye-movement time share](#eye-movement-time-share) | eye-movement time as a percentage of the recording | % | 0 | `movementTimeShare` |
| [Eye-movement duration](#eye-movement-duration) | the mean duration of the eye movements of the type | ms | no value | `movementDuration` |
| [Time to first eye movement](#time-to-first-eye-movement) | the time until the first eye movement of the type begins | ms | no value | `movementLatency` |

A participant without any fixation on the stimulus is left out of all five metrics, also when the file has their other eye movements.

Fixations [without a gaze position](/docs/methods/counting/#no-aoi-and-outside-the-stimulus) count here. The number of fixations can therefore be higher than in [Fixation count](/docs/metrics/counts-latency/#fixation-count).

GazePlotter does not compute the amplitude, velocity or direction of saccades, or pupil size.

## Which types there are

The types come from the eye tracker's software or from GazePlotter's own [classification](/docs/workspace/classification/). Types joined under one name in the [eye-movement type library](/docs/workspace/eye-movement-type-library/) are measured as one.

- Some files hold fixations only, such as a list of fixations in CSV. If no file of the study has saccades, there is no type *Saccade*.
- If only some recordings of a study can have saccades, the others count as 0 and lower the mean. Pick a [selection of participants](/docs/workspace/participant-library/#participant-selections) who have them.
- GazePlotter's I2MC classification finds fixations and no saccades. If you switch to it, a *Saccade* type that was there before stays: 0 in count, time and share, and no value in duration and latency.
- *EyesNotFound* is time without gaze. It can be a blink or lost tracking, so do not report it as a number of blinks.

## Where to see the values

[Eye-movement Comparison](/docs/visualizations/eye-movement-comparison/) draws all types side by side. The other plots and the [metric export](/docs/export/metric-data/) need a metric for a single type:

1. Open the [metric library](/docs/metrics/#add-or-change-a-metric) from the plot that should draw the metric, or from the metric export. Do not open it from Eye-movement Comparison: there a new metric covers all types.
2. Click **Add metric** and pick one, such as Eye-movement count.
3. Under **Options**, pick *Saccade* in **Eye-movement type**.

Stimulus Comparison, Metric Matrix and Metric Correlation can draw such a metric. Metric Timeline can draw it with [time bins](/docs/metrics/#time-bins). Time to first eye movement has no time bins.

## Eye-movement count

Eye-movement count is the number of eye movements of one type, for example the number of saccades.

- Unit: count.
- At the edge of a time range or bin (an equal step of time in a timeline): counted where its midpoint lies.
- Overlapping AOIs: no effect, AOIs are not read.
- No value when: the study has no such type. A participant without one is 0.
- Across participants: the mean of one value per participant, zeros included.
- Parameters: none.

Longer recordings have more eye movements. For a rate, divide by [Trial duration](/docs/metrics/durations/#trial-duration) in the exported table.

> In the demo study, on *Yarbus Free viewing*, the 13 participants made 613 saccades, 47.2 each on average.

Tobii Pro Lab's *Number of saccades* counts only whole saccades: those wholly inside the interval, with a fixation before and after ([manual 1.162](https://s3.amazonaws.com/lynx.tobii/TobiiProLab_1_162_UserManual.pdf), pages 103 and 110). GazePlotter counts every saccade, so its number can be higher.

## Eye-movement time

Eye-movement time is the summed duration of a participant's eye movements of one type. For *Fixation* it is all fixation time, whether on an AOI or not.

- Unit: ms.
- At the edge of a time range or bin: only the part inside is added.
- Overlapping AOIs: no effect, AOIs are not read.
- No value when: the study has no such type. A participant without one is 0.
- Across participants: the mean of one value per participant, zeros included.
- Parameters: none.

## Eye-movement time share

Eye-movement time share is the time of one type as a percentage of the recording, or of the time range or bin.

> Eye-movement time share = 100 × time of the type / length of the recording

The length of the recording runs from [time 0 to the end of the last eye movement](/docs/methods/counting/#time-0-and-the-end-of-a-recording). It includes moments for which the file has no eye movement at all, so the types can add up to less than 100%.

- Unit: %.
- At the edge of a time range or bin: only the part inside is added. The divisor is the length of the range or bin.
- Overlapping AOIs: no effect, AOIs are not read.
- No value when: the study has no such type, or the recording or range has no length. A participant without the type is 0.
- Across participants: the mean of the participants' percentages. Each participant weighs the same.
- Parameters: none.

If a recording stops before the **End** you set, a plot divides by the whole range. An export divides by the part up to the end of the recording, so [the two values differ](/docs/methods/counting/#fixations-at-the-edge-of-a-time-range).

> In the demo study, on *Yarbus Free viewing*, fixations take 86.9% of the time, saccades 10.8%, and *EyesNotFound* 2.2%.

## Eye-movement duration

Eye-movement duration is the mean duration of a participant's eye movements of one type, for example the mean saccade duration.

- Unit: ms.
- At the edge of a time range or bin: any part inside: its full length is used.
- Overlapping AOIs: no effect, AOIs are not read.
- No value when: the participant has no eye movement of the type within the time range or bin.
- Across participants: the mean of one value per participant. Participants without the type are left out. Eye-movement Comparison instead [averages over all eye movements](/docs/methods/counting/#across-participants), so people with more of them weigh more.
- Parameters: **Summary**, only in a metric for a single type: *Mean* (default), *Median*, *Max* or *Min* of the participant's eye movements.

> In the demo study, on *Yarbus Free viewing*, the mean saccade duration is 33.4 ms over 13 participants, and 33.2 ms over all 613 saccades.

## Time to first eye movement

Time to first eye movement is the time from [time 0](/docs/methods/counting/#time-0-and-the-end-of-a-recording) to the start of the first eye movement of one type. With a time range, it counts from the start of the range. For *Saccade* it is the time to first saccade, also called saccadic latency.

- Unit: ms.
- At the edge of a time range: counted from the start of the range, 0 if in progress. When the time range covers *Every* occurrence of an event, only the first occurrence is read.
- Overlapping AOIs: no effect, AOIs are not read.
- No value when: the participant has no eye movement of the type within the time range. A participant without one never gets 0.
- Across participants: the mean over those who have the type. Report how many they are.
- Parameters: none. The metric is not offered in time bins.

In a new study, the ready-made metric is set to *Fixation*. For saccadic latency outside Eye-movement Comparison, click **Edit** on it and pick *Saccade* in **Eye-movement type**.

> In the demo study, on *Yarbus Free viewing*, the time to first saccade is 174 ms on average and 133 ms in the median, over 13 participants.

### When it is a saccadic latency

- Time 0 must be the stimulus onset. For Tobii Pro Lab and SMI BeGaze data it is, except for gaze mapped onto a Snapshot in Pro Lab and custom trials cut at another moment in BeGaze. In a Tobii TSV export, time 0 is exact to half a sample interval. For other formats, see [time 0](/docs/methods/counting/#time-0-and-the-end-of-a-recording).
- For a target that appears later, set the **Start** of the time range to an event that marks it.
- If a recording opens during a saccade, the value is 0. That saccade is not a response to the stimulus.
- If time 0 is the first record and the recording opens with a fixation, the value is the duration of that fixation.
- GazePlotter does not leave out saccades that came too early to be a response. Choose a limit, apply it in the exported table, and report it.
- The start of a saccade depends on the classification. Compare only recordings classified the same way.
- In an SMI BeGaze export, a row with an empty category is read as a saccade. Such a row near the start makes the value too short.

A few long latencies pull the mean up. To see the median, set **Statistical overlay** to *Boxplot* in Eye-movement Comparison.

If your files have no saccades, the nearest measure is [Time to first fixation](/docs/metrics/counts-latency/#time-to-first-fixation) on the AOI people should look at. It ends when the saccade lands, so it is longer by the duration of the saccade.

Tobii Pro Lab calls this measure *Time to first saccade* ([manual 1.162](https://s3.amazonaws.com/lynx.tobii/TobiiProLab_1_162_UserManual.pdf), page 111). Pro Lab leaves out a saccade already in progress at the start (page 103), where GazePlotter gives 0. *Saccade latency* in SMI BeGaze is a different measure: the time between the end of one saccade and the start of the next ([manual 3.4](https://psychologie.unibas.ch/fileadmin/user_upload/psychologie/Forschung/N-Lab/SMI_BeGaze_Manual.pdf), page 249). Only the definitions in the manuals were compared, not exported values.
