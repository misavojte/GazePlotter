# Eye-movement Type Library

The Eye-movement Type Library renames, colours, reorders and joins eye-movement types (such as fixations, saccades and unclassified events), and keeps type selections. It works like [every library](/docs/workspace/#how-every-library-works). Types are defined across the whole workspace.

Who classified the eye movements, the files' software or GazePlotter's I-VT or I2MC from gaze samples, is set in the **Classification** row under the list: see [Classifying eye movements](/docs/workspace/classification/). Switching to I2MC leaves a Saccade type with no segments, since I2MC writes none; the type stays until you delete it.

For how to choose types during data export, see [Segmented Data Export](/docs/export/segmented-data/).

## Opening the library

1. Select a [Scarf Plot](/docs/visualizations/scarf-plot/) or [Eye-movement Comparison](/docs/visualizations/eye-movement-comparison/) to open its [Pane](/docs/visualizations/#visualization-configuration-pane).
2. In the **Eye movements** section, click **Edit eye-movement types & selections**. It opens in a large dialog; the plots behind it follow every edit.

Or click **Prepare** in the header and pick **Eye movements**. **Close** (`×`) or `Esc` closes it; see [Closing a library](/docs/workspace/#closing-a-library).

## The list and a type's page

The stimulus picker in the header says where the counts are read: one stimulus, or *All stimuli*. Each row is a type with its colour, in the order of plot legends and timeline stacks. Beside the list, row for row with it, each person is a thin mark at the share of their recorded time spent in that type, on one axis from 0 to 100 %, with the median person's share at the row's end. A recording mostly of one type, such as lost tracking, stands apart. A type that is all of everyone's time says *all recorded time*.

Click a type: its page opens on the left. On one stimulus the right shows each person's recording as a grey band with every segment of the type on it, and **Segments** counts them; none, or far from the others (outside Tukey's fences, with four people or more), is in bold. On *All stimuli* it shows the same per person and stimulus, side by side.

- **Name**: rename raw names such as `0` or `Fix`; the name in your file is kept.
- **Colour**, **Segments**, **Occurs for** (how many people have it) and **Median length** (each person's median segment length, then the median over people, so people with many segments do not outweigh the rest). A type that a workspace saved without a colour gets its default colour.

Joining types shows both on each person's recording, each in its colour, before anything changes (on *All stimuli*, each type's marks and the joined type's).

Fixation's name is reserved: it anchors every AOI metric, so it can be recoloured and selected, never renamed or joined. Its page says why where **Join** would be.

Each plot picks a selection in its pane's **Eye movements** section to narrow which types it draws. The library ships *Just fixations*, holding only the fixation baseline; a selection with no members draws no gaze at all. Both are ordinary selections, so renaming or deleting them sticks.
