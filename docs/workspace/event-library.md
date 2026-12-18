# Events: pair start and end, join, rename, delete

The event library holds what happened during your recordings besides gaze, such as a click, a response or a task. Open it with **Events** in the panel, or with **Edit events & selections** in a plot's settings.

**Events** is in the panel only if the study has events. To bring some in, see [Event data](/docs/upload-data/events/).

An event is either an instant, such as a click, or it lasts, such as a task. Each time it happens in a recording is one occurrence. An event name means the same event on every stimulus.

| You want to | Do this |
| --- | --- |
| Limit a plot to a task, or measure how long it took, when the file has only its start and its end | [Pair the start and end events](#pair-start-and-end-events) |
| Count several events as one, such as left and right clicks | [Join them](#join-events) |
| Show only some of the events in a plot | [Make a selection](#event-selections) |
| Give events readable names | [Rename them](#rename-events) |
| Take out events that came in by mistake | [Delete them](#deleting-an-imported-event) |

## Pair start and end events

Many programs write a task as two instants, one when it starts and one when it ends. Pairing makes a new event that lasts from the one to the other: `Video-0` and `Video-1` become *Video*. Pick *Video* as **Start** of a plot's [time range](/docs/visualizations/#time-range), and the plot shows only the time during the video. [Event duration](/docs/metrics/events/#event-duration) measures how long it lasted.

Look at the list first. Some pairs are made on import: a Tobii Pro Lab TSV export with `Task 3 IntervalStart` and `Task 3 IntervalEnd` already has *Task 3*.

1. Click **Actions**, **Pair start and end events…**.
2. Choose how to pair.
   - **By how their names end** makes many pairs at once.
   - **Pick a start and an end event** makes one pair, whatever the names.
3. With name endings, check **Start ends in** and **End ends in**, for example `-0` and `-1`, and tick the pairs. GazePlotter fills in the endings when at least two pairs share them. Upper and lower case count as different.
4. If **Pairs with errors** appears, some starts or ends have no partner. Choose one:
   - **Leave these pairs out**: no event is made for them.
   - **Make their complete pairs**: each start that has its end becomes an occurrence, and the rest is skipped.
5. To change a name, open **Name the new events**. GazePlotter suggests the part that the two names share.
6. Check the number of occurrences, and click **Create**.

The figure beside the steps shows the result before you create it.

### Which start goes with which end

Pairing works within one recording on one stimulus. A pair never spans two stimuli.

- A start pairs with the first end after it.
- Three things are skipped and counted as errors: a second start before the end, an end without a start, and a start that never ends.
- An end and a start at the same time: the end closes the open occurrence, then the start opens the next one. If no occurrence is open, the start and the end make one occurrence of 0 ms.
- If the start or end event itself lasts, only the time it begins counts.

> Starts at 2 s and 3 s, ends at 5 s and 8 s. The result is one occurrence from 2 s to 5 s. The start at 3 s and the end at 8 s are skipped.

### After pairing

The start and end events stay in the list.

GazePlotter makes the paired event again whenever its start or end event changes: when you add events, rename or join them, or delete some. The paired event's page shows:

- **Made from**: the start and end events. If one of them no longer exists, it reads `Video-0, gone`, and the paired event has no occurrences until an event of that name is back.
- **Skipped**, only if something did not pair, such as *3 incomplete*.

A recording with an error in its pairs counts differently in different places:

- A [time range](/docs/visualizations/#who-is-left-out-by-a-time-range) that starts or ends at the paired event leaves the recording out.
- [Event metrics](/docs/metrics/events/) and the [Event Comparison](/docs/visualizations/event-comparison/) use the complete pairs of the recording.

## Join events

Joined events count as one event in every plot, metric and export that uses the names shown in GazePlotter. Click an event and then **Join into another event…**, or use **Join several…** under **Actions**.

- The occurrences of the joined events are read together, in order of time, on every stimulus.
- If two of them happen at nearly the same moment, that moment counts twice. Before you join, GazePlotter says how often two occurrences lie within 20 ms of each other.
- An event made of instants cannot join an event that lasts. The message is *X has instants and Y has durations; they cannot join.*
- An event cannot join an event that is made from it. The message is *X would be made from itself.*

To take one out again, open the joined event, click **Show** beside **Made from**, then **Make it its own**.

## Rename events

Click an event and type in **Name**, or [rename several at once](/docs/workspace/participant-library/#rename-several-participants). The names in your file are kept.

A rename or a join carries over to everything that uses the event: selections, time ranges of plots, metrics and paired events.

## Event selections

A selection is a saved set of events. Make one [as for participants](/docs/workspace/participant-library/#participant-selections), then pick it at **Events** in a plot's settings.

Every study comes with the selection *No events*, which is empty. Pick it to hide the events in a Scarf Plot. You can rename or delete it like any other selection.

Event selections hold event names. An event that the study does not have stays in the selection, and takes part again when you add it.

## Deleting an imported event

1. Click the event, then **Delete** with its name at the end of the page.
2. To keep the event on some recordings, open **Pick the recordings** and untick them. At first all are ticked.
3. Read what goes, and click **Delete**.

An event deleted on all recordings leaves the list. An event deleted on some recordings stays on the others. Paired events made from it are made again without the deleted occurrences.

Undo brings the event back, and so does adding the same event file again. Adding a file never takes an event out; it can only [replace the occurrences](/docs/upload-data/events/#adding-events-to-loaded-data) of an event.

## Deleting a paired event

**Delete** removes a paired event at once, with no steps, together with every paired event joined into it. Its start and end events stay.

If a paired event and an imported event are joined, **Delete** works only on the occurrences of the imported event. To delete the paired event, first separate it with **Make it its own**.

## What the library shows

The button above the list picks a stimulus, or **All stimuli**. The list always holds every event of the study. The figure beside it shows:

- With one stimulus picked: a row per event with its occurrences along the recording. A taller bar means more occurrences at that time. An event that never happens on the stimulus has no row. The grey row **People recording** steps down where recordings end. Fewer events late in a recording can simply mean fewer people.
- With **All stimuli**: one tile per stimulus. The ring shows how many of all participants have any event there.

Click an event, and the figure shows that event alone:

- With one stimulus picked: a row per person who had it. A grey band is the length of the recording, and **Times** counts the occurrences. Below, the figure names the people recorded without the event and those not recorded on the stimulus.
- With **All stimuli**: one ring per stimulus, filled by the share of the recorded people who had the event.

On the event's page, **Occurrences** and **Occurs for** count on the picked stimulus, or on all stimuli. **Used by** counts the plots whose time range starts or ends at the event.

## What the library cannot do

- It cannot create an event by hand or move one in time. Add it with an [event file](/docs/upload-data/events/).
- It cannot give an instant a fixed length. To look at 800 ms after a response, set a [time range](/docs/visualizations/#time-range) from *Response* to *Response*, 800.
- It cannot pair or delete events from the [command line](/docs/advanced/headless/). Renaming, joining and selections work there.
