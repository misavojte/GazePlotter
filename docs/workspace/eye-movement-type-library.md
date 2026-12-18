# Eye-movement types: rename, join and check fixations and saccades

The eye-movement type library holds the types your gaze is sorted into, such as *Fixation*, *Saccade* and *Unclassified*. Open it with **Eye movements** in the panel, or with **Edit eye-movement types & selections** in a plot's settings.

The types come from your files or from GazePlotter's own classification. They hold for the whole study. One eye movement of a type in a recording is called a segment.

To change how fixations are found, click **Classification** under the list and see [fixation classification](/docs/workspace/classification/).

## Check the data first

Before you use the numbers, look for lost tracking and for people who differ from the rest.

Beside the list, **What a recording is made of** shows the first 10 seconds of one recording, colored by type. A shorter recording is shown whole. Grey is a gap. The strip starts at the recording with the median share of time in fixations. **Previous recording** and **Next recording** step to recordings with a lower and a higher share.

The table under the strip has a row per type:

| Column | What it says |
| --- | --- |
| **Count** | Number of segments |
| **Median length** | The median over people of each person's median length. Someone with many segments does not outweigh the rest |
| **Share of time** | Share of all recorded time |
| **Range across recordings** | The lowest and the highest share of one person |

The row **Gaps** is recorded time that no segment covers. A high share of *EyesNotFound* or of gaps in one person points to lost tracking.

Click a type to see how long its segments last:

- The bars count segments by length. The last bar holds all longer ones.
- Each dot is one person at their median length. The lowest dot is named.
- The dashed line is the median of the dots.
- For *Fixation* in data that GazePlotter classified, a grey band marks the lengths too short to be a fixation.

The button above the list picks one stimulus or **All stimuli**. All counts follow it.

## Rename a type

Some programs write types as codes, such as `0` or `Fix`. Click the type and type a better name in **Name**. The name in your file is kept, and no number changes. Metrics and selections that use the type follow the new name.

*Fixation* cannot be renamed or joined, because every Area of Interest (AOI) metric counts it. You can change its color and put it in selections.

## Join types

Join two types when your files write the same thing in two ways, such as `Saccade` and `sacc`. They then count as one type in every plot and metric.

Click a type and then **Join into another type…**, or use **Join several…** under **Actions**. To separate the types again, open the joined type, click **Show** beside **Made from**, then **Make it its own**.

Joining does not merge neighboring segments: two segments in a row still count as two.

## Selections of types

A selection is a saved set of types. Pick it at **Eye movements** in the settings of a Scarf Plot or an Eye-movement Comparison, and the plot draws only those types. Make one [as for participants](/docs/workspace/participant-library/#participant-selections).

A study with more than one type comes with the selection *Just fixations*. You can rename or delete it. A selection without any type draws no gaze at all.

The [eye-movement export](/docs/export/segmented-data/#the-dialog) offers the same selections, to write only some types to the file.

## What the library cannot do

- It cannot turn segments of one type into another, for example short fixations into *Unclassified*. For that, [classify the gaze samples again](/docs/workspace/classification/) with other values.
- It cannot delete a type. A type without segments stays in the list, such as *Saccade* after you switch to I2MC. [Eye-movement metrics](/docs/metrics/eye-movement/#which-types-there-are) then give 0 for its count, time and share.
