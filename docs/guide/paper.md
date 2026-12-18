# What to report about an eye-tracking analysis in a paper

For a paper made with GazePlotter, report the version, who classified the fixations, the Areas of Interest (AOIs), each metric with its settings, and how many participants each number is based on. The sentences to adapt use numbers from the demo study, so you can check them.

## The figure

1. Make the plot on the board as wide as the figure will be in print. Then the text keeps its size.
2. To compare two figures, type the same **Scale max** into both. [Exported figures share no scale](/docs/visualizations/#shared-scales), even if the plots on the board do.
3. Right-click the plot and click **Download plot**, or use **Export**, **Figures…** for [the format and the resolution](/docs/export/figures/). PNG at 300 DPI is the usual choice.
4. Write the caption. The figure does not name the plot, the stimulus or the participants. Say what the whiskers or bands are, and give n, the number of participants.

## What to report

| Report | Where to find it |
| --- | --- |
| The version of GazePlotter | the last entry of the Help menu (the question mark), such as *Version 2.0.0* |
| Eye tracker, sampling rate, screen size and viewing distance | your lab notes. GazePlotter has them only for some file formats |
| Who classified the fixations, with which method and values | the [methods text](/docs/workspace/classification/#methods-text) to copy. If the fixations come from your files, GazePlotter does not know the settings of the eye tracker's software. Add them yourself |
| Participants recorded, left out and why, and n for each number | [the import record](/docs/advanced/source-metadata/#not-imported), and **n =** in the tooltip of a comparison plot. For the [duration of fixations or visits](/docs/methods/counting/#across-participants), that n counts fixations or visits |
| How AOIs were made, whether they move or overlap, and whether they count by outlines or by marks from the file | the [AOI Library](/docs/workspace/aoi-library/#count-by-marks-or-by-outlines) |
| The time range and what time 0 is | the plot's settings; [time 0 by format](/docs/methods/counting/#time-0-and-the-end-of-a-recording) |
| Each metric with its settings | the line *Parameters* under the metric in a plot, and the [codebook](/docs/export/metric-data/#codebook) of the metric export |
| For transitions, recurrence and scanpath similarity: what happens to [fixations in no AOI](/docs/metrics/#fixations-in-no-aoi) | the metric's settings. *Parameters* and the codebook name this setting only after you change it. If you did not change it, report [the default](/docs/metrics/#fixations-in-no-aoi) |
| Whether a mean is over participants or over fixations | [Across participants](/docs/methods/counting/#across-participants) |
| What counts as 0 and what has no value | [Empty and 0](/docs/methods/counting/#empty-and-0) |
| The statistical test and the program | not GazePlotter: it [runs no test](/docs/guide/statistics/) |

As a supplement, add the metric table and its [codebook](/docs/export/metric-data/#codebook). Both hold the participants' names as GazePlotter shows them. The edit log in the same ZIP and [the saved study](/docs/about/privacy/#what-a-saved-file-holds) can also hold [the names from your original files](/docs/about/privacy/#what-exports-hold). Read all of them before you publish.

## Sentences to adapt

Replace the text in brackets, and every number, name and setting that differs in your study. SD is the standard deviation. The demo study does not say how its fixations were classified, so that part stays in brackets.

### Dwell time

> Dwell time was the summed duration of a participant's fixations on an AOI, without saccades, over the whole recording of the stimulus. It was computed in GazePlotter 2.0.0 (Vojtechovska & Popelka, 2026) from fixations classified by [software and filter]. A participant who never fixated the AOI counted as 0. Mean dwell time on Women faces in Yarbus Remember clothes was 1341 ms (SD 627, n = 13).

### Time to first fixation

> Time to first fixation was the time from [stimulus onset] to the start of the first fixation on the AOI. Of 13 participants, 8 fixated the AOI Visitor face. Their mean time to first fixation was 7618 ms (SD 3439). The other 5 have no value and are not in the mean.

Write "stimulus onset" only if [time 0](/docs/methods/counting/#time-0-and-the-end-of-a-recording) is the onset for your format.

### Transitions

> A transition was a step between two consecutive fixations, including steps within one AOI. Fixations on no AOI were kept in the sequence. Transition probabilities were computed for each participant and then averaged. The mean probability of a step from Women faces to Women bodies was 56.5% (n = 13).

If you set **Count mode** to *Visit changes*, write "between two consecutive visits" and leave out "including steps within one AOI".

### Heatmap

> The heatmap shows the fixation time of 13 participants on Yarbus Remember clothes, as a share of each participant's fixation time, averaged over participants. Each fixation was spread with a Gaussian kernel (σ = 25 px, cut to zero at 75 px). The color scale ends at 8.34%.

A heatmap describes the data and tests nothing. [Its page](/docs/visualizations/fixation-heatmap/#report-these-settings) lists every setting to report. For the other plots, see the section Report on each plot's page.

## Cite GazePlotter with its version

Cite [the article](/docs/#how-to-cite), and name the version in the text, because results can differ between versions: "GazePlotter 2.0.0 (Vojtechovska & Popelka, 2026)". The article describes scarf plots. The metrics are defined in this guide.

Also cite the sources of the methods you used. For I-VT and I2MC, they are listed under [Classification](/docs/workspace/classification/#references). For recurrence and scanpath similarity, they are on the pages of these [metrics](/docs/metrics/).

## Check

- Every mean has its n, and every time to first fixation stands with the number of people who looked.
- Someone with your data and your text could choose the same settings.
- A claim about a difference rests on a test, not on the figure. See [what you may claim](/docs/guide/compare-groups/#what-you-may-claim).
