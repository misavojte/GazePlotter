# Scarf Plot

In eye-tracking research, a scarf plot (also called a sequence chart) shows which Area of Interest (AOI) each participant looked at, and when. Every participant gets one row, time runs from left to right, and every fixation is a band in the color of the AOI it landed on. Read the rows together to see the order in which people work through a stimulus, where they agree, and who behaves differently.

![Scarf Plot card in the workspace: AOI sequences of all participants on the Yarbus Remember clothes stimulus.](/docs/images/scarf-plot.webp)

| | |
| --- | --- |
| **Scope** | One stimulus, any participant selection |
| **Input** | Fixations, saccades, and other eye-movement segments with their AOI hits; [event data](/docs/upload-data/events/) when the stimulus has it |
| **Metric Library** | Not used: the plot draws the segments themselves |

> **Try it**: The [demo workspace](/) opens with two scarf plots, one on a still image and one on a video with dynamic AOIs.

## When to Use It

- **Order of attention**: which AOI participants visit first, and whether they return to it.
- **Agreement**: a column of one color across many rows means most participants looked at the same AOI at the same moment.
- **Outliers and data quality**: participants who never visit an AOI, end early, or have long gaps where the tracker lost the eyes.
- **Gaze against what was on screen**: with event channels, see whether participants looked at an AOI while it was visible, for example in video.

## Reading the Plot

- **Rows**: one per participant, labeled on the left.
- **Horizontal axis**: elapsed time in milliseconds. *Relative* and *Ordinal* modes change it, see [Timeline mode](#visualization).
- **Tall bands**: fixations, colored by AOI. A fixation in no AOI is *No AOI* (light gray by default), or *Outside the stimulus* (dark gray) when it lies off the picture or video; see [No AOI, Outside the stimulus and No gaze position](/docs/workspace/aoi-library#no-aoi-outside-the-stimulus-and-no-gaze-position). A fixation without a gaze position where an AOI outline needs one is not drawn.
- **Thin lines**: the other eye-movement types, such as saccades and *EyesNotFound*, each in its own shade of gray.
- **Empty space**: no data for that time.
- **Legend**: grouped into **Fixations** (every shown AOI, then No AOI and Outside the stimulus), **Non-fixations**, and **Event channels**. Apart from the AOIs, it lists only what some row draws within the time range. Scarf Plots of the same card width and timeline mode, with the range on Auto, share one timeline end and list the same items: those any of them draws. A time range set in the pane is noted in the axis title, for example *t ≤ 20087 ms*.

## Add a Scarf Plot

1. Load your data: drop the files anywhere on the page, or use **Import**. See [Uploading Data](/docs/upload-data/) for the supported formats.
2. In the rail on the left, click **Add Visualization**, then **Scarf Plot** in the **Sequences** section. When another plot is selected, the new one opens on its stimulus and participants.
3. The pane on the right opens with the plot's settings. Pick the **Stimulus** first.

To move, resize, duplicate, or remove the card, see [Plot Manipulation](/docs/workspace/#plot-manipulation).

## Settings

Select the card to open its settings in the **Pane** (a bottom sheet on mobile). The sections, in pane order:

### Stimulus
Choose the stimulus to analyze. Each stimulus has its own set of AOIs.
- **Edit stimuli & selections**: Opens the [Stimuli Library](/docs/workspace/stimuli-library/) to manage stimulus files.

### Participants
Filter the eye-tracking data by a participant selection.
- **Included**: *All* or a saved participant selection.
  - **Hide empty**: leaves out participants with no recording on the stimulus.
- **Edit participants & selections**: Opens the [Participant Library](/docs/workspace/participant-library/) to rename, join, and build [participant selections](/docs/workspace/participant-library/#participant-selections).

### Visualization
Configure the timeline representation mode.
- **Timeline mode**: Choose how the sequence is arrayed along the horizontal axis:
  - *Absolute*: Displays fixations and events plotted in their exact chronological timing (in milliseconds).
  - *Relative*: Stretches each participant's own session to 0 to 100%, so sequences of different lengths line up for comparison.
  - *Ordinal*: Displays strict sequential order indices of individual fixations, saccades, and other events, discarding exact durations.

### Time range / Ordinal range
Defines temporal or index boundaries. The section follows the active timeline mode:
- *Absolute* or *Relative*: **Time range**, described under [Time range](/docs/visualizations/#time-range).
  - The x-axis counts from Start: with an event at Start on the *Absolute* timeline, time 0 is that event, and each row is drawn from its own participant's Start, so all rows line up on it; the axis title says so, for example *Time from Task start / ms*. Each row ends at its own end of the range. On the *Relative* timeline each row's 0 to 100 % is its own range. Dragging to pan, linked hovering and the shared timeline end pause while the axis counts from an event.
- *Ordinal*: **Ordinal range**, with **Start** and **End** (empty is *Auto*) limiting sequence start and end fixation indices. Events do not bound an ordinal range.

### Areas of Interest
Narrows which AOIs this plot ranges over.
- **Included**: *All* or a saved AOI selection; fixations on other AOIs are fixations in no AOI in this plot.
  - **AOIs only**: Leaves fixations in no AOI undrawn and drops *No AOI* and *Outside the stimulus* from the legend.
- **Edit AOIs & selections**: Opens the [AOI Library](/docs/workspace/aoi-library/) to customize names, colors, joins, and selections.

### Eye movements
Narrows which eye-movement types this plot draws. Fixation is one of them: a selection without it hides the fixation layer (the tall AOI bands).
- **Eye-movement type selection**: A dropdown containing *All* and the saved eye-movement type selections. The library ships *Just fixations*, which keeps the fixation layer and drops every other type; a selection with no members draws no gaze at all, leaving an events-only timeline.
- **Edit eye-movement types & selections**: Opens the [Eye-movement Type Library](/docs/workspace/eye-movement-type-library/) to customize classification categories and selections.

### Events
Narrows which event channels this plot draws under each row, in *Absolute* and *Relative* modes, whenever the stimulus has event data.
- **Included**: A dropdown containing *All* and the saved event selections (matched by displayed channel name, portable across stimuli). The library ships *No events*, which holds no channels, so picking it hides the event strips.
- **Edit events & selections**: Opens the [Event Library](/docs/workspace/event-library/) to customize event names, colors, ordering, and selections.

### Export
Located at the bottom of the Pane:
- **Download plot**: Opens the [Figure Export](/docs/export/figures/) dialog to save the scarf plot as a PNG or JPG.
- **Download segments**: Opens the [Segmented Data](/docs/export/segmented-data/) export preset to this plot's stimulus, participant selection and AOI selection, over whole recordings.

## Interactivity

- **Sequence details**: Hovering over any fixation, saccade, or event strip displays a tooltip with details (e.g. duration, start/end times, and AOI or event name). A fixation names the AOIs of the plot's AOI selection it falls in, as its band draws them, or *No AOI* or *Outside the stimulus*.
- **Highlighting**: Hovering over a category (fixation, saccade, or specific AOI/event channel) in the legend temporarily highlights all matching segments across all participants and dims the rest. Clicking a legend category toggles a persistent highlight. With several plots selected, the click sets the same highlight in every selected Scarf Plot, [AOI Timeline](/docs/visualizations/aoi-timeline), [Transition Matrix](/docs/visualizations/transition-matrix), and the [AOI](/docs/visualizations/aoi-comparison), [Event](/docs/visualizations/event-comparison) and [Eye-movement](/docs/visualizations/eye-movement-comparison) Comparison that shows it; AOIs, No AOI, Outside the stimulus and event channels only carry over to plots on the same stimulus.
- **Linked hovering**: The hovered moment and participant are marked in the other plots of the workspace, see [Linked Hovering Across Plots](/docs/visualizations/#linked-hovering-across-plots).

## Event Channels and Dynamic AOIs

When the stimulus has [event data](/docs/upload-data/events/), such as task markers or clicks, each event channel runs as a colored strip under every participant's gaze row. Overlapping events stack into lanes, and a thin gray line divides participants. Event strips are drawn only in *Absolute* and *Relative* modes.

![Scarf Plot of the Promo video stimulus with dynamic AOIs: the span each AOI is shown runs as a strip under every participant row.](/docs/images/scarf-plot-events.webp)

### When AOIs are shown

On a video, an AOI whose outlines are hidden for part of some participant's video gets a strip of when it is shown, in its own color, under the legend group **Shown**. The spans come from the AOI's outlines on each participant's video, drawn in the [AOI Library](/docs/workspace/aoi-library#video-stimuli) or read from an [AOI file](/docs/upload-data/smi-begaze#aoi-files). An AOI shown the whole time gets no strip, and neither does one counted by the marks in your file with no outline, since when it was shown is not known. Like event strips, they are drawn only in *Absolute* and *Relative* modes.

## Related

- [Scanpath](/docs/visualizations/scanpath/): the same fixations drawn over the stimulus, for one participant.
- [AOI Timeline](/docs/visualizations/aoi-timeline/): how attention is split between AOIs over time, pooled across participants.
- [Transition Matrix](/docs/visualizations/transition-matrix/): how often gaze moves from one AOI to another.
- [Scanpath Similarity](/docs/visualizations/scanpath-similarity/): how alike the AOI sequences of participant pairs are.
