# Fixation Heatmap: an eye-tracking map of where people looked

A Fixation Heatmap, also called an attention map, shows where people looked on one stimulus. Every fixation adds a soft round spot, and the color is strongest where the most fixation time came together.

On this page: [Reading the map](#reading-the-map), [Limits](#what-a-heatmap-does-not-show), [Two groups](#two-groups), [Settings](#settings), [Choosing a radius](#choosing-a-radius), [Playback](#playback), [How it is computed](#how-the-map-is-computed), [Match Tobii Pro Lab](#coming-from-tobii-pro-lab), [Report](#report-these-settings).

![Fixation Heatmap of 13 participants on the Yarbus Remember clothes stimulus: most fixation time lies on the heads and upper bodies of the people in the painting.](/docs/images/fixation-heatmap.webp)

| | |
| --- | --- |
| Answers | Where on the picture did people look most? Which parts did nobody fixate? |
| Shows | One stimulus; all participants, a selection or a group in one map |
| Metric | None to pick. **Accumulate** sets fixation time (default) or number of fixations |
| Left out | Fixations without a gaze position. Participants who have no fixation with a gaze position in the time range. Participants [without the event](/docs/visualizations/#who-is-left-out-by-a-time-range) that the time range counts from |
| Not drawn when | The stimulus has no gaze positions. The selected participants have no fixation in the time range. No fixation falls on the picture. The plot is too small |

The map is made from the fixations in your files, or from those that GazePlotter [classified](/docs/workspace/classification/). It cannot be made from raw gaze samples.

## Reading the map

| Mark | Meaning |
| --- | --- |
| Color | Fixation time or count from all fixations within the radius R, the near ones weighing more. It is not the time spent on that pixel |
| No color | No fixation within R, or a value close to 0 |
| Color bar | The colors as they look on white. A cap at its end means that a **Scale max** was typed: larger values take the top color |

The title of the color bar says what the map rests on: *Fixation duration share / % (R = 123 px (3.0°); N = 12; t ≥ 1000 ms)*.

- Degrees of visual angle, the size of a thing as the eye sees it, appear where they are known, for the center of the screen. A range such as *2.8 to 3.3°* means that screens or viewing distances differed between people.
- N is the number of participants in the map. *N = 11 of 12* means that the time range left one out.

Hover the title for notes, such as how many fixations lie off the picture or have no position.

The map is cut at the edge of the picture. Without a picture, the frame holds the fixations on the stimulus plus a margin of R, the same for every selection and time range. A few fixations far from all others can lie outside the frame; they still count. If participants saw [different videos](/docs/workspace/stimuli-library/#each-participants-own-video), the map lies on an empty screen.

### Hovering

A dashed ring of radius R follows the pointer, and the tooltip describes the fixations in it. **Share of fixation time**, or **Share of fixations**, is the part of their own total that participants spent in the ring, averaged over N. **Participants** counts those of the N with a fixation in the ring, and **Largest contributor** names the one who adds most.

Other plots of the stimulus [mark the participants in the ring](/docs/visualizations/#linked-hovering).

## What a heatmap does not show

- Time and order. One long look and many short ones can give the same color. A [Scanpath](/docs/visualizations/scanpath/) shows the order.
- How strong a hot spot is, by color alone. With **Scale max** on *Auto*, every map reaches the top color, however little people looked. Read the number at the end of the color bar.
- What was not seen. A place without color may have been seen from the side, or tracking was lost there.
- Whether a difference is real. The map is not a test. [AOI Comparison](/docs/visualizations/aoi-comparison/) gives numbers per area.

Check these before you trust a map:

- With few participants, one person can make a hot spot. Look at **Participants** and **Largest contributor**, and turn on **Show fixations**.
- The first fixation often lies on a fixation cross or the center of the screen. To leave it out, set **Start** to 500 or 1000 ms.
- A calibration error, or a picture in the wrong place, moves the whole map. With **Show fixations**, see whether [the dots lie beside their target](/docs/visualizations/scanpath/#when-fixations-lie-beside-their-target).
- On a video, a map of the whole recording mixes scenes. Use [playback](#playback) with a short trail, or a time range with one scene. For glasses and screen recordings, map the gaze onto a snapshot in Tobii Pro Lab.
- A time-series CSV file has no fixations: each run of rows on one AOI counts as one. Use a [layout with one row per fixation](/docs/upload-data/custom-csv/).

## Two groups

Make one map per group: [Compare two groups](/docs/guide/compare-groups/) has the steps, and groups come from a [table of your participants](/docs/workspace/participant-library/#add-a-table). Both normalizations give one value per participant, so the groups may differ in size.

Exported figures do not [share a scale](/docs/visualizations/#shared-scales), even when the maps on the board do. Before you export, select both plots and type the larger of the two maximums into **Scale max**.

> In the demo study, maps of *Yarbus Remember clothes* end at 7.72% for *Caption readers* (N = 8) and at 10.3% for *Caption skippers* (N = 5).

## Settings

- **Accumulate**: what a fixation adds.
  - *Duration* (default): its time in ms, only the part inside the time range.
  - *Count*: 1, if its midpoint is in the time range.
- **Normalization**: how participants are combined.
  - *Share per participant* (default): each person's map is divided by their own total, then the maps are averaged, in %. Everyone weighs the same.
  - *Mean per participant*: the maps are averaged in ms or fixations. People who looked longer weigh more.
- **Radius R**: how far a fixation reaches, in the units of the gaze data, mostly pixels. Empty is *Auto*, and the field shows the value used. See [Choosing a radius](#choosing-a-radius).
- **View**: both views show the same values.
  - *Heatmap* (default): colors that rise with the value.
    - **Color scale** (*Yellow to red*): a built-in palette or your own. A continuous scale fades in over its lowest 5%. A palette in steps has no fade: its first color covers every place within R of a fixation, with a hard edge.
    - **Opacity** (70%).
  - *Opacity map*: a mask over the picture that clears in proportion to the value.
    - **Mask color** (black) and **Mask opacity** (90%), the opacity where the value is 0.
- **Scale max**: the value that takes the top color, or at which the mask is fully clear. *Auto* is the largest value in the map, rounded up to three significant digits. In the opacity map, *Auto* is half of that. Changing **Accumulate** or **Normalization** sets it back to *Auto*.
- **Background**, if the stimulus has a picture or video:
  - *Full color* (default), *Grayscale*, or *Dimmed grayscale*, which is half faded to white.
  - *None*: white inside the outline of the picture. Only on this background do the colors match the color bar.
- **Show fixations** (off): a dot for every fixation, also for those beside the picture.

A picture whose [place on the screen](/docs/workspace/stimuli-library/#where-a-picture-was-shown) is not known is not drawn.

**Stimulus**, [**Participants**](/docs/visualizations/#participants) and the [time range](/docs/visualizations/#time-range) work as in every plot. If the time range is an event on *Every*, all occurrences go into one map.

## Choosing a radius

Leave **Radius R** on *Auto*, and [type the screen size and viewing distance](/docs/workspace/stimuli-library/#screens-real-pictures-and-distance) if you know them. *Auto* takes the first of these rules that applies:

1. If visual angle is known for everyone with fixations on the stimulus: 3 degrees, so that σ, the spread of one spot, is 1 degree. Visual angle comes from the screen size and viewing distance, or from the width and distance of a real picture that gaze was mapped onto. GazePlotter uses the median number of pixels per degree.
2. Otherwise: 5% of the longer side of the area that holds the middle 98% of all fixations on screens in the study. This follows only how widely the gaze is spread. For gaze mapped onto a picture, or in units that nobody described, the area is that of this stimulus alone.

*Auto* gives the same radius for every selection of participants. A spot of σ = 1 degree cannot separate small items such as the entries of a legend; use AOIs for those.

To work out R yourself, take the size of one degree on the screen, 2 × d × tan(0.5°), at the viewing distance d:

> A screen 527 mm and 1920 px wide is seen from 650 mm. One degree is 11.3 mm, or about 41 px. For σ = 1 degree, type R = 124.

Away from the center, one degree covers more pixels: on this screen about 16% more at the left and right edges, and 22% more in the corners.

## Playback

To play the map over the recording, click play under the plot, or press `Space` with the pointer over the plot.

- **Trail length**: how much of the past is in the map at each moment. Empty is *All*: everything since the start of the time range. The default is *All* on a picture and 2000 ms on a video. You can also drag the start of the filled part of the bar; at the left end, the trail is *All*.
- **Playback speed**: 0.25× to 2×, 1× by default.

The colors keep their scale while the map plays: each moment is divided by the same totals and the same N as the whole map.

The moment at which you pause or release the bar is saved with the workspace. An exported figure shows that moment, on a video with its frame.

There is no saved moment before you play, and after a video has played to its end. The figure then shows the whole range without a frame, even while the screen shows a video's first trail. If you need a frame in the figure, pause at a moment first.

If a video and the gaze are out of step, set the video's [**Starts at**](/docs/workspace/stimuli-library/#when-the-video-begins).

Select other heatmaps or scanpaths too, and they [play together](/docs/visualizations/scanpath/#playing-together). With *Every* occurrence of an event, the time between occurrences is skipped. If the event starts at different moments in different recordings, the map cannot be played.

## How the map is computed

For participant j with fixations i in the time range, each with a position x and a weight w (its duration in the range, or 1):

```txt
Mean per participant:   value(p) = (1 / N)   Σⱼ Σᵢ wᵢⱼ K(p − xᵢⱼ)
Share per participant:  value(p) = (100 / N) Σⱼ (1 / Wⱼ) Σᵢ wᵢⱼ K(p − xᵢⱼ)
```

Wⱼ is the sum of the participant's weights. It includes fixations outside the picture, but not those without a position. N counts the participants with Wⱼ above 0.

K is the kernel, the shape of one spot. It is a Gaussian with σ = R / 3, cut so that it reaches 0 at R:

```txt
K(d) = ( exp(−d² / 2σ²) − exp(−4.5) ) / ( 1 − exp(−4.5) )   for d < R,   0 beyond
```

- K is 1 at its center. For example, with *Mean per participant* and N = 1, one fixation of 300 ms has a peak of 300 ms.
- The full width at half height is 0.78 R.
- The map has cells of R / 16, and at most about 4.2 million of them. With a very small radius on a large stimulus, the cells grow. Once they are larger than R / 12, peaks read low by about 2% or more, and a note on the color bar title says so.

## Coming from Tobii Pro Lab

To get the look of a Pro Lab heatmap, type 1.28 times Pro Lab's radius into **Radius R**. The full recipe:

| Setting here | What to set |
| --- | --- |
| Fixations | The same as in Pro Lab: from its export, or from [I-VT](/docs/workspace/classification/#i-vt) with the values of its gaze filter |
| **Accumulate** | *Duration* for Pro Lab's Absolute or Relative duration, *Count* for its counts |
| **Normalization** | *Mean per participant* |
| **Radius R** | 1.28 × Pro Lab's Radius in px: for 100 px, type 128 |
| Time range | The same span as the Time of Interest |
| **Scale max** | *Auto*, if it is automatic in Pro Lab. Otherwise, for the absolute maps, Pro Lab's Scale max value in ms or fixations divided by N |
| **Opacity** | 80, Pro Lab's default |
| **Color scale** | *New palette…* with green, yellow and red. People with red-green color blindness cannot read it well |
| **View** | *Opacity map* for an Opacity map. Black and 90% are the defaults in both |
| **Background** | *Full color* for Pro Lab's Image, *None* for White. Black and Transparent are not offered |

What matches and what does not:

- The width of a spot at half height matches to 1%. With the same radius in both, spots here would be 22% narrower.
- The foot of a spot is wider here: it reaches 0 at 1.28 times Pro Lab's radius. The two spots differ by at most 7% of their peak.
- Pro Lab adds the participants up, and GazePlotter divides by N. This changes the numbers, not the shape.
- Pro Lab's Relative maps always end at 100%, so there is no Scale max to carry over. As shares of all fixations in the Time of Interest, they have the shape of the absolute maps. The manual also mentions dividing Relative duration by the viewing time; the shape would then differ if viewing times differ.
- A Pro Lab map made with the Raw gaze filter comes from gaze samples and cannot be matched.

The factor 1.28 is calculated from the formulas of both programs, Pro Lab's from its [manual 1.162](https://s3.amazonaws.com/lynx.tobii/TobiiProLab_1_162_UserManual.pdf), appendix C. It was not checked against an image from Pro Lab: compare the width of one lone spot in both.

On a [snapshot](/docs/upload-data/tobii-pro-lab/#snapshots-and-frames), both radii must be in the pixels of the snapshot.

## Report these settings

Give:

- the GazePlotter version, and who classified the fixations: the tracker's software and filter, or GazePlotter's I-VT or I2MC ([text to copy](/docs/workspace/classification/#methods-text));
- the stimulus, N, the time range, **Accumulate** and **Normalization**;
- R and σ, in pixels of the screen or of the picture, and in degrees if known, with the screen size and the viewing distance;
- **Scale max** and the color scale.

To adapt, with the demo study:

> The heatmap of Yarbus Remember clothes was computed in GazePlotter 2.0.0 from the fixations classified by [software and filter] (N = 13, whole recording). Fixation durations were smoothed with a Gaussian kernel (σ = 25 px, cut to zero at R = 75 px), divided by each participant's total fixation duration and averaged over participants. The color scale ends at 8.34%, the peak of the map.

Say who is missing from N. See [what to report](/docs/guide/paper/#what-to-report) for the rest.
