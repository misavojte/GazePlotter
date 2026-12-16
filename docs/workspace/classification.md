# Classifying eye movements

A study's eye movements (fixations, saccades and the rest) are classified either by the eye tracker's software, as they are in the files, or by GazePlotter itself, from the raw gaze samples, with its own I-VT (Olsen, 2012) or I2MC (Hessels, Niehorster, Kemner and Hooge, 2017). The study has one such setting, so its participants compare. Every number can be traced to it: the setting and the values are stored with the study, and the methods paragraph states them.

**The read rule**: a recording reads GazePlotter's eye movements when the setting's method classified it, and otherwise its file's.

So a recording the method cannot classify (no gaze samples, no visual angle, values the method cannot run at its rate) keeps its file's eye movements, or has none and is left out. The Classification page says which recordings, why, and what would change it.

## Who classifies

- **The files**: the eye movements as the eye tracker's software classified and exported them. The plots and exports name the software, such as *Tobii Pro Lab* or *SMI BeGaze*.
- **GazePlotter I-VT**: a velocity threshold, Tobii's filter as Pro Lab runs it. It writes Fixation, Saccade, Unclassified and EyesNotFound.
- **GazePlotter I2MC**: two-means clustering, built for noisy data with lost samples, as with infants. It writes Fixation, Unclassified and EyesNotFound; the time between fixations is Unclassified, never Saccade.

A [Tobii Pro Lab project folder](/docs/upload-data/tobii-pro-lab#load-the-project-folder) holds no fixations, only samples: its import sets I-VT with the gaze filter selected in the project, and GazePlotter classifies after the study opens, with a progress line. Any other import that has gaze samples and no fixations sets I-VT with the *Fixation* preset, so the study never opens empty. An import that brings its own fixations keeps them until you choose a method.

## What a method needs

Both methods need two things of a recording, the [capabilities](/docs/advanced/headless#capabilities) *gaze samples* and *visual angle*. The angle between two gaze points needs where the eye was and where the screen was, in millimetres. Where the samples hold the eyes' positions, those are used at every sample. Where they do not, a screen and viewing distance typed in [Stimuli](/docs/workspace/stimuli-library#screens-real-pictures-and-distance) give it, or a real picture's width and distance when the gaze was mapped onto it, with the eye taken to sit straight in front of the screen's centre for the whole recording; the methods paragraph says so, with the values. A recording with neither is not classified, and says why.

| Capability | Meaning | To get it |
| :--- | :--- | :--- |
| Eye movements | The recording has eye movements, from its files or classified in GazePlotter. | Classify eye movements on the Classification page. |
| Gaze samples | The recording has raw gaze samples. | Import the recordings again from a Tobii Pro Lab project, or Tobii Pro Lab exports with the gaze point of each eye. |
| Visual angle | The size of the screen, or of the real picture the gaze was mapped onto, is known in pixels and millimetres, and so is the eye's place: its position at every sample, or a typed viewing distance with the eye taken to sit before the centre. Angles can be measured. | Type the screen's size and the viewing distance in Prepare, Stimuli, or say them with a screen operation. Or import the recordings again from a Tobii Pro Lab project, or Tobii Pro Lab exports with each eye's position and gaze point in millimetres, and the recording resolution. |

The table is the format registry's, the same words the app, `help capabilities` and `inspect` give; a test keeps them equal. [Tobii Pro Lab](/docs/upload-data/tobii-pro-lab#gaze-samples) names the export columns. SMI BeGaze, Pupil Cloud, Varjo, Gazepoint, OGAMA and custom CSV bring no samples: their files' eye movements are used.

## I-VT

GazePlotter's implementation of the Tobii I-VT filter (Olsen, 2012, *The Tobii I-VT Fixation Filter*).

Two presets carry Tobii Pro Lab's built-in I-VT filters:

- *Fixation*: Pro Lab's default. Average eye, no gap fill-in, moving median of 3 samples, 20 ms velocity window, threshold 30 degrees per second, merge within 75 ms and 0.5 degrees, discard fixations under 60 ms.
- *Attention*: the same with a threshold of 100 degrees per second.

Each value can be changed on its own; the choice is then *custom values*. An optional stage is ticked on by its name; unticked, it keeps its values for when it is ticked again. Stages in the order they run:

- **Gap fill-in**: *Off* (the presets), or *On*: invalid samples between two valid ones are filled in on a straight line, for each eye separately. Runs at the start or end of a recording stay invalid.
  - **Max gap length** (ms): a gap is filled when the valid samples on either side are less than this apart. Olsen suggests 75 ms.
- **Eye**: which eyes give the gaze.
  - *Average* (the presets): the mean of both eyes, or the one valid eye. When one eye is lost, the angles of the other are corrected by the offset between the eyes in the last sample with both, so a switch between two eyes and one is not read as a saccade.
  - *Strict average*: the mean of both eyes; a sample with one valid eye is invalid.
  - *Left*, *Right*: that eye only.
- **Noise reduction**: *Off*, *Moving median* (the presets) or *Moving mean*, applied to the gaze point and to the gaze direction. The window shrinks near a gap or an invalid sample, so the samples next to it keep their values.
  - **Window** (samples): odd, 3 or more.
- **Velocity window** (ms): the angle between the gaze directions of the first and last sample of a window centred on each sample, divided by the time between them. The window holds the length times the tracker's nominal rate, rounded down, plus one sample: 7 samples for 20 ms at 300 Hz. A window under 3 samples is refused, naming the rate (*60 Hz is too slow for a 20 ms velocity window: it holds 2 samples, I-VT needs 3.*), and the page offers the shortest window that holds 3 (*Use a 34 ms window* at 60 Hz), named in the methods text beside Pro Lab's 20 ms. Near a gap a sample takes the velocity of the nearest full window; a run of valid samples shorter than the window has no velocity.
- **Threshold** (degrees per second): below it a sample is a fixation, at or above it a saccade.
- **Merge adjacent fixations**: *Off*, or *On* (the presets): two neighbouring fixations become one when both limits hold. The merged fixation spans everything between them.
  - **Max time between** (ms): the second starts less than this after the first ends.
  - **Max angle** (degrees): their mean gaze directions are at most this far apart.
- **Discard short fixations**: *Off*, or *On* (the presets): a shorter fixation becomes Unclassified.
  - **Minimum duration** (ms).

Fixed rules, not parameters:

- Samples more than 75 ms apart split the recording: no window spans the gap, and the time between is EyesNotFound. Pro Lab uses the same 75 ms.
- Every sample is one of four eye-movement types, named as Pro Lab exports them: *Fixation*, *Saccade*, *Unclassified* (valid gaze without a velocity, or a discarded fixation) and *EyesNotFound*. They are added to the [Eye-movement Type Library](/docs/workspace/eye-movement-type-library/) when missing.
- An interval starts and ends halfway between two samples, to the whole microsecond, rounded down; at the start or end of the recording, or beside a gap, half a nominal sample interval out.
- A fixation's position is the mean of the gaze points of its valid samples after eye selection and noise reduction, in screen pixels, samples between merged parts included.
- I-VT runs over the whole recording, so velocities stay continuous across a stimulus change. A fixation that spans a stimulus change is cut there, each part keeping the fixation's position.

### Following Pro Lab

Olsen's text leaves some steps open or describes them differently from what Pro Lab does. GazePlotter follows Pro Lab where the two differ, each choice checked against Pro Lab's own output (see [Agreement figures](#agreement-figures)):

- Velocities and merge angles are angles between gaze directions, each running from the eye to its gaze point on the screen, rather than between two gaze points seen from one eye position. The paper's angle reads about 1 % higher.
- Samples near a gap take the nearest full window's velocity; the paper gives them none.
- Merging tests each pair of fixations as the classifier found them, not the growing merged fixation.
- Noise reduction applies to the gaze point too, so fixation positions are noise-reduced. Without it, positions differ from Pro Lab's by up to 89 px.

## I2MC

GazePlotter's implementation of I2MC (Hessels et al., 2017), after the authors' reference implementation I2MC_Python 2.2.8 (J. van Leeuwen and D. C. Niehorster). The reference is under the MIT licence, and its README and the MATLAB original's put most parts of the algorithm under Creative Commons Attribution 4.0; GazePlotter credits the authors and both implementations here and in the methods text.

Stages in the paper's order:

- **Gap interpolation**: runs of lost samples up to 100 ms, with 2 valid samples at each end, filled by Steffen interpolation for each eye and their average, where the gaze moved by at most 0.2 times the square root of 2 display widths across the gap. Unticking it turns it off.
- **Window** (ms): two-means clustering in moving windows of 200 ms; the window says how many samples it holds at each rate in the study.
- **Step** (ms): the window moves 20 ms at a time; 0 moves it sample by sample.
- **Down-sampling**: the clustering is repeated at the rate divided by each factor (2, 5 and 10), each factor a divisor of the rate.
- **Low-pass filter**: an order 8 Chebyshev type I filter before each down-sampling, as in the reference. Unticking it turns it off.
- **Cutoff**: a sample is a fixation candidate below the mean clustering weight plus 2 standard deviations.
- **Fixation edges**: a fixation's start and end move inward past samples more than 3 median absolute deviations from its median, as in the reference. Unticking it turns it off.
- **Merge adjacent fixations**: less than 40 ms and 0.7 degrees apart. The paper's values are taken; the reference's own default merges within 30 px.
- **Discard short fixations**: under 40 ms.

Both eyes are clustered apart and their weights averaged; a one-eye recording uses its eye. Distances are measured in millimetres on the display and angles from each fixation's median eye position: the one the tracker recorded, or, without recorded eye positions, the eye at the typed viewing distance before the screen's centre. The methods paragraph says which, with the screen's size and where it came from, and for recorded eyes their median distance from the screen. A fixation's position is the median of its measured samples' gaze points, averaged over both eyes, or of the one eye measured.

The clustering weight is what I2MC cuts: on the Classification page the trace of a recording draws it, with the cutoff line, where I-VT draws the velocity and its threshold.

### The authors' values, by rate

The authors suggest values by sampling rate (README of the MATLAB original, github.com/royhessels/I2MC). GazePlotter's *authors' values* follow them per recording:

| Rate | Values | The README |
| --- | --- | --- |
| Above 120 Hz | the defaults above | "For data with sampling frequencies > 120Hz, the defaults should be a good starting point." |
| 120 Hz | down-sampling by 2, 3 and 5, order 7 filter | "For 120Hz data, we suggest to start with opt.downsamples set to [2 3 5], and opt.chebyOrder to 7." |
| Below 120 Hz | down-sampling by 2 and 3, no filter, the window moved sample by sample | "For data with lower frequencies, we suggest to start with opt.downsampFilter set to 0, opt.downsamples to [2 3], and opt.steptime to 0." |

There is no rate floor. A recording is refused only where the reference would stop with the values in use:

- the low-pass filter needs more samples than the window holds (an order 8 filter needs 25, a 200 ms window at 60 Hz holds 12), or the window holds fewer than two samples at the largest down-sampling factor;
- a down-sampling factor does not divide the rate (the authors: "integer divisions of the original sampling frequency"), such as 3 at 100 Hz.

With the authors' values this refuses nothing at 30, 60, 120, 150, 300 Hz or above. Custom values are applied as they are at every rate; where they fail, the page says what fails and offers *Use the authors' values for 60 Hz*. In **I2MC values**, **Start from** offers the authors' values and, for each rate of the study at or below 120 Hz, the authors' values for that rate to change from.

How I2MC at slower rates compares with itself at 300 Hz was measured on the demo project: see [Agreement figures](#agreement-figures). Rates below 60 Hz, such as a webcam's, were not tested.

## Comparing classifications

**Compare with**, at the top of the table beside the Classification page, puts another choice beside the one the plots use, recording by recording, without changing the plots. The compared side is classified in the background; picking it afterwards switches at once, since its eye movements are kept. Three measures, each per recording, as their median, and over all recordings:

- **Fixations**: how many, in the stimulus's sections.
- **Mean duration**: of those fixations, in ms.
- **Time in fixations**: the share of recorded time in the stimulus's sections that is fixation.

Each side counts only the eye movements its own choice made: a recording that keeps its file's fixations under I-VT reads why in the I-VT column (*Too slow at 60 Hz*, *No gaze samples*), so a column never mixes sources. The median and the *All classified by both* row take the recordings both sides classified; that row pools them (fixations summed, mean duration over all their fixations, time over all their recorded time). The study's own side follows a pick or an undo at once; only the compared side is classified in the background. The difference is the compared side minus the current one; neither is right by definition. A difference far from the others (outside Tukey's fences over the recordings) is bold. Comparing methods by such behaviour measures follows Komogortsev et al. (2010). Clicking a participant draws its trace with both sides' fixations in two lanes.

### Kappa, in inspect

[`inspect --classification`](/docs/advanced/headless#classification) gives the same three measures and, where both sides lie on the samples' clock, Cohen's kappa (Cohen, 1960) of fixation or not over every recorded sample, per recording and pooled from the summed tables, with each side's share of lost samples it calls fixation. Algorithms disagree on samples more than their summaries suggest (Andersson et al., 2017), and kappa states that. Read it beside the counts: when most samples are fixation on both sides, kappa swings with small changes (Feinstein and Cicchetti, 1990), which is why the page shows the measures and not kappa.

## Agreement figures

Each holds for the version, the values and the data named with it. [Validation against vendor software](/docs/advanced/validation/) gives the procedures, the data and the scripts that repeat the checks on your own data.

**I-VT against Tobii Pro Lab**, on the 13 recordings (300 Hz, both eyes, 1,077,899 samples) of the Pro Lab 26.18 project the [demo study](/docs/upload-data/) comes from, with the *Fixation* preset, against the I-VT results Pro Lab keeps in the project:

- **Fixations**: 9,488 in Pro Lab, 9,488 in GazePlotter, all 9,488 with the same start and end to the microsecond. Positions differ by 0.00002 px (median), 0.00029 px at most.
- **Intervals** of every type: 27,143 of 27,143 the same, in both directions.
- **Samples**: all 1,077,572 samples from the start of the recordings have the same type.

**I2MC against the authors' I2MC_Python 2.2.8**, on the same 13 recordings, with the authors' values on both sides:

- **Samples**: 1,071,861 of 1,077,899 given the same class (99.44 %); sample kappa median 0.981 over recordings, 0.978 pooled.
- **Fixations**: 8,912 of the reference's 9,400 found with first and last sample within one sample (94.8 %).
- The reference differs from itself: run twice, it gives 99.87 % of samples the same class, since its clustering starts from random points. GazePlotter's starts from fixed points and gives the same fixations every run.

**I2MC at slower rates**, the same recordings down-sampled, the authors' values for each rate, against GazePlotter's I2MC at 300 Hz:

| Rate | Sample kappa | Fixations | Mean duration |
| --- | --- | --- | --- |
| 150 Hz | 0.90 | -2.3 % | +0.4 % |
| 120 Hz | 0.86 | -1.2 % | -0.8 % |
| 60 Hz | 0.81 | -2.9 % | +0.8 % |

This is evidence, not a gate: fixation counts and durations stay within 3 %. A criterion set before the first run (kappa no lower than I-VT's at the same rate) was dropped, since it failed even the authors' own values at 150 Hz: it measured I-VT's stability under down-sampling, not I2MC's validity.

## Methods text

The Classification page, `inspect` and the metric export's codebook carry one paragraph for a Methods section, built from the stored values, the trackers' rates and the release that classified the recordings; **Copy** copies it. For the *Fixation* preset at 300 Hz:

> Eye movements were classified with GazePlotter 2.0.0's implementation of the Tobii I-VT filter (Olsen, 2012) with the values of Tobii Pro Lab's I-VT Fixation filter, from the raw gaze samples (300 Hz): gaze averaged over both eyes, or the one valid eye; no gap fill-in; moving median over 3 samples; velocity over 20 ms windows (7 samples), with recordings split at gaps over 75 ms; threshold 30 degrees per second; adjacent fixations merged when less than 75 ms and at most 0.5 degrees apart; fixations shorter than 60 ms left unclassified. Fixation positions are the mean of their samples' gaze points after eye selection and noise reduction.

It does not call the filter Pro Lab's: the agreement above is what can be cited for that. It also says:

- with custom values, each value other than the nearest Pro Lab filter's, beside it: *Deviating from Tobii Pro Lab's I-VT Fixation filter: velocity window of 34 ms (Tobii Pro Lab: 20 ms).*;
- for I2MC with the authors' values, which of their suggestions each rate used: *with the authors' suggested values for 120 Hz data (Hessels et al., 2017, I2MC README)*; with custom values, each value other than the authors' for the rate, beside theirs;
- with the files: *Eye movements are those classified by Tobii Pro Lab, as exported.*;
- recordings the method did not classify: *2 recordings had no gaze samples with visual angle; their eye movements are those classified by SMI BeGaze, as exported.*;
- recordings left out: *1 recording had no fixations and was left out.*

Report the share of samples in which each eye was found alongside it; the table on the Classification page and `inspect` give it for each recording.

Exported figures carry no line about the classification; the methods text is the record. The [metric](/docs/export/metric-data/) and [segment](/docs/export/segmented-data/) exports name per recording who classified its eye movements, in a *Classified_By* (metrics) or *classifiedby* (segments) column: *Tobii Pro Lab*, *GazePlotter I-VT*, *GazePlotter I2MC*.

## Several sources in one study

When some recordings have what the method needs and others do not, such as a Pro Lab project combined with a BeGaze study, the others keep their files' eye movements. This is never silent:

- the Classification page says *Eye movements come from 2 sources, so participants across them do not compare.* with a table of sources;
- the dock row and the plots' **Classified by** read *2 sources*;
- the methods paragraph adds a sentence per other source;
- the export column names each recording's source;
- [`inspect`](/docs/advanced/headless#classification) lists each recording's source and why the method left it.

## Changing the setting

In the app, open **Prepare**, **Eye movements**, and the **Classification** row. **Eye movements come from** lists the files, each preset of I-VT and I2MC and their custom values; a choice applies at once, one Undo step, and a row that would classify fewer than all recordings says how many (*21 of 24*). A method no recording can use is one disabled row with the reason (*Needs gaze samples.*, *Needs visual angle.*), and **What GazePlotter can do** says which exports bring them. **Change values…** opens every value of the method in use (**I-VT values**, **I2MC values**), run with **Run I-VT** or **Run I2MC**. The plots that read eye movements show **Classified by** in their pane.

- New values classify every recording again, one at a time, in the background, with a progress ring. Undo puts the previous values back, and their eye movements with them.
- The eye movements are saved in the [workspace file](/docs/export/workspace/), so opening a study does not classify again.
- A study classified by another GazePlotter version keeps its eye movements and says *Made by an earlier GazePlotter. Run again to classify with this one.* Numbers never change without you asking.
- [Combining workspaces](/docs/export/workspace#combining-workspaces): the setting of the earliest workspace that holds gaze samples applies to all of them. When that setting is the files and another workspace has samples but no fixations, the earliest method setting applies instead, so no recording is left out silently. Recordings classified with other values are classified again, and a note says so.

In the command line, set it with the [`classification` operation](/docs/advanced/headless#classification).

## References

Andersson, R., Larsson, L., Holmqvist, K., Stridh, M., and Nyström, M. (2017). One algorithm to rule them all? An evaluation and discussion of ten eye movement event-detection algorithms. *Behavior Research Methods*, 49(2), 616-637.

Cohen, J. (1960). A coefficient of agreement for nominal scales. *Educational and Psychological Measurement*, 20(1), 37-46.

Feinstein, A. R., and Cicchetti, D. V. (1990). High agreement but low kappa: I. The problems of two paradoxes. *Journal of Clinical Epidemiology*, 43(6), 543-549.

Hessels, R. S., Niehorster, D. C., Kemner, C., and Hooge, I. T. C. (2017). Noise-robust fixation detection in eye movement data: Identification by two-means clustering (I2MC). *Behavior Research Methods*, 49(5), 1802-1823.

Komogortsev, O. V., Gobert, D. V., Jayarathna, S., Koh, D. H., and Gowda, S. M. (2010). Standardization of automated analyses of oculomotor fixation and saccadic behaviors. *IEEE Transactions on Biomedical Engineering*, 57(11), 2635-2645.

Olsen, A. (2012). *The Tobii I-VT Fixation Filter: Algorithm description*. Tobii Technology.
