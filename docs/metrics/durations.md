# Dwell time, fixation duration and visit duration

Dwell time is the summed duration of a participant's fixations on an Area of Interest (AOI), also called total fixation duration. A visit is one or more fixations in a row on the same AOI. Saccades, blinks and lost gaze are never added, neither to dwell time nor to a visit.

| Metric | One value is | Unit | Never looked at the AOI | Command-line id |
| --- | --- | --- | --- | --- |
| [Absolute dwell time](#absolute-dwell-time) | the summed time of the participant's fixations on the AOI | ms | 0 | `absoluteTime` |
| [Relative dwell time](#relative-dwell-time) | dwell time as a percentage of all the participant's fixation time | % | 0 | `relativeTime` |
| [Fixation duration](#fixation-duration) | the mean duration of the participant's fixations on the AOI | ms | no value | `fixationDuration` |
| [First fixation duration](#first-fixation-duration) | the duration of the first fixation on the AOI | ms | no value | `firstFixationDuration` |
| [Visit duration](#visit-duration) | the mean duration of the participant's visits to the AOI | ms | no value | `visitDuration` |
| [Trial duration](#trial-duration) | the recorded part of the time range, from time 0 to the end of the recording | ms | their trial duration; the metric is not per AOI | `trialDuration` |
| [Visible time](#visible-time) | the time the AOI was visible while the participant was recorded | ms | the time the AOI was visible; looking does not matter | `visibleTime` |

A participant without any fixation on the stimulus is left out of all seven metrics. Metric Timeline is [the one exception](/docs/methods/counting/#empty-and-0).

For fixation duration and visit duration, [the mean in AOI Comparison is not the mean of the exported values](#mean-in-aoi-comparison-and-mean-of-exported-values).

A fixation [without a gaze position](/docs/methods/counting/#no-aoi-and-outside-the-stimulus) cannot be placed in an outline, the shape of an AOI drawn on the picture or video. On a stimulus where an AOI counts by its outline, such fixations are left out of every metric on this page except Trial duration and Visible time.

Three formats give no real fixation durations:

- Varjo and time-series CSV files hold no fixations. GazePlotter reads each run of gaze samples on one AOI as one fixation. Do not report the length of such a run as a fixation duration.
- OGAMA files hold no times, so each fixation is read as 1 ms long. Relative dwell time is then the share of fixations. The other metrics on this page have no meaning.

The comparisons with Tobii Pro Lab and SMI BeGaze below are of the definitions in their manuals, not of exported values. What was checked is in [Validation](/docs/advanced/validation/).

## Absolute dwell time

Absolute dwell time is the summed duration of a participant's fixations on an AOI. The saccades, blinks and lost gaze between them are not counted. When an outline moves on a video, only the part of each fixation that the outline covers is added.

- Unit: ms.
- At the edge of a time range or bin (an equal step of time in a timeline): only the part inside is added.
- Overlapping AOIs: a fixation on two AOIs counts on both. The AOIs can then add up to more than the participant's fixation time.
- No value when: [the value cannot be known for the participant](/docs/methods/counting/#empty-and-0), for example when the AOI is drawn only on another participant's video. An AOI the participant did not look at is 0.
- Across participants: the mean of one value per participant, zeros included. [AOI Timeline](/docs/visualizations/aoi-timeline/) also offers the total, **Sum (total)**, which its ready-made metric *Time on AOI* uses.
- Parameters: none.

Tobii Pro Lab's *Total duration of fixations* has the same definition ([manual 1.162](https://s3.amazonaws.com/lynx.tobii/TobiiProLab_1_162_UserManual.pdf), page 107). The manual does not say whether a fixation cut by the interval is added in full or in part.

In SMI BeGaze the same measure is *Fixation time [ms]*. BeGaze's *Dwell time [ms]* also adds the saccades that hit the AOI, so it is as long or longer ([manual 3.4](https://psychologie.unibas.ch/fileadmin/user_upload/psychologie/Forschung/N-Lab/SMI_BeGaze_Manual.pdf), pages 249 and 263). A glance, in both programs, also includes the saccade into the AOI. GazePlotter has no metric that adds saccades to the time on an AOI.

## Relative dwell time

Relative dwell time is the dwell time on an AOI as a percentage of all the participant's fixation time. All fixation time includes fixations on no AOI and outside the picture or video.

> Relative dwell time = 100 × absolute dwell time on the AOI / summed duration of all the participant's fixations

Both numbers come from the same time range or bin. Saccades, blinks and lost gaze are not in the divisor, so the value is not a share of the trial.

- Unit: %.
- At the edge of a time range or bin: only the part inside is added, in both numbers.
- Overlapping AOIs: a fixation on two AOIs counts on both, so the percentages can add up to more than 100%.
- No value when: the participant has no fixation time within the time range or bin, or the dwell time [cannot be known](/docs/methods/counting/#empty-and-0). An AOI the participant did not look at is 0.
- Across participants: the mean of the participants' percentages. Each participant weighs the same, however long they were recorded.
- Parameters: none.

An AOI selection does not change the percentages of the AOIs it keeps. Fixations on the AOIs it leaves out count as No AOI and stay in the divisor. Hiding No AOI with **AOIs only** does not change them either.

An AOI shown for a short time has a small percentage. To compare AOIs shown for different lengths of time, divide absolute dwell time by [Visible time](#visible-time) in the exported table.

SMI BeGaze divides differently. Its *Dwell time [%]* and *Fixation time [%]* are shares of the length of the time window, cut at the end of the trial ([manual 3.4](https://psychologie.unibas.ch/fileadmin/user_upload/psychologie/Forschung/N-Lab/SMI_BeGaze_Manual.pdf), page 263).

## Fixation duration

Fixation duration is the mean duration of a participant's fixations on an AOI. Each fixation counts with its full length, also when a moving outline covers only part of it.

- Unit: ms.
- At the edge of a time range or bin: any part inside: its full length is used, also for a fixation that began before the range or ends after it.
- Overlapping AOIs: a fixation on two AOIs counts on both.
- No value when: the participant has no fixation on the AOI within the time range or bin.
- Across participants: the mean of one value per participant. Participants without a fixation on the AOI are left out. AOI Comparison instead [averages over all fixations](#mean-in-aoi-comparison-and-mean-of-exported-values).
- Parameters: **Summary**: *Mean* (default), *Median*, *Max* or *Min*. It is offered when the metric is set to **One AOI** or **Whole stimulus**. With **Per AOI** the value is always the mean.

Fixation durations depend on how the fixations were classified. Compare only recordings with the same [classification](/docs/workspace/classification/).

Tobii Pro Lab can leave out partial fixations, such as those cut by the start or end of the interval ([manual 1.162](https://s3.amazonaws.com/lynx.tobii/TobiiProLab_1_162_UserManual.pdf), pages 103 and 107). GazePlotter has no such setting.

## First fixation duration

First fixation duration is the duration of a participant's first fixation on an AOI. The fixation counts with its full length, also when a moving outline covers only part of it. For when that fixation began, use [Time to first fixation](/docs/metrics/counts-latency/#time-to-first-fixation).

- Unit: ms.
- At the edge of a time range: any part inside: its full length is used. The first fixation is the first one at least partly in the range. When the time range covers *Every* occurrence of an event (each time it happened), only the first occurrence is read.
- Overlapping AOIs: one fixation can be the first on two AOIs.
- No value when: the participant never fixated the AOI within the time range.
- Across participants: the mean over those who fixated the AOI. Report how many they are.
- Parameters: none. The metric is not offered in time bins.

## Visit duration

Visit duration is the mean duration of a participant's visits to an AOI. The duration of one visit is the sum of its fixations, without the saccades, blinks and lost gaze between them. Each fixation adds its full length, also when a moving outline covers only part of it. A visit can therefore be longer than the dwell time on the same AOI.

Where a visit begins and ends is under [Visit count](/docs/metrics/counts-latency/#visit-count).

- Unit: ms.
- At the edge of a time range or bin: any part inside: its full length is used, for each fixation of the visit. Fixations of the visit that lie wholly outside are left out. With *Every* occurrence of an event, a visit ends where its occurrence ends.
- Overlapping AOIs: a fixation on two AOIs belongs to a visit of each.
- No value when: the participant has no visit to the AOI within the time range or bin. **Whole stimulus** also has no value where AOIs count by outlines and it is not known where on the screen the picture was shown.
- Across participants: the mean of one value per participant. Participants without a visit are left out. AOI Comparison instead [averages over all visits](#mean-in-aoi-comparison-and-mean-of-exported-values).
- Parameters: **Summary**, as for [Fixation duration](#fixation-duration).

With **Whole stimulus**, a visit is a run of fixations on the same AOI or AOIs. Runs on no AOI and outside the stimulus count as visits too.

A visit of several fixations is shorter in GazePlotter than in Tobii Pro Lab. Pro Lab counts all data from the start of the first fixation to the end of the last, saccades, blinks and invalid data included ([manual 1.162](https://s3.amazonaws.com/lynx.tobii/TobiiProLab_1_162_UserManual.pdf), page 108). Two fixations of 200 ms and 300 ms with a saccade of 40 ms between them are a visit of 500 ms in GazePlotter and of 540 ms in Pro Lab. A visit of one fixation is the same in both.

## Mean in AOI Comparison and mean of exported values

For fixation duration and visit duration, [AOI Comparison](/docs/visualizations/aoi-comparison/) averages over every fixation or visit of all participants. The [exported table](/docs/export/metric-data/) holds one mean per participant. In the figure, a participant with many fixations weighs more. In the mean of the exported values, every participant weighs the same.

In the demo study, for the AOI *Visitor face* on *Yarbus Free viewing* (13 participants):

| Metric | Mean in AOI Comparison | Mean of the 13 exported values |
| --- | --- | --- |
| Fixation duration | 361 ms, over 55 fixations | 369 ms |
| Visit duration | 423 ms, over 47 visits | 435 ms |

- Say in the paper whether the mean is over fixations or over participants.
- To draw the mean over participants, set the metric to **One AOI** and use [Stimulus Comparison](/docs/visualizations/stimulus-comparison/). It has one dot per participant.
- To get the mean of the figure from the table, weight each participant's value by *Fixation count* or *Visit count*. This is exact only without a time range.

The other metrics in AOI Comparison have one value per participant, so their mean is the mean of the exported values.

## Trial duration

Trial duration is the recorded part of the time range: from time 0 to the end of the recording, or less within a narrower range. It includes saccades, blinks and lost gaze. The end is where the stimulus left the screen when the file records it (an SMI BeGaze experiment folder), and otherwise the end of the participant's last record on the stimulus. Events never move it. See [Time 0 and the end of a recording](/docs/methods/counting/#time-0-and-the-end-of-a-recording).

- Unit: ms.
- At the edge of a time range: the length of the range, up to the end of the recording. A recording that ended before the range starts has no value and is left out.
- Overlapping AOIs: no effect, AOIs are not read.
- No value when: never.
- Across participants: the mean of one value per participant.
- Parameters: none. The metric is not offered in time bins.

When trials differ in length, divide counts by trial duration in the exported table, for example to get fixations per second. Lost gaze is part of trial duration, so a recording with much data loss gets a lower rate.

In a file that holds only fixations, the last record is the last fixation. Where time 0 is the first fixation, as in Pupil Cloud files, the time before that fixation does not count either.

## Visible time

Visible time is how long an AOI was visible while the participant was recorded. It reads no fixations, so it has a value also for a participant who never looked at the AOI. A new study does not list it: add it in the [metric library](/docs/metrics/#add-or-change-a-metric).

- On a still picture, or a stimulus without a picture or video, every AOI is visible for the whole trial. Visible time then equals [Trial duration](#trial-duration).
- On a video, an AOI with an outline is visible while the video plays, except where the outline is marked hidden. The time before the video starts, set by **Starts at** in the [stimuli library](/docs/workspace/stimuli-library/#pictures-and-videos), does not count.
- An AOI joined from several AOIs is visible while any of them is.

An outline counts as visible from the video's first frame, even if its first keyframe comes later. A keyframe is a moment for which the shape and place of the outline are stored. To make an outline appear later, use **Hide from here** and **Show from here**, described under [Video stimuli](/docs/workspace/aoi-library/#video-stimuli). [Time to first fixation](/docs/metrics/counts-latency/#time-to-first-fixation) with **From when the AOI is visible** starts its clock at the same moment.

- Unit: ms.
- At the edge of a time range: only the part inside is added, up to the participant's last record.
- Overlapping AOIs: no effect, each AOI has its own visible time.
- No value when: [the value cannot be known for the participant](/docs/methods/counting/#empty-and-0). No AOI and Outside the stimulus never have a value. An AOI that was never visible is 0.
- Across participants: the mean of one value per participant.
- Parameters: none. The metric is not offered in time bins.

Visible time is [not computed](/docs/metrics/#metrics-that-are-not-computed) on a video where an AOI has no outline and counts only marks from your file, such as Tobii AOI hits. Draw the outline, or pick an AOI selection without that AOI.

SMI BeGaze's *Visible time [ms]* is also the summed time an AOI was visible within the time window ([manual 3.4](https://psychologie.unibas.ch/fileadmin/user_upload/psychologie/Forschung/N-Lab/SMI_BeGaze_Manual.pdf), page 262).
