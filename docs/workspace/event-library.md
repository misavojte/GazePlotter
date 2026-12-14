# Event Library

The Event Library renames, colours, reorders and joins events, keeps event selections, and pairs start and end events into events that last. It works like [every library](/docs/workspace/#how-every-library-works). Events are defined across the whole study: an event of one name in your files is one event on every stimulus it occurs on. An event is an instant (a response) or lasts (a task). Selections are kept by name: an event missing from the loaded data stays in the selections that hold it, and changing one selection leaves the others as they are.

For how to upload event data, see [Event Data](/docs/upload-data/events/). Events are also measurable: see [Event Metrics](/docs/metrics/events/) and the [Event Comparison](/docs/visualizations/event-comparison/) plot. Events joined under one name are measured as one.

## Opening the library

1. Select a Scarf Plot to open its [Pane](/docs/visualizations/#visualization-configuration-pane).
2. In the **Events** section, click **Edit events & selections**. It opens in a large dialog; the plots behind it follow every edit.

Or click **Prepare** in the header and pick **Events**. **Close** (`×`) or `Esc` closes it; see [Closing a library](/docs/workspace/#closing-a-library).

## The list and an event's page

Each row is an event with its colour, in the order of legends and of the event lines under each scarf row. The stimulus picker in the header shows the events on one stimulus or on **All stimuli**.

With the list showing, the right side draws every event row for row with the list:

- **All stimuli**: each stimulus heads a column with its picture, and each event has a ring on it: full when every recording of that stimulus has the event, part when some do, an empty ring when none does. Pointing at a ring gives the count, such as "20 of 22 recordings". With many stimuli the columns keep their size and scroll sideways: the round button on the edge, or a sideways swipe. Click anywhere in a stimulus's column to show that stimulus.
- **One stimulus**: every occurrence of every participant along the recording, an instant a thin mark, a duration a faint bar, many together reading darker. Behind them the recordings' length: a heavier grey while everyone still records, lighter as recordings end, so the end of a recording does not read as fewer events. An event that never occurs there says so in its row.

Click an event: its page opens on the left, and the right shows each person's recording as a grey band, as long as it ran, with the event on it. A band with nothing on it is a recording without the event; a person not recorded there keeps their row, with **not recorded**. The **Occurrences** column shows each person's number, in bold when it is nothing at all or far from the others (outside Tukey's fences, with four people or more). On **All stimuli** the same bands stand in small multiples, a column per stimulus the event occurs on; the stimuli it never occurs on are named under them.

- **Name**: type to rename; a name another event has offers **Join**.
- **Colour**, **Made from** (a paired event, below), **Occurrences**, **Occurs for** (how many participants have it, such as *29 of 30 people*), on the stimulus shown or on all, and **Used by** (how many plots start or end their time range at it).
- **Made from N names in your file**, for a joined event, each with **Make it its own**. A join holds on every stimulus, and a joined event's occurrences are read together, in time order.

**Join several…** shows on the right each person's recording with the picked events on it, each in its colour, and a dark dot wherever two of them fire within 20 ms of each other: there the joined event would count one moment twice. The step on the left says how many such moments there are. On **All stimuli** it shows the rings of the picked events and of the one they become. Instants never join events that last.

Each plot picks a selection in its pane's **Events** section to narrow which events it overlays. Pick the shipped *No events* selection, which holds no events, to turn the overlay off.

## Pair start and end events

**Actions**, **Pair start and end events…** makes one new event that lasts from each pair of a start event and an end event, on every stimulus where they are: *Task 3 IntervalStart* and *Task 3 IntervalEnd* become *Task 3*, each occurrence from a start to its end. Pairing follows one rule, in each recording: each start pairs with the first end after it; a second start before that end, an end with no start before it, and a start never ended are skipped and counted as errors. An event that lasts can then start a plot's [Time range](/docs/visualizations/#time-range): picking it at Start gives *During Task 3*.

The task runs in steps:

1. **How to pair the events**:
   - **By how their names end**: every pair at once, such as `Video-0` and `Video-1`. When your events already end like that, this option names the endings.
     - **Type the name endings**, then tick the pairs found, each with its number of occurrences.
   - **Pick a start and an end event**: one pair, whatever the names.
     - **Pick the two events**.
2. **Pairs with errors**, only when a pair has some: **Leave these pairs out** or **Make their complete pairs**.
3. **Name the new events**: names are filled in and the step is passed over; open it with **Change** to rename them.
4. **Check and create**: each new event with its number of occurrences.

While you choose, the right side shows the new event as it will be, on each person's recording: its occurrences as bars, the starts and ends they pair as grey marks, and each problem as an amber mark; a start that never ends fades out to the end of the recording. A pair with problems shows first. On **All stimuli**, each new event shows one mark per stimulus: a check where all is well, an amber mark where it has a problem, a dash where its start and end events are not there; pointing at a mark gives the counts.

The events it is made from stay as imported. A paired event remembers how it was made, its start and end events by name, and is made again whenever they change: events added later, a source renamed or joined, an Undo. Its page says so:

- **Made from**: the start and the end, such as `Task 3 IntervalStart to Task 3 IntervalEnd`. A source no event has now reads `Video-0, gone`, and the event has no occurrences until an event of that name is there again.
- **Skipped**, only when some events did not pair: how many (`3 incomplete`).

A paired event's page ends with **Delete** in red, which removes the whole event at once, every paired event joined into it included, under the name it has in the list; **Undo** brings it back. An event that also holds an imported event offers only the imported event's **Delete…**, below.

## Deleting an imported event

An imported event's page ends with **Delete…** in red, in steps:

1. **Pick the recordings**: every recording the event is on, each with its number of occurrences, all ticked. The step is passed over; open it with **Change** to keep the event on some.
2. **Check and delete**: what goes, and the paired events made from it, which are made again without it. The **Delete** button is red.

Deleted on every recording, the event leaves the list. **Undo** brings it back. Delete is the only way to take imported events away: an event file only adds or replaces events, never removes them. The files you imported are not changed, and adding its events again later brings it back on those recordings. A paired event made from an event deleted everywhere still remembers it, shows it as gone and has no occurrences until the event is there again.
