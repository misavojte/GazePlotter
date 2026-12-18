# Missing participants, AOIs and values

A participant, an Area of Interest (AOI) or a value can be missing from a plot or table for three reasons: there was nothing to count, a setting leaves it out, or it was not read from the file.

To find out who is missing, start with these three places:

1. **Participants** in the panel lists everyone in the study. A name that is not there [did not come into the study](#not-in-the-study).
2. A [Metric Matrix](/docs/visualizations/metric-matrix/) has a cell for every participant and stimulus. Keep its default metric, *Fixation duration*, and the whole recording. Point at an empty cell: the line **Status** [gives the reason](/docs/visualizations/metric-matrix/#why-a-cell-is-blank).
3. In a comparison plot, point at an empty place in a row. **n =** is the number of values in the mean. If each dot is one participant, compare n with the number beside the group or selection in **Participants**.

On this page: [Not in the study](#not-in-the-study), [Not in the plot](#in-the-study-but-not-in-the-plot), [Not in the mean](#in-the-plot-but-not-in-the-mean), [0 without an observation](#in-the-mean-as-0-without-having-been-observed), [AOI, event or stimulus](#an-aoi-event-stimulus-or-metric-is-missing), [No plot](#no-plot-at-all), [Exported table](#missing-from-an-exported-table).

## Not in the study

| What you see | Why | Where to look |
| --- | --- | --- |
| A participant is not in the library | Their file was not loaded, or new recordings [replaced the study](/docs/upload-data/) that was open | Load all files together, or the new ones together with your saved study |
| A participant is not in the library | Two names that differ only in capital letters or in spaces at the end were joined: *p01* is now in *P01* | The [import record](/docs/advanced/source-metadata/#notes-after-a-load). To undo it, open the participant and click **Show** beside **Made from** |
| A participant is not in the library | Their rows had no readable time, name or stimulus. Often no message says so | The sections on what is not read, on the page of your [format](/docs/upload-data/) |
| A participant is not in the library | Their only recording is marked as broken or faulted in the Tobii Pro Lab project | The [note](/docs/advanced/source-metadata/#notes-after-a-load) with the number of such recordings |
| The last participants of a large file are missing | The reading of the file stopped early | A note in [Current data](/docs/advanced/source-metadata/#current-data): *the files were not read to their end* |
| One stimulus of a participant is missing | Its start and end markers do not pair (Tobii Pro Lab web pages and snapshots) | [Not imported](/docs/advanced/source-metadata/#not-imported), in **Import** |
| One stimulus of a participant is missing | It started before the previous stimulus had ended | The [note](/docs/advanced/source-metadata/#notes-after-a-load) with its name |
| A participant or stimulus is there twice, such as *P01 (2)* | The same stimulus was recorded twice under one name | [Why they are kept apart](/docs/advanced/source-metadata/#notes-after-a-load) |

## In the study but not in the plot

| Why | Where to look |
| --- | --- |
| The person has no fixation on this stimulus. Most plots leave such people out. Scarf Plot, Metric Timeline and Metric Matrix keep their row. In these plots, **Hide empty** removes the row of a person with no recording of the stimulus | **Recorded on** in the [participant library](/docs/workspace/participant-library/#what-the-library-shows), or Metric Matrix |
| GazePlotter could not classify the gaze samples of the recording, and the file has no fixations | **Recordings** on the [Classification](/docs/workspace/classification/#when-a-recording-cannot-be-classified) page |
| The person is not in the selection picked in **Participants**, or is in it as *Not in this study* | The members of the [selection](/docs/workspace/participant-library/#participant-selections) |
| The person has no value in the variable that makes the group | The grey rings in the participant library |
| The time range starts or ends at an event. This recording does not have the event, or the event lasts 0 ms, or the range ends before it starts. A wide enough plot says so in the axis title, such as *N = 28 of 30* | [Who is left out by a time range](/docs/visualizations/#who-is-left-out-by-a-time-range) |
| A start or end mark of that event does not pair up | **Skipped** on the event's page in the [event library](/docs/workspace/event-library/#after-pairing) |
| No fixation has a gaze position. This concerns Scanpath, Fixation Heatmap and *Heatmap overlap* | The column Positions under [what each format brings](/docs/upload-data/#what-each-format-brings) |
| Some fixations are missing because they have no gaze position, and the AOIs of the stimulus count by their outlines | **No gaze position** in the [AOI library](/docs/workspace/aoi-library/#no-aoi-outside-the-stimulus-and-no-gaze-position) |
| Some fixations are missing in a Scanpath on a video. Before you play the video, the plot shows only the first 2000 ms | [Playback](/docs/visualizations/scanpath/#playback) |
| A mean is not drawn, though the row has dots. The mean lies beyond **Scale min** or **Scale max** | [Settings](/docs/visualizations/aoi-comparison/#settings) of the plot |

## In the plot but not in the mean

A mean includes only the participants who have a value. These participants have none:

| Metric | Who has no value |
| --- | --- |
| Time to first fixation, First fixation duration, Fixation duration, Visit duration | People who never looked at the AOI |
| Time to first fixation and First fixation duration during *Every* occurrence of an event | Also people who looked only [in a later occurrence](/docs/methods/counting/#several-occurrences-of-an-event): the first one decides |
| Event duration, Time to first event | People without the event |
| Eye-movement duration, Time to first eye movement | People without an eye movement of the type |
| Transition probability from an AOI | People who never left the AOI |
| Mean transition dwell time from one AOI to another | People who never went from the one to the other |
| Recurrence rate, Determinism, Laminarity | People with fewer than 2 fixations in the sequence. For Determinism and Laminarity, also people who never had two fixations at the same place or on the same AOI |
| Relative dwell time | People without a fixation in the time range |
| Any metric of an AOI that counts by outlines | People whose own video does not have the AOI. Everyone, if it is [not known where on the screen the picture was shown](/docs/workspace/stimuli-library/#where-a-picture-was-shown) |
| A metric over time | In later bins, people whose recording had already ended. In all bins, people whose recording is shorter than one bin |

These empty values are correct. Report n with the mean. The full list is under [Empty and 0](/docs/methods/counting/#empty-and-0).

## In the mean as 0 without having been observed

Some people are in a mean as 0 although nothing was measured for them. They lower the mean:

| Who | Metrics | What to do |
| --- | --- | --- |
| People whose recording ended before the time range starts | Counts, Absolute dwell time and Was fixated, except in timelines | Look for a [Trial duration](/docs/visualizations/metric-matrix/#a-0-that-was-not-observed) of 0, or choose a range that lies within every recording |
| People with gaze whose event file is missing | Event count, Event time, Event time share | Pick a selection of those [who have the file](/docs/visualizations/event-comparison/#who-counts-as-0) |
| People whose file has no saccades or blinks, beside others whose file has them | Eye-movement count, time and time share | Pick a selection of those [whose files have them](/docs/visualizations/eye-movement-comparison/#a-type-nobody-recorded) |
| People with no fixation on the stimulus, but other eye movements | Levenshtein and Needleman-Wunsch similarity in [Scanpath Similarity](/docs/visualizations/scanpath-similarity/#who-is-compared); counts and times in [Metric Timeline](/docs/visualizations/metric-timeline/#who-is-in-the-mean) | Pick a selection without them |

## An AOI, event, stimulus or metric is missing

| What is missing | Why | What to do |
| --- | --- | --- |
| An AOI that nobody looked at | Files of Gazepoint, Pupil Cloud, Varjo, OGAMA and CSV, and an export of SMI BeGaze, name only the AOIs that were fixated | [Draw it](/docs/workspace/aoi-library/#draw-aois) on the picture or video, if the data have gaze positions. It then counts as 0 |
| An AOI that was looked at | The AOI selection of the plot leaves it out; its fixations count as *No AOI* | Set **Areas of Interest** to *All* |
| An AOI that was looked at | It is hidden on the video at that time. An AOI from SMI BeGaze without a [keyframe](/docs/guide/words/#keyframe) is always hidden | [Show an AOI only for a time](/docs/workspace/aoi-library/#show-an-aoi-only-for-a-time) |
| An AOI that was looked at | It has no name (Tobii Pro Lab project), or is switched off in the AOI file or in BeGaze | Name it or switch it on in the eye tracker's software, then import again |
| *No AOI*, or *Outside the stimulus* | **AOIs only** is on, or GazePlotter [cannot tell](/docs/methods/counting/#no-aoi-and-outside-the-stimulus) what was outside the stimulus | Turn **AOIs only** off |
| An event | It lay outside every stimulus, its names did not match, or the **Events** setting leaves it out | The [notes after a load](/docs/advanced/source-metadata/#notes-after-a-load) |
| The fixations in a Scarf Plot | The selection picked in **Eye movements** leaves *Fixation* out | Set **Eye movements** to *All* |
| Some fixations in a Scarf Plot | **AOIs only** is on, so fixations on none of the shown AOIs are not drawn | Turn **AOIs only** off |
| A stimulus in Stimulus Comparison | Nobody has a value there | [Stimuli without a row](/docs/visualizations/stimulus-comparison/#stimuli-without-a-row) |
| A picture or video behind the gaze | The saved study lacks the file, the browser cannot open it, or it is not known where on the screen the picture was shown | [Pictures and videos](/docs/workspace/stimuli-library/#pictures-and-videos) |
| A metric in the list | The plot cannot draw it, or it is not in your library | [Add it](/docs/metrics/#add-or-change-a-metric) |

## No plot at all

- The plot shows a message: see [A message instead of a plot](/docs/visualizations/#a-message-instead-of-a-plot).
- "Logo and Text share 12 fixations." The metric needs one AOI per fixation: see [Metrics that are not computed](/docs/metrics/#metrics-that-are-not-computed).

## Missing from an exported table

- An empty cell is no value, never 0.
- A participant without a fixation on a stimulus, or without the event of the time range, [has no row](/docs/export/metric-data/#no-value-and-no-row) for it. The message after the export counts the recordings without the event.
- A metric has no rows on a stimulus where it is [not computed](/docs/metrics/#metrics-that-are-not-computed), such as transitions where two AOIs share a fixation. In the wide format its cells are empty. The message names the metric.
- A study that has only events gives no rows. Use the [event export](/docs/export/event-data/).
- If people are in the export but are lost when you join your own table, their names are spelled differently in your table. [Compare the number of rows](/docs/export/metric-data/#add-groups-ages-and-other-variables).

## Check

For every mean you report, you can now say how many people it is over, and why the others are not in it. [What to report](/docs/guide/paper/#what-to-report) shows how to write it.
