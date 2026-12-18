# Scarf Plot: the AOI sequence of each participant

A scarf plot, also called a sequence chart, shows which Area of Interest (AOI) each participant looked at, and when. Every participant has a row, time runs to the right, and every fixation is a band in the color of its AOI. Compare the rows to see where people agree on an order and who differs.

On this page: [Reading the plot](#reading-the-plot), [Settings](#settings), [Events under the rows](#events-under-the-rows), [How it is computed](#how-it-is-computed), [Report](#report).

![Scarf Plot of the Yarbus Remember clothes stimulus: one row per participant, fixations as bands in the colors of the AOIs.](/docs/images/scarf-plot.webp)

| | |
| --- | --- |
| Answers | In what order did each person look at the AOIs? Who skipped one, came back to it, or stopped early? |
| Shows | One stimulus; a row for each participant, of all, a selection or a group |
| Metric | None: the plot draws the eye movements themselves |
| Left out | Participants without the event the time range needs. A participant who was not recorded on the stimulus keeps an empty row until you tick **Hide empty** |
| Not drawn when | Nobody has the event of the time range; the plot is not tall enough for its rows |

## Reading the plot

| Mark | Meaning |
| --- | --- |
| Tall band | A fixation, as wide as it lasted, in the color of its AOI |
| Tall band in gray | A fixation on none of the shown AOIs: *No AOI*, light gray, or *Outside the stimulus*, dark gray (default colors) |
| Band split into stacked colors | A fixation on several AOIs at once. The colors name the AOIs. They do not show how the time divides between them |
| Thin line | Another eye movement, such as a saccade or *EyesNotFound* (the tracker lost the eyes), in the color of its type, by default a gray |
| Strip under a row | An [event](#events-under-the-rows), or the time an AOI was on screen |
| Empty space | No data for this time, or an eye movement the plot's settings leave out |

- A fixation that a moving AOI outline covered for only part of its time is colored over its whole length. Its [dwell time](/docs/methods/counting/#which-aoi-a-fixation-counts-on) is shorter than the band.
- A fixation without a gaze position is not drawn on a stimulus where an AOI counts by outlines.
- Where eye movements overlap in time, the later one covers the earlier.
- Where many bands share one pixel, their colors blend. Make the plot wider or set a time range.

Rows follow the order of the [participant library](/docs/workspace/participant-library/). The legend lists every shown AOI, even one nobody looked at. Everything else is listed only if some row draws it.

### Two groups

Pick one group in **Participants**, click **Duplicate**, and pick the other group in the copy. Groups come from a [table of your participants](/docs/workspace/participant-library/#add-a-table). The plot tests nothing: see [what you may claim](/docs/guide/compare-groups/#what-you-may-claim).

Two Scarf Plots can [share the end of their time axis](/docs/visualizations/#shared-scales) on the board. Exported figures do not share it: type the same **End** into both before you export.

### Hovering and clicking

- Point at a band for the participant, the type, the AOIs, the order index (its place in the row, from 0), and the start, end and duration. Point at a strip for the event and its time.
- Other plots mark the moment and the participant you point at: see [linked hovering](/docs/visualizations/#linked-hovering). With **Timeline** *Relative* or *Ordinal*, or with an event at **Start**, they mark only the participant.
- Click an AOI, an eye-movement type or an event in the legend to highlight it; the others fade. A ring marks highlighted bands too short to see. Click again to undo. Selected plots [share the highlight](/docs/visualizations/#highlight-by-name).

## Settings

- **Timeline**: what the horizontal axis counts.
  - *Absolute* (default): elapsed time in ms.
  - *Relative*: each row is stretched to 100% of its own recording, or of its own time range. Band widths of two rows are then not comparable.
  - *Ordinal*: the order of eye movements. Each takes one step, whatever it lasted. Saccades and lost gaze take a step too, even when the plot hides them. Event strips are not drawn.
    - **Start** and **End** count these steps from 0, in place of the time range. An empty **End** (*Auto*) is the last step.
- **Areas of Interest**: *All* (default) or a saved selection. Fixations on AOIs left out count as *No AOI*.
  - **AOIs only** (off): fixations on none of the shown AOIs are not drawn or listed. Their time is then empty and looks like missing data.
- **Eye movements**: *All* (default), *Just fixations*, or your own selection from the [eye-movement type library](/docs/workspace/eye-movement-type-library/). A selection without *Fixation* hides the AOI bands.
- **Events**, when the stimulus has events: *All* (default), *No events*, or your own selection from the [event library](/docs/workspace/event-library/).
- **Hide empty** (off), under **Participants**: removes the rows of participants with no eye movement on the stimulus.

To show one AOI, click **Edit AOIs & selections**, make a selection with only that AOI, pick it and tick **AOIs only**.

**Stimulus**, [**Participants**](/docs/visualizations/#participants) and the [time range](/docs/visualizations/#time-range) work as in every plot. With an event at **Start**, every row counts from that event in its own recording, so the rows line up on it. The axis title then reads, for example, *Time from Task start / ms*. Each row ends at its own end of the range. With *Every* occurrence, the occurrences are joined, with a tick at each join.

## Events under the rows

Each [event](/docs/upload-data/events/) of the stimulus, such as a task or a click, is a colored strip under the row of its participant.

![Scarf Plot of the Promo video stimulus: under every participant's row, strips show six events, such as Cartography visible.](/docs/images/scarf-plot-events.webp)

- Different events at the same time lie in separate lanes, one under the other.
- Occurrences of one event that overlap or touch are drawn as one strip.
- An event without a duration is a small diamond.

On a video, an AOI whose outline is hidden for part of the video also gets a strip, under **Shown**: the time it is on screen. An AOI that is always on screen gets no strip. Neither does an AOI that counts by [marks from your file](/docs/guide/words/#marks-from-a-file) without an outline, because the file does not say when it was on screen. Outlines are drawn in the [AOI library](/docs/workspace/aoi-library/#video-stimuli) or read from an [AOI file](/docs/workspace/aoi-library/#import-aoi-files).

## How it is computed

Nothing is averaged or summed: each band is one eye movement from the file, or from the [classification](/docs/workspace/classification/) picked in GazePlotter. A time range cuts a band at its edge, so a fixation across the edge looks shorter than it was. Point at it for its full times.

A scarf plot gives no number for how alike two rows are. For that, use [Scanpath Similarity](/docs/visualizations/scanpath-similarity/). **Download segments** writes [one line per eye movement](/docs/export/segmented-data/).

## Report

Give the timeline, the AOIs, the time range, the order of the rows if it carries meaning, n, and who is missing. Do not describe a pattern from the picture alone; count it. A sentence to adapt:

> On Promo video, 12 of 13 participants fixated the AOI Cartography before any other AOI; the remaining participant never fixated it.

See [what to report](/docs/guide/paper/#what-to-report) for the rest.
