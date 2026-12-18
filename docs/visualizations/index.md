# Eye-tracking plots: which one answers your question

GazePlotter draws 14 plots of eye-tracking data. Find your question in the table, then click **Add plot** and pick the plot named beside it.

On this page: [Which plot answers which question](#which-plot-answers-which-question), [Participants](#participants), [Metric](#metric), [Time range](#time-range), [Shared scales](#shared-scales), [Linked hovering](#linked-hovering), [Highlight by name](#highlight-by-name), [A message instead of a plot](#a-message-instead-of-a-plot).

## Which plot answers which question

| Your question | Plot | Metric to pick | What it draws |
| --- | --- | --- | --- |
| **Where they looked** | | | |
| Where on the picture did people look most? | [Fixation Heatmap](/docs/visualizations/fixation-heatmap/), also called attention map | none; in **Accumulate** choose time or count | All participants in one map |
| In what order did one person look at the picture? | [Scanpath](/docs/visualizations/scanpath/), also called gaze plot | none | One participant |
| **Sequences** | | | |
| Who looked at which AOI, and when? | [Scarf Plot](/docs/visualizations/scarf-plot/), also called sequence chart | none | One row per participant |
| From which AOI did people go to which? | [Transition Matrix](/docs/visualizations/transition-matrix/) | *Transitions*, or *Transition probability* for shares | All participants in one matrix |
| Did one person come back to places they had seen? | [Recurrence Plot](/docs/visualizations/recurrence-plot/) | none | One participant |
| Whose scanpaths are alike? | [Scanpath Similarity](/docs/visualizations/scanpath-similarity/) | *Levenshtein similarity* | Every pair of participants |
| **Metrics** | | | |
| Which AOI was looked at longest? | [AOI Comparison](/docs/visualizations/aoi-comparison/) | *Absolute dwell time* | One row per AOI, one dot per participant |
| Who looked at the legend sooner, novices or experts? | [AOI Comparison](/docs/visualizations/aoi-comparison/), one for each group | *Time to first fixation* | One row per AOI, one dot per participant who looked |
| How many people looked at the logo at all? | [AOI Comparison](/docs/visualizations/aoi-comparison/) | *Was fixated* | One bar per AOI |
| When was each AOI looked at most? | [AOI Timeline](/docs/visualizations/aoi-timeline/) | *Time on AOI* | All participants, over time |
| How much of the time went into saccades or blinks? | [Eye-movement Comparison](/docs/visualizations/eye-movement-comparison/) | *Eye-movement time share* | One row per eye-movement type |
| How long did each task take? | [Event Comparison](/docs/visualizations/event-comparison/) | *Event duration* | One row per event |
| Did the harder map take more fixations? | [Stimulus Comparison](/docs/visualizations/stimulus-comparison/) | *Fixation count* | One row per stimulus, one dot per participant |
| Did fixations get longer towards the end? | [Metric Timeline](/docs/visualizations/metric-timeline/) | *Average fixation duration* | One row or line per participant, over time |
| Which recordings are missing or unusual? | [Metric Matrix](/docs/visualizations/metric-matrix/) | *Fixation duration* | One cell per participant and stimulus |
| Do people with longer fixations make fewer of them? | [Metric Correlation](/docs/visualizations/metric-correlation/) | two or more, such as *Fixation duration* and *Fixation count* | All participants, per pair of metrics |

For a first look at one picture, take a Fixation Heatmap. For numbers about parts of the picture, take an AOI Comparison.

An Area of Interest (AOI) is a part of the stimulus that you name, such as the legend of a map. If your question is about AOIs, [draw them](/docs/workspace/aoi-library/#draw-aois) first, unless your file already has them.

What the data must hold:

- Fixation Heatmap and Scanpath need fixations with gaze positions.
- Event Comparison needs [events](/docs/upload-data/events/).
- Every other plot needs eye movements.

GazePlotter runs no significance test. Before you write about a difference between two groups, read [what you may claim](/docs/guide/compare-groups/#what-you-may-claim).

## Participants

**Participants** sets whose data the plot uses:

- *All* (default).
- One of your [selections](/docs/workspace/participant-library/#participant-selections), such as *Caption readers* in the demo study.
- A group, such as *Group: control*. Groups come from a [table of your participants](/docs/workspace/participant-library/#add-a-table). A column with 2 to 8 different values gives one group per value.

The number beside a selection or a group counts its people in the whole study, not only those with data on this stimulus.

A plot shows one group at a time. To compare two, pick the first, click **Duplicate**, and pick the second in the copy. See [Compare two groups](/docs/guide/compare-groups/).

Scanpath and Recurrence Plot draw one person. Their setting is called **Participant**.

### People without data on the stimulus

A participant without a fixation on the stimulus is left out of the plot. This person does not count as 0. [Three plots keep them](/docs/methods/counting/#empty-and-0) in some cases:

- Event Comparison, if they have an event on the stimulus.
- Metric Timeline and Scanpath Similarity, if they have other eye movements on it.

Scarf Plot, Metric Timeline and Metric Matrix show an empty row for a person who was not recorded on the stimulus. **Hide empty** removes these rows.

The subtitle *Not checked on 3 participants* means that 3 participants have AOI outlines [copied from another participant's video](/docs/workspace/aoi-library/#copy-to-other-participants) that nobody has checked yet.

## Metric

Ten plots draw a metric that you pick. Fixation Heatmap, Scanpath, Scarf Plot and Recurrence Plot have no **Metric** setting.

The list holds only metrics that fit the plot. Metrics over time, for example, are only in AOI Timeline and Metric Timeline. If the list lacks a metric you need, such as dwell time on one AOI only, [add it](/docs/metrics/#add-or-change-a-metric) with **Edit metric library**.

Some metrics [cannot be computed](/docs/metrics/#metrics-that-are-not-computed) for some AOIs, for example where two AOIs share a fixation. The plot then says why.

## Time range

A time range limits the plot to a part of each recording. By default the plot uses the whole recording. A time range has a **Start** and an **End**. Each names what to count from, and a number in ms.

| To use | Set **Start** | Set **End** |
| --- | --- | --- |
| The first 2 seconds | *Time*, 0 | *Time*, 2000 |
| The time during a task | the event *Task 3* | *End of Task 3*, filled in for you if **End** was empty |
| From 200 ms before a response to 800 ms after it | the event *Response*, -200 | the event *Response*, 800 |

- **Start**
  - *Time* (default, 0): the number counts from [time 0](/docs/methods/counting/#time-0-and-the-end-of-a-recording) of the recording.
  - An event: the number counts from that event in each person's own recording. A negative number lies before the event. On a video where an AOI is hidden for part of the time, the list also holds the time the AOI is on screen, such as *Menu shown*.
    - Occurrence, if the event happens more than once in a recording: *Every*, *1st*, *2nd* and so on up to the 20th, or *Last*. The default is *Every* for an event that lasts and *1st* for an instant, such as a click.
    - *Onset* (default) or *End*, if the event lasts: the number counts from its onset or from its end.
- **End**
  - Empty (*Auto*, default): the end of each recording.
  - *Time* or an event, as at **Start**, but without *Every*. For an event, *1st* (default) is the first occurrence after the start, and *2nd* the second after it.

*Every* joins all occurrences and [leaves out the time between them](/docs/methods/counting/#several-occurrences-of-an-event). The metrics *Levenshtein*, *Needleman-Wunsch* and *Transition similarity* do not offer it.

When **Start** and **End** name the same event and **End** is on *1st*, the range stays within the occurrence it started from if either holds:

- **Start** counts from the onset and **End** from the *End* of the event.
- Both count from the same point, and **End** has the larger number.

In the third row of the table, each response therefore gets its full second, even if the next response comes sooner. In every other case, **End** takes an occurrence after the start, as with another event. For example, *Response* 0 to *Response* 0 is the time from each response to the next one.

In Stimulus Comparison and Metric Matrix, the rows or columns [can be events](/docs/visualizations/stimulus-comparison/#rows-for-events). Each row or column then has its own time range, and the setting is hidden.

What a time range changes:

- A fixation that crosses the edge of the range counts by [a rule that depends on the metric](/docs/methods/counting/#fixations-at-the-edge-of-a-time-range).
- Latencies, such as Time to first fixation, count from the start of the range.
- With an event at **Start**, 0 on a time axis is the moment of the event, even when the range starts earlier or later, such as at -200 ms. With *Every*, the axis counts only the time within the joined occurrences.

### Who is left out by a time range

A recording is left out of the plot when:

- it does not have the event at **Start**, or not the occurrence you picked;
- the event at **End** does not come after the start. With *Every*, one occurrence without such an end leaves out the whole recording;
- the range has no length: the event lasts 0 ms, or the end lies before the start;
- the event's start mark or end mark is missing, so the two [do not pair up](/docs/workspace/event-library/#pair-start-and-end-events).

The title of the axis or legend names the range and the number of recordings: *N = 28 of 30* means that 2 of 30 were left out. In Stimulus Comparison and Metric Matrix, the number can differ between stimuli, and *N = 28 to 30 of 30* gives the smallest and the largest.

This N counts only recordings that the time range leaves out. It does not show people who lack a value for another reason, such as never looking at an AOI.

With *Time* at **Start**, a recording that ended before the range starts stays in the plot. Its dwell time and counts are [0 and lower the mean](/docs/methods/counting/#empty-and-0). AOI Timeline and Metric Timeline have no such zeros.

In a narrow plot, the title drops everything in brackets: the range, the N and the statistic. Before you export, check that the brackets are there. If they are not, make the plot wider.

## Shared scales

On the board, plots of the same kind share one scale when their settings match, so you can compare them side by side. The largest value among them sets the scale. They may show different participants and different stimuli.

The table lists what must be the same. A copy made with **Duplicate** has the same settings, so it shares the scale with its original until you change one of them.

| Plot | What is shared | What must be the same |
| --- | --- | --- |
| AOI Comparison, Eye-movement Comparison, Event Comparison, Stimulus Comparison | Value axis | Metric, width and height; **Scale min** 0 and **Scale max** *Auto* in both |
| Transition Matrix | Color scale | Metric, colors, width and height; **Scale min** 0 and **Scale max** *Auto* in both |
| Fixation Heatmap | Color scale | **Accumulate**, **Normalization**, radius, **View**, colors, width and height; **Scale max** *Auto* in both |
| Scarf Plot | Length of the axis, entries of the legend | Width and **Timeline**: both *Absolute* or both *Ordinal*; **Start** and **End** not set |
| AOI Timeline | Length of the time axis, list of AOIs | Width; **End** empty, and no event in the time range |
| AOI Timeline | Value scale | All of the row above, and also the metric and **Layout**; with *Heatmap*, **Scale max** *Auto* in both |

No other plot shares a scale.

Exported figures never share a scale, even when the plots on the board do. Before you export, type the same **Scale max** into both plots. For Scarf Plot and AOI Timeline, type the same **End** instead. An AOI Timeline has a **Scale max** only with **Layout** *Heatmap*.

> In the demo study, two AOI Comparisons of *Absolute dwell time* on *Yarbus Estimate ages* show *Caption readers* and *Caption skippers*. Their largest dots, both for *Women faces*, are 12150 and 7887 ms. On the board both axes end at 12150 ms. In the exported figures the second axis ends at 7887 ms, so a dot at the same place stands for less time.

## Linked hovering

When you point at one plot, other plots mark the same moment or the same person. A moment is marked only in plots of the same stimulus. A person is marked in plots of any stimulus.

| Plot | Point at it, and other plots mark | Point at another plot, and it marks |
| --- | --- | --- |
| Scarf Plot, Metric Timeline | the moment and the person | the moment and the person |
| AOI Timeline | the moment | the moment |
| Scanpath | the middle of the fixation, and its participant | its own fixation at that moment |
| Recurrence Plot | the two fixations of the cell, and its participant | the moment, when the other plot points at the participant it shows |
| Fixation Heatmap | the people who fixated within the radius of the pointer, only in plots of the same stimulus | nothing |
| Scanpath Similarity | both people of the cell or line | the person |
| Metric Matrix | the person | the person |
| Metric Correlation | nothing | the person's dots in the scatterplot matrix |
| Transition Matrix and the four comparison plots | nothing | nothing |

Scarf Plot, Metric Timeline and AOI Timeline link moments only when no event is set at **Start**. Scarf Plot also needs **Timeline** *Absolute*.

While a Scanpath or a Fixation Heatmap plays, Scarf Plot, Metric Timeline, AOI Timeline and Scanpath mark the playing moment.

The marks are only on the screen, never in an exported figure.

## Highlight by name

Click a name on an axis or in a legend to highlight it. The rest fades. Click again to undo. An exported figure keeps the highlight.

If several plots are selected, one click highlights the same name in each of them that shows it:

| Name of | Plots | Linked between plots of |
| --- | --- | --- |
| AOI | AOI Comparison, AOI Timeline, Scarf Plot, Transition Matrix | the same stimulus |
| Event | Event Comparison, Scarf Plot | the same stimulus |
| Eye-movement type | Eye-movement Comparison, Scarf Plot | any stimulus |
| Stimulus | Stimulus Comparison | any stimuli |
| Participant | Scanpath Similarity | any stimulus |

## A message instead of a plot

| Message | Cause | What to do |
| --- | --- | --- |
| "No participants in this selection have data on this stimulus." | Nobody picked in **Participants** has a fixation on the stimulus. In Stimulus Comparison, it can also mean that nobody has a value of the metric | Pick another stimulus, selection or group, or another metric |
| "No participant has a time range here: no Task 5" | No recording has the event that the time range needs | Pick another event in the time range |
| "Video can't be decoded in this browser. Reattach it as MP4 (H.264) or WebM in Edit stimuli & selections.", or the same for an image | The browser cannot show the [attached file](/docs/workspace/stimuli-library/#file-formats). The plot is drawn without it | Convert the file and attach it again |

If one or a few people are missing from a plot, see [Why is someone missing?](/docs/guide/missing-data/).
