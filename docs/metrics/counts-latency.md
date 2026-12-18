# Time to first fixation, fixation count and visit count

Time to first fixation (TTFF) says how soon a participant looked at an Area of Interest (AOI). Fixation count and visit count say how often, and Was fixated says whether they looked at all.

| Metric | One value is | Unit | Never looked at the AOI | Command-line id |
| --- | --- | --- | --- | --- |
| [Time to first fixation](#time-to-first-fixation) | the time until the participant's first fixation on the AOI begins | ms | no value | `timeToFirstFixation` |
| [Fixation count](#fixation-count) | the number of the participant's fixations on the AOI | count | 0 | `fixationCount` |
| [Visit count](#visit-count) | the number of times the participant came to the AOI | count | 0 | `visitCount` |
| [Was fixated](#was-fixated) | 100 if the participant fixated the AOI, else 0 | % | 0 | `fixated` |
| [AOIs fixated](#aois-fixated) | the number of different AOIs the participant fixated | count | not per AOI; 0 if no AOI was fixated | `fixatedAoiCount` |

A mean time to first fixation leaves out everyone who never looked at the AOI. The other four metrics count them as 0.

A participant without any fixation on the stimulus is left out of all five metrics. Metric Timeline is [the one exception](/docs/methods/counting/#empty-and-0).

The comparisons with Tobii Pro Lab and SMI BeGaze below are of the definitions in their manuals, not of exported values. What was checked is in [Validation](/docs/advanced/validation/).

## Time to first fixation

Time to first fixation is the time from [time 0](/docs/methods/counting/#time-0-and-the-end-of-a-recording) to the start of the participant's first fixation on an AOI. With a time range, it counts from the start of the range. Other names are first fixation latency, and entry time in SMI BeGaze.

For Tobii Pro Lab and SMI BeGaze data, time 0 is the stimulus onset. The exceptions are gaze mapped onto a Snapshot in Pro Lab, and custom trials cut at another moment in BeGaze. For other formats, see [the table by format](/docs/methods/counting/#time-0-and-the-end-of-a-recording).

- Unit: ms.
- At the edge of a time range: counted from the start of the range, 0 if in progress. A fixation on the AOI that began before the range and still lasts at its start gives 0. When the time range covers *Every* occurrence of an event (each time it happened), only the first occurrence is read.
- Overlapping AOIs: one fixation can be the first on two AOIs.
- No value when: the participant never fixated the AOI within the time range, or [the value cannot be known for the participant](/docs/methods/counting/#empty-and-0). A participant who did not look never gets 0 or -1.
- Across participants: the mean over those who fixated the AOI.
- Parameters: [**From when the AOI is visible**](#aois-that-appear-during-a-video), off by default. The metric is not offered in time bins.

The value is always the start of a fixation. If a fixation is on the AOI only for its later part, for example because a moving outline arrives during it, the AOI still gets the start of that fixation.

**Whole stimulus** gives the time to the first fixation anywhere, also on no AOI. It is 0 when the recording starts during a fixation. For the time to the first fixation on any AOI, use *First-reached AOI (min)* under **Highest / lowest AOI**.

### Who is in the mean

An AOI that few people found can look as if it was found fast. Read the mean together with [Was fixated](#was-fixated), and report how many participants the mean rests on.

In the demo study, on *Yarbus Estimate ages* (13 participants):

| AOI | Mean time to first fixation | Was fixated |
| --- | --- | --- |
| *Visitor body* | 3790 ms, over 7 participants | 54% |
| *Children faces* | 4593 ms, over 13 participants | 100% |

*Visitor body* has the shorter time, but 6 of 13 participants never looked at it.

Compare the same AOI between groups rather than AOIs of different size or place.

### AOIs that appear during a video

On a video, an AOI that appears late looks slow to be found. Turn on **From when the AOI is visible** to count each AOI from the moment it first became visible within the time range. The plot then adds *from AOI visible* to the name of the metric.

- A fixation that is already on the AOI when it appears gives 0.
- An AOI that was never visible has no value, and so has an AOI that was visible and never fixated.
- If the AOI disappears and comes back, the clock still starts at its first appearance.
- No AOI and Outside the stimulus have no value. **Whole stimulus** still counts from time 0 or the start of the range.
- **Highest / lowest AOI** is not offered, because the clocks of the AOIs start at different moments.

The setting needs outlines on the video, drawn or read from an AOI file. With marks from a gaze file alone, the metric is [not computed](/docs/metrics/#metrics-that-are-not-computed). If your file has an event for each appearance, you can use the event instead: set the **Start** of the time range to it, one AOI at a time.

> In the demo study, the AOI *GIS* on *Promo video* appears at 6500 ms. Its mean time to first fixation is 7038 ms, over 6 of 13 participants. With **Start** at the event *GIS visible* it is 538 ms.

### Time to first fixation in Tobii Pro Lab and SMI BeGaze

Tobii Pro Lab's *Time to first fixation* is "the time to the first fixation inside an AOI during an interval" ([manual 1.162](https://s3.amazonaws.com/lynx.tobii/TobiiProLab_1_162_UserManual.pdf), page 107). The manual does not say what it gives for a fixation already in progress. Its *Time to first Glance* counts to the saccade into the AOI and is shorter (page 108).

SMI BeGaze's *Entry Time [ms]* is the start time of the first fixation to enter the AOI, counted from the start of the trial. An AOI that was not hit has "-" ([manual 3.4](https://psychologie.unibas.ch/fileadmin/user_upload/psychologie/Forschung/N-Lab/SMI_BeGaze_Manual.pdf), pages 249, 261 and 263).

## Fixation count

Fixation count is the number of a participant's fixations on an AOI. A fixation that a moving outline covers only in part counts as 1. On a stimulus where an AOI counts by its outline, a fixation [without a gaze position](/docs/methods/counting/#no-aoi-and-outside-the-stimulus) is not counted.

- Unit: count.
- At the edge of a time range or bin (an equal step of time in a timeline): counted where its midpoint lies.
- Overlapping AOIs: a fixation on two AOIs counts on both, so the AOIs can add up to more than **Whole stimulus**.
- No value when: [the value cannot be known for the participant](/docs/methods/counting/#empty-and-0). An AOI the participant did not look at is 0.
- Across participants: the mean of one value per participant, zeros included. [AOI Timeline](/docs/visualizations/aoi-timeline/) also offers the total, **Sum (total)**, which its ready-made metric *Fixation count per AOI* uses.
- Parameters: none.

Longer recordings have more fixations. When trials differ in length, divide the count by [Trial duration](/docs/metrics/durations/#trial-duration) in the exported table.

Fixation count depends on how the fixations were classified. Compare only recordings with the same [classification](/docs/workspace/classification/).

The same measure is *Number of fixations* in Tobii Pro Lab ([manual 1.162](https://s3.amazonaws.com/lynx.tobii/TobiiProLab_1_162_UserManual.pdf), page 107) and *Fixation count* in SMI BeGaze ([manual 3.4](https://psychologie.unibas.ch/fileadmin/user_upload/psychologie/Forschung/N-Lab/SMI_BeGaze_Manual.pdf), page 262).

## Visit count

Visit count is the number of a participant's visits to an AOI. A visit is one or more fixations in a row on the AOI. It ends when the next fixation is not on the AOI. A saccade, a blink or lost gaze does not end a visit, however long it lasts.

> Fixations on A, A, B, A, no AOI, A are 3 visits to A, 1 visit to B and 1 visit to No AOI.

- Unit: count.
- At the edge of a time range or bin: counted where its midpoint lies. A visit counts in every range or bin that holds the midpoint of at least one of its fixations. A visit across two bins therefore counts in both, and the bins can add up to more than the total. With *Every* occurrence of an event, a visit ends where its occurrence ends.
- Overlapping AOIs: a fixation on two AOIs belongs to a visit of each.
- No value when: [the value cannot be known for the participant](/docs/methods/counting/#empty-and-0). An AOI the participant did not look at is 0. **Whole stimulus** also has no value where AOIs count by outlines and it is not known where on the screen the picture was shown.
- Across participants: the mean of one value per participant, zeros included. [AOI Timeline](/docs/visualizations/aoi-timeline/) also offers the total, **Sum (total)**, which its ready-made metric *Visit count per AOI* uses.
- Parameters: none.

With **Whole stimulus**, a visit is a run of fixations on the same AOI or AOIs. Runs on no AOI and outside the stimulus count as visits too.

The number of revisits is the visit count minus 1, for participants who looked at the AOI.

The same measure is *Number of Visits* in Tobii Pro Lab ([manual 1.162](https://s3.amazonaws.com/lynx.tobii/TobiiProLab_1_162_UserManual.pdf), page 108). SMI BeGaze calls it *Glances count*, and its *Revisits* is the glances count minus 1 ([manual 3.4](https://psychologie.unibas.ch/fileadmin/user_upload/psychologie/Forschung/N-Lab/SMI_BeGaze_Manual.pdf), page 262).

## Was fixated

Was fixated is 100 for a participant who fixated the AOI and 0 for one who did not. Its mean is the percentage of participants who looked at the AOI, also called hit ratio or noticed rate.

- Unit: %.
- At the edge of a time range or bin: counted as present if any part is inside. **Min dwell (ms)** is compared with the part inside. Was fixated can therefore be 100% in a range where Fixation count is 0.
- Overlapping AOIs: a fixation on two AOIs counts on both.
- No value when: [the value cannot be known for the participant](/docs/methods/counting/#empty-and-0). An AOI the participant did not look at is 0.
- Across participants: the percentage of participants who fixated the AOI.
- Parameters: **Min fixations** (default 1) and **Min dwell (ms)** (default 0). The AOI counts as fixated only when the participant reaches both. In time bins, both are compared with each bin alone.

Use **Min dwell (ms)** when a brief pass over the AOI should not count as looking. Report both settings.

Under **Highest / lowest AOI**, *At least one AOI (max)* is 100 if the participant fixated any AOI. *Every AOI (min)* is 100 if they fixated all of them.

SMI BeGaze's *Hit Ratio* is the number and percentage of subjects who looked at the AOI at least once ([manual 3.4](https://psychologie.unibas.ch/fileadmin/user_upload/psychologie/Forschung/N-Lab/SMI_BeGaze_Manual.pdf), page 219).

## AOIs fixated

AOIs fixated is the number of different AOIs a participant fixated at least once. It is one number per participant and stimulus.

- Unit: count.
- At the edge of a time range or bin: counted as present if any part is inside.
- Overlapping AOIs: a fixation on two AOIs adds both.
- No value when: AOIs count by outlines and it is not known where on the screen the picture was shown. A participant who fixated no AOI gets 0.
- Across participants: the mean of one value per participant. There is no total.
- Parameters: none.

AOIs joined under one name count as one AOI. No AOI, Outside the stimulus and AOIs left out by an AOI selection are not counted.

> In the demo study, *Promo video* has 6 AOIs. The participants fixated 3.69 of them on average.
