# Event Comparison: duration, count and timing of events

Event Comparison is a plot of one metric for every event on a stimulus, such as a task, a click or the time a menu was open. Each event has a row, and a black tick marks the mean. By default, every occurrence is a dot: one time that the event happened. Use it to see how long a task took each person, how often something happened, or when it first happened.

Event Comparison measures the events, not the gaze during them. For a gaze metric during each task, use [Stimulus Comparison](/docs/visualizations/stimulus-comparison/#rows-for-events) with events as rows. To see when the events happened in each recording, use [Scarf Plot](/docs/visualizations/scarf-plot/).

| | |
| --- | --- |
| Answers | How long did each task take? How often, and how soon, did each event happen? |
| Shows | One stimulus; all participants, a selection or a group |
| Metric | One with a value per event; *Event duration* by default |
| Left out | From the whole plot: participants whose imported events do not name them, as when their event file is missing, everyone outside a picked selection or group, and recordings that the [time range leaves out](/docs/visualizations/#who-is-left-out-by-a-time-range). From one row of durations or latencies: participants without that event |
| Counted as 0 | Participants named by the imported events, but without this event, in counts, times and shares. See [who counts as 0](#who-counts-as-0) |
| Not drawn when | The stimulus has no events; no participant is left; no metric is picked; the picked selection holds none of its events; the plot is too small for its rows |

The plot needs [events in the data](/docs/upload-data/events/). It is the only plot that also works without any eye movements.

The plot works like [AOI Comparison](/docs/visualizations/aoi-comparison/), with events in place of AOIs. This page says what differs.

## Reading the plot

- Row: one event, by the name in the [event library](/docs/workspace/event-library/). Events joined there are one row.
- Dot: with *Event duration*, one occurrence. With the other four metrics, one participant.
- A dot at 0 with *Event duration* is an instant, such as a click.
- Black tick and whiskers: the mean and its [95% confidence interval](/docs/visualizations/aoi-comparison/#reading-the-plot).
- Empty row: nobody has a value.

[Point at an empty place](/docs/visualizations/aoi-comparison/#hovering-and-clicking) in a row for n, mean, median, standard deviation (SD) and confidence interval (CI). Where dots are occurrences, the number of participants follows n. Click an event's name to highlight its row, also in every other selected Event Comparison and Scarf Plot of the same stimulus.

### Who counts as 0

In *Event count*, *Event time* and *Event time share*, a participant whose imported events name them, but who does not have this event, is in the mean as 0: the events were recorded for them, and this one did not happen. A participant the imported events do not name is left out, because nothing tells whether their events happened.

> 13 participants looked at a picture. The event file holds *Task* for 2 of them, once and twice, and *Click* for 3 others. The mean *Event count* of *Task* is 0.6, over the 5 people the file names. The mean *Event duration* is over the 3 occurrences of the 2 people.

A participant whose events are all in a file that was not loaded is therefore left out, not 0. One whose event file lacks rows for some events is still 0 for those.

### Values that can surprise

- *Event time share* can be above 100%. Occurrences of one event can overlap, often after [joining events](/docs/workspace/event-library/#join-events), and each counts in full. An occurrence can also last longer than the gaze recording.
- In a study without eye movements, *Event time share* is empty: there is no recording length to divide by. Set an **End** in the time range to get a share.
- *Time to first event* is negative for an event that began before time 0. Its dot is drawn at 0, but the mean uses the negative value.
- Without a time range, the plot counts an event in full, including any part before time 0 or after the last eye movement. A [metric export](/docs/export/metric-data/) cuts these parts off, so its values can differ from the figure.
- A study without eye movements gives no rows in a metric export. Use the [event export](/docs/export/event-data/).

## Settings

- **Metric**: the five [event metrics](/docs/metrics/events/), and any you add that gives a value per event.
  - *Event duration* (default): the length of each occurrence.
  - *Event time*: all occurrences added up, per participant.
  - *Event time share*: that time as a percentage of the recording or the time range.
  - *Event count*: how many occurrences.
  - *Time to first event*: the time until the first one began.
- **Events**: *All* (default) or a saved selection. To show one event, click **Edit events & selections**, make a selection with only that event, and pick it. The values do not change. A selection goes by name, so it works on every stimulus.
- **Order by**: *Event order* (default), as in the library, or *Value*, the mean.

**Statistical overlay**, **Direction**, **Orientation**, **Scale min** and **Scale max** are the [settings of AOI Comparison](/docs/visualizations/aoi-comparison/#settings). **Stimulus**, [**Participants**](/docs/visualizations/#participants) and the [time range](/docs/visualizations/#time-range) work as in every plot.

To compare two groups, use [one plot for each](/docs/visualizations/#participants). They [share their axis](/docs/visualizations/#shared-scales) on the board, not in exported figures.

## How it is computed

The mean is the plain mean of the dots in the row. With *Event duration* it is a mean over occurrences, so people with more of them weigh more. **Download data** gives one mean per participant, so the mean of the exported values can differ from the figure.

An event that is only partly in the time range counts in *Event duration* with its full length and in *Event time* with the part inside. The [rules for the edge of a time range](/docs/methods/counting/#fixations-at-the-edge-of-a-time-range) cover the event metrics too.

The [confidence interval, SD and quartiles](/docs/visualizations/aoi-comparison/#how-it-is-computed) are computed as in AOI Comparison.

## Report

Give the metric, the events and where they come from, the time range, the overlay, and n for every event. For *Event duration*, say that the mean is over occurrences. For counts, times and shares, say how many participants had no such event and count as 0. A sentence to adapt:

> On Promo video, the event GIS visible lasted 1900 ms, once for each of the 13 participants.

See [what to report](/docs/guide/paper/#what-to-report) for the rest.
