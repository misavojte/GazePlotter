# Event metrics: count, duration and time to an event

Event metrics measure the events in your data, such as a task, a click or the time a menu was open: how often each one occurred, how long it lasted, and when it first began. They measure the events, not the gaze during them.

| Metric | One value, for one event, is | Unit | The participant has no such event | Command-line id |
| --- | --- | --- | --- | --- |
| [Event count](#event-count) | the number of times the event occurred | count | 0 | `eventCount` |
| [Event time](#event-time) | the summed time the event lasted | ms | 0 | `eventTime` |
| [Event time share](#event-time-share) | event time as a percentage of the recording | % | 0 | `eventTimeShare` |
| [Event duration](#event-duration) | the mean duration of one occurrence | ms | no value | `eventDuration` |
| [Time to first event](#time-to-first-event) | the time until the event first began | ms | no value | `eventLatency` |

For a gaze metric during an event, such as dwell time during a task, set the [time range](/docs/visualizations/#time-range) to the event instead.

The metrics need [events in the data](/docs/upload-data/events/).

## How events are read

- An occurrence is one time that the event happened. Events joined under one name in the [event library](/docs/workspace/event-library/) are measured as one.
- Each stimulus has its own events. On a stimulus where nobody has the event, the metric has no value, not even 0.
- On a stimulus where others have the event, a participant without it counts as 0 in count, time and share. GazePlotter cannot tell an event that did not happen from one that was not recorded.
- An instant, such as a click, lasts 0 ms. It counts as 1 in Event count, adds nothing to time and share, and is 0 ms in Event duration.
- Occurrences of one event that overlap each count in full. Event time can then be longer than the recording, and Event time share above 100%.

A participant without a fixation on the stimulus is left out. [Event Comparison](/docs/visualizations/event-comparison/) is the exception: it keeps them if they have an event. In a study without eye movements, the metric export has no rows. Use the [event export](/docs/export/event-data/) instead.

A [metric export](/docs/export/metric-data/) reads events only between time 0 and the end of the recording. A plot of the whole recording also reads what lies before and after. The two can therefore differ:

| Example, in a recording of 2500 ms | Plot | Export |
| --- | --- | --- |
| An event from -200 to 300 ms, Event time | 500 ms | 300 ms |
| The same event, Time to first event | -200 ms | 0 ms |
| An event from 2000 to 4000 ms, Event time share | 80% | 20% |
| The same event, Event duration | 2000 ms | 2000 ms |

To get the same numbers from both, set a time range that starts and ends inside every recording.

## Where to see the values

[Event Comparison](/docs/visualizations/event-comparison/) draws all events of a stimulus side by side. The other plots and the metric export need a metric for a single event:

1. Open the [metric library](/docs/metrics/#add-or-change-a-metric) from the plot that should draw the metric, or from the metric export. Do not open it from Event Comparison: there a new metric covers all events.
2. Click **Add metric** and pick one, such as Event duration.
3. Under **Options**, pick the event in **Event**.

Stimulus Comparison, Metric Matrix and Metric Correlation can draw such a metric. Metric Timeline can draw it with [time bins](/docs/metrics/#time-bins). Time to first event has no time bins.

The metric finds the event by its name, so it works on every stimulus that has an event of that name.

## Event count

Event count is the number of occurrences of an event, instants included.

- Unit: count.
- At the edge of a time range or bin (an equal step of time in a timeline): counted as present if any part is inside. An occurrence counts in every bin it reaches into, so the bins can add up to more than the total. An instant exactly on an edge belongs to the range that starts there.
- Overlapping AOIs: no effect, AOIs are not read.
- No value when: nobody has the event on the stimulus. A participant without it is 0.
- Across participants: the mean of one value per participant, zeros included.
- Parameters: none.

The same measure in Tobii Pro Lab is *Number of Events* ([manual 1.162](https://s3.amazonaws.com/lynx.tobii/TobiiProLab_1_162_UserManual.pdf), page 106). Only the definitions were compared, not exported values.

## Event time

Event time is the summed duration of all occurrences of an event.

- Unit: ms.
- At the edge of a time range or bin: only the part inside is added.
- Overlapping AOIs: no effect, AOIs are not read.
- No value when: nobody has the event on the stimulus. A participant without it is 0.
- Across participants: the mean of one value per participant, zeros included.
- Parameters: none.

## Event time share

Event time share is the time of an event as a percentage of the recording, or of the time range or bin.

> Event time share = 100 × time of the event / length of the recording

- Unit: %.
- At the edge of a time range or bin: only the part inside is added. The divisor is the length of the range or bin. If a recording stops before the **End** you set, a plot divides by the whole range, and an export by the part up to the end of the recording.
- Overlapping AOIs: no effect, AOIs are not read.
- No value when: nobody has the event on the stimulus, or the recording or range has no length. A recording without eye movements has no length until you set an **End**. A participant without the event is 0.
- Across participants: the mean of the participants' percentages. Each participant weighs the same.
- Parameters: none.

## Event duration

Event duration is the mean duration of a participant's occurrences of an event. For an event that marks a task, it is the time on task.

- Unit: ms.
- At the edge of a time range or bin: any part inside: its full length is used.
- Overlapping AOIs: no effect, AOIs are not read.
- No value when: the participant does not have the event within the time range or bin. An event made only of instants gives 0 ms.
- Across participants: the mean of one value per participant. Participants without the event are left out. Event Comparison instead [averages over all occurrences](/docs/methods/counting/#across-participants), so people with more of them weigh more.
- Parameters: **Summary**, only in a metric for a single event: *Mean* (default), *Median*, *Max* or *Min* of the participant's occurrences.

## Time to first event

Time to first event is the time from [time 0](/docs/methods/counting/#time-0-and-the-end-of-a-recording) to the start of the event's first occurrence. With a time range, it counts from the start of the range. For a click or a key press that answers the stimulus, it is the response time, provided time 0 is the stimulus onset.

- Unit: ms.
- At the edge of a time range: counted from the start of the range, 0 if in progress. When the time range covers *Every* occurrence of another event, only the first of those occurrences is read.
- Overlapping AOIs: no effect, AOIs are not read.
- No value when: the participant does not have the event within the time range. A participant without it never gets 0.
- Across participants: the mean over those who have the event. Report how many they are.
- Parameters: none. The metric is not offered in time bins.

Without a time range, an event that began before time 0 gives a negative value in a plot and 0 in an export.

> In the demo study, the event *GIS visible* on *Promo video* begins at 6500 ms and lasts 1900 ms. Time to first event is 6500 ms, Event duration 1900 ms and Event count 1.

The same measure in Tobii Pro Lab is *Time to first Event* ([manual 1.162](https://s3.amazonaws.com/lynx.tobii/TobiiProLab_1_162_UserManual.pdf), page 106).
