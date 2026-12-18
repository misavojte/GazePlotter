# Scanpath: one participant's fixations in order

A scanpath, also called a gaze plot, shows where one participant looked on a stimulus, and in what order. Each fixation is a numbered circle at its position, and the longer it lasted, the larger the circle. A line joins each fixation to the next. If the stimulus has a picture or video, the fixations lie over it, and you can play them back.

On this page: [Reading the plot](#reading-the-plot), [When fixations lie beside their target](#when-fixations-lie-beside-their-target), [Settings](#settings), [Playback](#playback), [Playing together](#playing-together), [How it is computed](#how-it-is-computed), [Report](#report).

![Scanpath of participant Astrid over a frame of the Promo video stimulus: numbered circles joined by lines, with the playback bar.](/docs/images/scanpath.webp)

| | |
| --- | --- |
| Answers | Where did this person look first, next, and for how long? What was on the video at that moment? |
| Shows | One stimulus, one participant |
| Metric | None: the plot draws the fixations themselves |
| Left out | Fixations outside the time range. Fixations without a gaze position. On a video, [until you play it](#playback): the fixations after the first 2000 ms, or after the **Trail length** you set |
| Not drawn when | The data has no gaze positions. The participant has no fixation on the stimulus, or none in the time range. The participant does not have an event that the time range counts from. The plot is too small |

## Reading the plot

| Mark | Meaning |
| --- | --- |
| Circle | One fixation, at its position on the stimulus |
| Size | How long the fixation lasted, compared with the longest fixation drawn |
| Color | When the fixation began. The key **Fixation onset / s** gives the seconds |
| Number | The fixation's place in order on this stimulus. Fixations without a gaze position are not counted. A time range keeps the numbers of the whole recording, so they need not start at 1 |
| Line | Joins a fixation to the next one. It is straight, not the path the eye took |
| Frame | The edge of the picture or video. A fixation outside the frame was beside the picture |

- Circle sizes cannot be compared between two scanpaths, or between two time ranges, because each plot scales to its own longest fixation. In the demo study, the largest circle on *Yarbus Remember clothes* is a fixation of 1140 ms for Astrid and of 513 ms for Bence.
- The size does not give the duration: even a very short fixation has a clearly visible circle. Hover a circle to read its duration, start, end and position.
- Where two numbers would overlap, only one is drawn. If numbers are missing, make the plot larger.
- Hovering a circle marks its moment and its participant in other plots. Hovering another plot of the same stimulus marks the fixation at that moment here. See [linked hovering](/docs/visualizations/#linked-hovering).

### When fixations lie beside their target

Do not move the picture until the fixations fit: you would then be choosing the AOI hits yourself. Instead, check these settings in the [stimuli library](/docs/workspace/stimuli-library/#screens-real-pictures-and-distance):

- the size of the screen;
- [where on the screen the picture was shown](/docs/workspace/stimuli-library/#where-a-picture-was-shown) in the experiment;
- [the corner from which the gaze positions are measured](/docs/workspace/stimuli-library/#where-the-gaze-data-start), if the file does not give it;
- for a video, [the moment it started](/docs/workspace/stimuli-library/#when-the-video-begins). If it is wrong, the video runs ahead of or behind its fixations.

If all of them are right, the offset most likely comes from the calibration of the eye tracker. GazePlotter does not correct it.

## Settings

- **Participant**: the person drawn. To show another person beside them, click **Duplicate** and pick the other person in the copy.
- **Background**, if the stimulus has a picture or video: *Full color* (default), *Grayscale*, *Dimmed grayscale*, or *None*, which is white.
- **Fixation color**:
  - *Time gradient* (default): the color shows when the fixation began. You can pick the color scale.
  - *Solid*: one **Color** for all fixations.
- **Order line** (on) and **Fixation numbers** (on).
- **Trail length** in ms: how much of the past stays visible during playback. Empty means *All*. The default is *All* on a picture and 2000 ms on a video.
- **Playback speed**: 0.25× to 2×, default 1×.

[**Stimulus**](/docs/workspace/stimuli-library/#pictures-and-videos) and the [time range](/docs/visualizations/#time-range) work as in every plot. A fixation that is only partly in the time range is drawn whole. If the time range covers *Every* occurrence of an event, no line joins the last fixation of one occurrence to the first of the next.

Scanpath has no AOI setting. To see the order of AOIs, use the [Scarf Plot](/docs/visualizations/scarf-plot/).

## Playback

Click play under the plot, or hold the pointer over the plot and press **Space**. Each fixation appears when it begins and fades out once it is older than **Trail length**. A video plays in step with the fixations.

- The bar covers the time range, by default the whole recording. Drag it to go to another moment.
- The colored part of the bar is the trail. Drag its start to make the trail longer or shorter.
- If the time range covers *Every* occurrence of an event, the time between occurrences is skipped. A tick on the bar marks where each next occurrence starts.

What the plot shows while it is not playing:

| Stimulus | Before you play | After it has played to the end |
| --- | --- | --- |
| Picture, or nothing attached | All fixations | The last moment, with its trail |
| Video | The fixations of the first 2000 ms, or of the trail you set | The same as before you play |

To see all fixations on a video at once, clear **Trail length** and drag the bar to its end.

### Playing together

You can watch several participants at once, or a scanpath next to a [Fixation Heatmap](/docs/visualizations/fixation-heatmap/). Hold Ctrl, Cmd or Shift and click the plots to select them, then click play on one of them.

All selected plots start at the moment of the plot you clicked and play at its speed. While they play, they pause and move together. Once they are paused, each bar moves only its own plot.

## How it is computed

- The radius of a circle in pixels is 4 + 11 × √(d / d_max). Here d is the duration of the fixation, and d_max the duration of the longest fixation drawn.
- With more than 150 fixations, all circles shrink: each radius is multiplied by √(150 / n), where n is the number of fixations, but never by less than 0.5. All circles also shrink in a small plot.
- A Custom CSV [time series](/docs/upload-data/custom-csv/#time-series) has no fixations. Each circle is then a run of rows on the same AOI, placed at the position of the first row. For a real scanpath, load a file with one row per fixation.

## Report

An exported figure shows the moment at which you last paused or released the bar, with its trail and, on a video, its frame. That moment is saved with the workspace.

Without such a moment, the figure shows all fixations. This is the case if you never played the plot or moved its bar, and after a video has played to its end. On a video, the figure then differs from the screen, which shows only the first 2000 ms or the trail you set.

In the caption, say which fixations are drawn (from your file, or [classified in GazePlotter](/docs/workspace/classification/)), how you chose this participant, and that circle size is relative to the longest fixation. One scanpath is an example, not evidence about the group. A caption to adapt:

> Scanpath of participant Astrid on Yarbus Remember clothes: 45 fixations, numbered in order. Larger circles are longer fixations (longest 1140 ms).

See [what to report](/docs/guide/paper/#what-to-report) for the rest.
