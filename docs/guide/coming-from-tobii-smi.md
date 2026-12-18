# Tobii Pro Lab and SMI BeGaze metrics in GazePlotter

Most metrics of Tobii Pro Lab and SMI BeGaze have a counterpart in GazePlotter, often under another name. This page lists them, with the differences that change a number. The same word can mean different things: *Dwell time* in BeGaze adds saccades, in GazePlotter it does not.

The names and definitions are from two public manuals: [Tobii Pro Lab 1.162](https://s3.amazonaws.com/lynx.tobii/TobiiProLab_1_162_UserManual.pdf) and [SMI BeGaze 3.4](https://psychologie.unibas.ch/fileadmin/user_upload/psychologie/Forschung/N-Lab/SMI_BeGaze_Manual.pdf). Other versions can differ. This page compares definitions only, not exported values. *not verified* means that nobody checked that cell in the manual. Fixations, imports and AOI hits were [checked against both programs](/docs/advanced/validation/).

On this page: [names of metrics](#names-of-metrics), [means over participants](#means-over-participants), [other words](#other-words), [edges and AOI hits](#edges-of-a-time-range-and-aoi-hits), [heatmap](#match-a-heatmap), [what is missing](#what-gazeplotter-does-not-have).

To open your data, see [Tobii Pro Lab](/docs/upload-data/tobii-pro-lab/) and [SMI BeGaze](/docs/upload-data/smi-begaze/).

## Names of metrics

AOI is an Area of Interest. Page numbers of the manuals are in brackets. Pro Lab names are those of its TSV export, unless the cell names the Excel report. The last two rows are measures that GazePlotter does not have.

| GazePlotter | Tobii Pro Lab | SMI BeGaze | Difference |
| --- | --- | --- | --- |
| [Absolute dwell time](/docs/metrics/durations/#absolute-dwell-time) | Total duration of fixations (p. 107) | Fixation time [ms] (p. 249, 263) | None in the definition. BeGaze's *Dwell time [ms]* also adds the saccades that hit the AOI, so it is as long or longer |
| [Relative dwell time](/docs/metrics/durations/#relative-dwell-time) | no equal; nearest is the share of time in the Excel report (p. 119) | no equal; nearest is Fixation time [%] (p. 263) | GazePlotter divides by all the participant's fixation time, including fixations on no AOI. Pro Lab divides by the time on all AOIs. BeGaze divides by the length of the time window |
| [Fixation duration](/docs/metrics/durations/#fixation-duration) | Average duration of fixations (p. 107) | not verified | GazePlotter counts a fixation cut by the edge of the interval at its full length. Pro Lab's manual does not say how it counts such a fixation. Pro Lab's *Average duration of whole fixations* leaves it out (p. 103, 107) |
| [First fixation duration](/docs/metrics/durations/#first-fixation-duration) | Duration of first fixation (p. 107) | First fixation duration (p. 261 to 263) | None found in the definition. Pro Lab's manual does not say how long a first fixation cut by the edge counts. GazePlotter takes its full length |
| [Visit duration](/docs/metrics/durations/#visit-duration) | Average duration of Visit (p. 108) | not verified | Pro Lab adds the saccades, blinks and invalid data between the fixations of a visit. GazePlotter adds only the fixations, so its value is lower for a visit of several fixations |
| [Time to first fixation](/docs/metrics/counts-latency/#time-to-first-fixation) | Time to first fixation (p. 107) | Entry Time [ms] (p. 249, 261, 263) | For an AOI never fixated, BeGaze gives "-" and GazePlotter an empty cell. For a fixation already in progress at the start, GazePlotter gives 0. Pro Lab's manual does not say what it gives |
| [Fixation count](/docs/metrics/counts-latency/#fixation-count) | Number of fixations (p. 107) | Fixation count (p. 262) | GazePlotter counts a fixation cut by the edge of a time range only if its midpoint lies inside the range |
| [Visit count](/docs/metrics/counts-latency/#visit-count) | Number of Visits (p. 108) | Glances count (p. 262) | None in the definition. BeGaze's *Revisits* is this count minus 1 |
| [Was fixated](/docs/metrics/counts-latency/#was-fixated), as a mean | percentage of Participants that fixated the AOI, in the Excel report (p. 119) | Hit Ratio (p. 219) | None in the definition, with **Min fixations** 1 and **Min dwell (ms)** 0, the defaults |
| [Visible time](/docs/metrics/durations/#visible-time) | none in the manual | Visible time [ms] (p. 262) | None in the definition. The times were [compared for one study](/docs/advanced/validation/#begaze-aoi-files) |
| [Eye-movement count](/docs/metrics/eye-movement/#eye-movement-count) of saccades | Number of saccades (p. 110) | not verified | Pro Lab counts only whole saccades: with a fixation before and after, and wholly inside the interval (p. 103). GazePlotter counts all saccades |
| [Time to first eye movement](/docs/metrics/eye-movement/#time-to-first-eye-movement) of a saccade | Time to first saccade (p. 111) | none; *Saccade latency* (p. 249) is the time between two saccades | For a saccade in progress at the start GazePlotter gives 0. Pro Lab leaves it out, because it counts only whole saccades (p. 103) |
| [Event count](/docs/metrics/events/#event-count) | Number of Events (p. 106) | not verified | GazePlotter counts each event name separately. Pro Lab's manual does not say whether it does |
| [Time to first event](/docs/metrics/events/#time-to-first-event) | Time to first Event (p. 106) | not verified | GazePlotter gives a time for each event name separately. For an event in progress at the start of a time range, it gives 0 |
| [Transitions](/docs/metrics/transitions/#transitions) | none in the manual | not verified | By default GazePlotter also counts steps within one AOI and to no AOI. Compare **Count mode** and **Fixations in no AOI** with the settings of the other program |
| none; nearest is Absolute dwell time | Total duration of Visit (p. 108) | Dwell time [ms] (p. 249, 263) | Pro Lab also adds the saccades, blinks and invalid data within a visit, BeGaze the saccades that hit the AOI. Absolute dwell time is shorter or equal |
| none | Total, average and first duration of Glances, Time to first Glance (p. 108) | glance duration | In both programs a glance also includes the saccade into the AOI |

For Pro Lab's minimum and maximum duration of fixations, use Fixation duration with **Summary** set to *Min* or *Max*. **Summary** is offered for metrics that give [one number](/docs/metrics/#one-value-per-aoi-or-one-number) instead of one per AOI.

## Means over participants

In GazePlotter, a participant who never looked at an AOI is in the mean of dwell time, Fixation count and Visit count as 0. The Excel report of Pro Lab has two versions of these metrics (p. 119 to 121). The plain one averages only the recordings with a fixation on the AOI. The one that ends in *(include zeroes)* averages as GazePlotter does. Compare GazePlotter's mean with that one.

GazePlotter gives each participant the same weight. The exception is the mean of a duration in [three comparison plots](/docs/methods/counting/#across-participants), which is over single fixations, visits, eye movements or events.

## Other words

| You know | In GazePlotter |
| --- | --- |
| Gaze plot, scan path | [Scanpath](/docs/visualizations/scanpath/) |
| Heat map, attention map | [Fixation Heatmap](/docs/visualizations/fixation-heatmap/) |
| Gaze filter (Pro Lab) | [Classification](/docs/workspace/classification/), one setting for the whole study |
| Time of Interest of a stimulus (Pro Lab) | the stimulus itself |
| Your own Time of Interest (Pro Lab) | an event with a duration, picked in the [time range](/docs/visualizations/#time-range). It comes in with the [TSV export](/docs/upload-data/tobii-pro-lab/#events), not with the project folder |
| Trial (BeGaze) | a recording: one participant on one stimulus. If a participant saw a stimulus twice, [separate the two showings](/docs/upload-data/smi-begaze/#not-read) before you load an export |
| `White Space` and `-` (BeGaze export) | both become No AOI. An export does not keep the difference between them |

## Edges of a time range and AOI hits

| Question | Tobii Pro Lab | SMI BeGaze | GazePlotter |
| --- | --- | --- | --- |
| What is added of a fixation cut by the edge? | the manual does not say. The metrics of *whole* fixations leave it out (p. 103, 107) | not verified | [depends on the metric](/docs/methods/counting/#fixations-at-the-edge-of-a-time-range): only the part inside for dwell time, the full length for Fixation duration |
| When is a fixation on a moving AOI? | the manual does not say | when its position is inside at one moment of the fixation, [seen in one experiment](/docs/advanced/validation/#aois-in-the-begaze-folder) | when it is inside in [any video frame](/docs/methods/counting/#which-aoi-a-fixation-counts-on); dwell time gets only the time covered |
| On which AOI does a fixation on two AOIs count? | the manual does not say | the export of events names one | on both; [sequence metrics](/docs/methods/counting/#which-aoi-a-fixation-counts-on), such as transitions, are then not computed |

A *whole* fixation in Pro Lab also has a saccade before and after it and lies wholly within the AOI (p. 103). GazePlotter has no such metrics.

Time 0 of an imported recording is the stimulus onset for Pro Lab and the start of the trial for BeGaze, with [a few exceptions](/docs/methods/counting/#time-0-and-the-end-of-a-recording).

When your export contains AOI hits, GazePlotter counts by these marks, not by its own outline rule.

## Match a heatmap

For the look of a Pro Lab heatmap, set **Radius R** of the Fixation Heatmap to 1.28 times Pro Lab's radius, **Normalization** to *Mean per participant*, and the same time span. [The full recipe](/docs/visualizations/fixation-heatmap/#coming-from-tobii-pro-lab) has every setting and what cannot match. The factor is calculated from the formulas, not checked against a Pro Lab image. The settings of BeGaze's heatmap were not compared.

## What GazePlotter does not have

- It does not record gaze, show stimuli or run an experiment. Record in the tracker's own software.
- It does not map gaze from glasses onto a snapshot. Map it in Pro Lab and export it.
- It has no metrics of pupil size, of saccade amplitude, velocity or direction, or of saccades into and out of an AOI. Take these from your old program.
- It has no metrics of mouse clicks on an AOI, of skin conductance or of reading, such as regressions. Clicks come in as events, and [Event count](/docs/metrics/events/#event-count) counts them for the whole stimulus.
- It has no option to leave out fixations cut by the edge of a time range.
- It draws no heatmap from raw gaze samples, only from fixations.
- It does not correct drift and does not let you move or edit single fixations.
- It classifies eye movements only for data from Tobii Pro Lab. For BeGaze data it takes the fixations that BeGaze found.
- It runs no significance test. [Export the metrics](/docs/guide/statistics/) to a statistics program.
