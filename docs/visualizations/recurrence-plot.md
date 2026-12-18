# Recurrence Plot: when one person looks at the same place again

A Recurrence Plot shows when one participant's gaze comes back to a place it was at before. Both axes are the same fixations in order, from 1 to the last. A cell is filled where two fixations are at the same place: near each other, or on the same Area of Interest (AOI). Runs of filled cells show repeated paths and long stays.

On this page: [Reading the plot](#reading-the-plot), [Patterns](#patterns), [Settings](#settings), [Numbers for the plot](#numbers-for-the-plot), [How it is computed](#how-it-is-computed), [Report](#report), [Reference](#reference).

![Recurrence Plot of one participant on the Yarbus Remember clothes stimulus: 45 fixations on both axes, with filled cells where two fixations are on the same AOI, in the color of that AOI.](/docs/images/recurrence-plot.webp)

| | |
| --- | --- |
| Answers | Does this person return to places? Soon or late? Do they repeat a path? |
| Shows | One participant on one stimulus |
| Metric | None to pick. [Recurrence metrics](/docs/metrics/rqa/) give numbers, but [only for AOIs](#numbers-for-the-plot) |
| Left out | Fixations that begin outside the time range. Fixations without a gaze position, unless **Recurrence** is *AOI*. With *AOI*, also [fixations in no AOI](#settings), by default |
| Not drawn when | Fewer than 2 fixations are left. With *AOI*, two shown AOIs share a fixation. The recording lacks [the event](/docs/visualizations/#who-is-left-out-by-a-time-range) that the time range counts from |

## Reading the plot

Fixation 1 is at the bottom left. **Fixation j** runs to the right, **Fixation i** upwards.

| Mark | Meaning |
| --- | --- |
| Filled cell | Fixations i and j are at the same place |
| Color | The AOI that fixation j, the column, was on longest. Blue if that fixation was on no AOI. With *Fixed distance* or *Fixed grid*, every cell is blue when shown AOIs share fixations |
| Empty cell | The two fixations are not at the same place |
| Diagonal from bottom left to top right | Each fixation with itself, always filled |
| Gray area | Hidden by **Masking** |
| Thin lines across the plot | Where one occurrence of an event ends and the next starts. Fixations of two different occurrences never recur |

The two halves beside the diagonal mirror each other: the pair of fixations 4 and 34 is in both. Only the colors can differ, because they follow the column. The farther a cell is from the diagonal, the more fixations lie between the two.

### Patterns

| Pattern | What happened |
| --- | --- |
| Line parallel to the diagonal | Fixations were repeated later in the same order. The length of the line is the number of fixations repeated. Its distance from the diagonal is how many fixations later |
| Line at a right angle to the diagonal | Fixations were repeated in the opposite order |
| Horizontal line below the diagonal, vertical line above it | One fixation at a place, and later several in a row there |
| Vertical line below the diagonal, horizontal line above it | Several fixations in a row at a place, and later a single one there |
| Filled square on the diagonal | Several fixations in a row at one place: a stay |
| Filled cells only near the diagonal | Returns soon after, none after a long time |

Each horizontal line has a vertical twin in the other half, and both show the same pairs of fixations.

A long stay also makes lines parallel to the diagonal, right beside it. Such a line is not a repeated path.

The meaning of parallel, horizontal and vertical lines follows [Anderson et al. (2013)](#reference). They read only the half above the diagonal, so compare with their figures there.

### Hovering

Hover a cell to read both fixations and the AOIs they are on. [Linked hovering](/docs/visualizations/#linked-hovering) marks both fixations in other plots, and the other way round.

## Settings

- **Recurrence**: when two fixations count as at the same place. Without gaze positions, only *AOI* is offered.
  - *Fixed distance* (default): they are at most **Radius** apart.
    - **Radius** (1 to 500, default 50), in the units of the gaze data, mostly pixels. The default is not fitted to your screen. Anderson et al. use 1 to 2 degrees of visual angle, the size of a thing as the eye sees it. [Choosing a radius](/docs/visualizations/fixation-heatmap/#choosing-a-radius) shows how to work out the pixels of one degree.
  - *Fixed grid*: they are in the same cell of a grid laid over the fixations shown.
    - **Cells per axis** (2 to 100, default 10). The grid spans from the leftmost to the rightmost fixation and from the top to the bottom one. The cells therefore have another size for another person or time range. Two close fixations on either side of a cell border do not recur.
  - *AOI*: they are on the same AOI. A fixation belongs to the AOI [it was on longest](/docs/methods/counting/#which-aoi-a-fixation-counts-on).
    - **Fixations in no AOI**:
      - *Skip* (default): leaves them out. The numbers on the axes count only the other fixations.
      - *Skip Outside the stimulus*: leaves out only fixations beside the picture or video. On a recording without a picture or video of known size, it works as *Keep*.
      - *Keep*: leaves all fixations in. No AOI and Outside the stimulus are then two places like AOIs, so two fixations in No AOI recur even if they are far apart.
- **Duration weighting** (off): the longer the two fixations, the more opaque the cell.
- **Highlight**: keeps the color of cells on lines and turns the other cells light gray.
  - *None* (default), *Diagonal lines*, *Horizontal lines* or *Vertical lines*, as they look in the plot. The diagonal itself is not a line.
  - **Min line length** (2 to 20, default 2): how many cells in a row make a line. It changes only the highlight.
- **Masking**: *None* (default), *Diagonal*, or *Diagonal + lower*, which leaves only the half above the diagonal.
- **Areas of Interest**: *All* (default) or a saved [selection](/docs/workspace/aoi-library/#aoi-selections). Fixations on other AOIs count as No AOI.

**Stimulus** and the [time range](/docs/visualizations/#time-range) work as in every plot. **Participant** is the one person shown. For another person, click **Duplicate** and pick them in the copy.

If two shown AOIs share a fixation, *AOI* cannot be used, and the plot names the two AOIs. Pick an AOI selection without one of them.

Varjo files and [time-series CSV files](/docs/upload-data/custom-csv/) have no fixations: a run of samples on one AOI counts as one fixation. Returns within such a run are not visible.

## Numbers for the plot

GazePlotter computes [Recurrence rate, Determinism and Laminarity](/docs/metrics/rqa/) from AOIs only. They describe this plot only when all of these hold:

1. **Recurrence** is *AOI*.
2. **Fixations in no AOI** and the AOI selection are the same in the plot and in the metric.
3. **Min line length** is the same as **Min line** in the metric.
4. The plot and the metrics have the same time range, and no fixation crosses its start. The plot takes only fixations that begin in the range. The metrics also take a fixation that began before and reaches into it.
5. If one fixation can be on two AOIs in turn, as under a moving outline on a video, no fixation crosses the end of the range either. The plot assigns the whole fixation to an AOI, the metrics only its part inside the range.

For *Fixed distance* and *Fixed grid* there are no numbers. Do not report the metrics beside such a plot.

> In the demo study, Astrid made 45 fixations on *Yarbus Remember clothes*, all on AOIs. With *AOI*, her Recurrence rate is 21.3%, Determinism 67.3% and Laminarity 82.0%. With **Start** at 1 ms, the plot shows 44 fixations, because her first one began at 0 ms. The metrics still use 45.

Compare recurrence only between plots that use the same AOIs, or the same radius. Larger AOIs and a larger radius make more fixations recur.

## How it is computed

For N fixations, the cell (i, j) is filled when:

```txt
Fixed distance:  √( (xᵢ − xⱼ)² + (yᵢ − yⱼ)² ) ≤ Radius
Fixed grid:      fixations i and j are in the same grid cell
AOI:             fixations i and j have the same AOI
```

With **Duration weighting**, the opacity grows with (tᵢ + tⱼ), the two durations added, relative to the largest sum in the plot. The palest cell has an opacity of about 0.4.

## Report

Give the participant and stimulus, the number of fixations, **Recurrence** with its radius, grid or AOIs, **Fixations in no AOI**, and the time range. To adapt:

> Recurrence of Astrid's 45 fixations on Yarbus Remember clothes. Two fixations recur if they are at most 50 px apart.

With AOIs, add the numbers:

> Two fixations recur if they were longest on the same AOI. Fixations in no AOI were left out. Recurrence rate was 21.3%, determinism 67.3% and laminarity 82.0% (minimum line length 2).

See [what to report](/docs/guide/paper/#what-to-report) for the rest.

A plot with *AOI* saved before version 2.0 opens with *Skip* and shows fewer fixations. Before 2.0, fixations in no AOI stayed in, each recurring only with itself. *Keep* brings them back, but they now recur with each other.

## Reference

Anderson, N. C., Bischof, W. F., Laidlaw, K. E. W., Risko, E. F., & Kingstone, A. (2013). Recurrence quantification analysis of eye movements. *Behavior Research Methods*, 45(3), 842-856. [https://doi.org/10.3758/s13428-012-0299-5](https://doi.org/10.3758/s13428-012-0299-5)
