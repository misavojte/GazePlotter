# Fixation classification with I-VT or I2MC

Fixation classification turns raw gaze samples into fixations, saccades and other eye movements. GazePlotter does it itself with I-VT (velocity-threshold identification; Olsen, 2012) or I2MC (identification by two-means clustering; Hessels et al., 2017), or uses the eye movements in your files.

A gaze sample is one gaze point as the eye tracker measured it. Both methods run in GazePlotter; you need no Python or MATLAB.

One choice holds for the whole study, so that its participants can be compared. To see or change it, open **Eye movements** in the panel and click **Classification** under the list.

On this page: [Who classifies](#who-classifies), [What a method needs](#what-a-method-needs), [Changing the setting](#changing-the-setting), [I-VT](#i-vt), [I2MC](#i2mc), [Compare two classifications](#compare-two-classifications), [Methods text](#methods-text), [What it cannot do](#what-it-cannot-do), [References](#references).

## Who classifies

| Choice | Use it when | Types it gives |
| --- | --- | --- |
| **From files** | The eye tracker's software has already classified the data and you report its method | Those in the files |
| **GazePlotter I-VT** | You have gaze samples and want a velocity threshold, as in Tobii Pro Lab. This is the usual choice for a screen-based eye tracker | *Fixation*, *Saccade*, *Unclassified*, *EyesNotFound* |
| **GazePlotter I2MC** | The data are noisy or have many lost samples, as with infants, and you need no saccades | *Fixation*, *Unclassified*, *EyesNotFound* |

*EyesNotFound* is time without gaze. *Unclassified* is gaze that is neither a fixation nor a saccade. With I2MC all gaze between fixations is *Unclassified*, never *Saccade*.

Methods give different numbers for the same data, and none is right by definition. Choose one before you look at your results, and [report it](#methods-text).

After an import, GazePlotter chooses:

- for files with fixations: **From files**;
- for a [Tobii Pro Lab project folder](/docs/upload-data/tobii-pro-lab/#fixations-in-a-project): I-VT with the gaze filter selected in the project;
- for other files with gaze samples and no fixations: I-VT with the *Fixation preset*. A note says so.

### When a recording cannot be classified

If the chosen method cannot classify a recording, the recording keeps the eye movements from its file. If its file has none, the recording is left out.

**Recordings**, on the Classification page, says how many recordings this concerns, why, and what would help. When the study then mixes two sources, the page says *Eye movements come from 2 sources, so participants across them do not compare.* To compare participants, keep to one source with a [selection of participants](/docs/workspace/participant-library/#participant-selections).

The source of each recording is shown here:

- the column **From** beside the Classification page;
- the column `Classified_By` of the [metric export](/docs/export/metric-data/#columns), and `classifiedby` of the [eye-movement export](/docs/export/segmented-data/);
- **Classification** in the settings of a plot, which names the source of the whole study or says *2 sources*.

## What a method needs

Both methods need gaze samples and visual angle. Visual angle is the angle between two gaze points as seen from the eye. It depends on the size of the screen and on where the eye was.

| Capability | Meaning | To get it |
| :--- | :--- | :--- |
| Eye movements | The recording has eye movements, from its files or classified in GazePlotter. | Classify eye movements on the Classification page. |
| Gaze samples | The recording has raw gaze samples. | Import the recordings again from a Tobii Pro Lab project, or Tobii Pro Lab exports with the gaze point of each eye. |
| Visual angle | The size of the screen, or of the real picture the gaze was mapped onto, is known in pixels and millimetres, and so is the eye's place: its position at every sample, or a typed viewing distance with the eye taken to sit before the centre. Angles can be measured. | Type the screen's size and the viewing distance in Prepare, Stimuli, or say them with a screen operation. Or import the recordings again from a Tobii Pro Lab project, or Tobii Pro Lab exports with each eye's position and gaze point in millimetres, and the recording resolution. |

Gaze samples come only from a Tobii Pro Lab project, or from a Pro Lab TSV export with [the columns of each eye](/docs/upload-data/tobii-pro-lab/#gaze-samples). SMI BeGaze, Pupil Cloud, Varjo, Gazepoint, OGAMA and custom CSV bring none, so their own eye movements are used.

Where the eye was:

- If the eye tracker recorded the position of the eyes, that position is used at every sample.
- If not, type the size of the screen and the viewing distance in the [stimuli library](/docs/workspace/stimuli-library/#screens-real-pictures-and-distance). The eye is then taken to be straight in front of the center of the screen for the whole recording. Head movement is not followed.
- If the gaze was mapped onto a real picture, type the picture's width and distance there.

If any stimulus of a recording lacks visual angle, the recording is not classified at all.

If the stimuli of one recording were on different screens, the recording is classified screen by screen. No fixation spans two screens.

## Changing the setting

1. Open **Eye movements** in the panel and click **Classification**.
2. Pick a row under **Eye movements come from**. It applies at once. If the method can classify only some recordings, the row says how many, such as *21 of 24*.
3. For other values, click **Change values…**, or pick the row with *custom values*. **Start from** fills in a preset. Change what you need, then click **Run I-VT** or **Run I2MC**. While you type, the table beside the values compares them with the current ones.

GazePlotter classifies the recordings one by one while you go on working. Undo brings back the previous choice and its eye movements.

Types that only the files had, such as *Blink*, stay in the list of eye movement types, but have no eye movements after GazePlotter classifies.

The study is classified again only when something changes:

- You pick another method or other values.
- You change a screen size or a distance so that angles change. Only the recordings concerned are classified again.
- You [combine workspaces](/docs/export/workspace/#combining-workspaces) that were classified with different values. The setting of the earliest workspace with gaze samples then applies to all.

The eye movements are saved in the workspace file, so opening it does not classify again. If another version of GazePlotter made them, they stay as they are, marked *Made by an earlier GazePlotter. Run again to classify with this one.* Click **Run again** if you want the new ones.

On the command line, use the [`classification` operation](/docs/advanced/headless/#classification).

## I-VT

I-VT calls a sample a fixation when the gaze moves more slowly than a threshold speed, in degrees per second, and a saccade when it moves as fast or faster. GazePlotter's version follows the filter of Tobii Pro Lab (Olsen, 2012).

Two presets have the values of the filters built into Pro Lab:

- *Fixation preset*: 30 degrees per second. Pro Lab's default for screen-based eye trackers, and the usual choice.
- *Attention preset*: 100 degrees per second, all else the same. Tobii made it for eye-tracking glasses, where the head and the objects move ([Pro Lab manual 1.162](https://s3.amazonaws.com/lynx.tobii/TobiiProLab_1_162_UserManual.pdf), pages 146 and 147).

### I-VT values

| Value | Fixation preset | What it does |
| --- | --- | --- |
| **Eye** | *Average* | Which eye gives the gaze. *Average*: the mean of both eyes, or the one valid eye. *Strict average*: the mean, and a sample with only one valid eye counts as lost. *Left* or *Right*: that eye only |
| **Gap fill-in** | off | Fills lost samples on a straight line, for each eye, when the valid samples on either side are less than this time apart. When you tick it, it starts at 75 ms, as Olsen suggests |
| **Noise reduction** | *Moving median*, 3 samples | Smooths the gaze point and the gaze direction with a *Moving median* or *Moving mean*. The number of samples is odd, 3 or more |
| **Velocity window** | 20 ms | The speed at a sample is the angle between the first and the last sample of this window, divided by the time between them |
| **Threshold** | 30 deg/s | Below it a sample is a fixation, at or above it a saccade |
| **Merge adjacent fixations** | within 75 ms and 0.5 deg | Two neighboring fixations become one if less than this time lies between them and they are at most this angle apart. The result spans everything between them |
| **Discard short fixations** | under 60 ms | A shorter fixation becomes *Unclassified* |

Values with a checkbox can be turned off. The steps run in this order: gap fill-in, eye, noise reduction, velocity, threshold, merging, discarding.

### Recordings too slow for the window

The velocity window must hold at least 3 samples, so the 20 ms window needs a sampling rate of 100 Hz or more. A window holds its length times the sampling rate, rounded down, plus one: 7 samples for 20 ms at 300 Hz.

| Sampling rate | Shortest window |
| --- | --- |
| 100 Hz | 20 ms |
| 60 Hz | 34 ms |
| 50 Hz | 40 ms |
| 30 Hz | 67 ms |

I-VT refuses a slower recording: *60 Hz is too slow for a 20 ms velocity window: it holds 2 samples, I-VT needs 3.* Click **Use a 34 ms window**, which fills in the shortest window that works, then click **Run I-VT**. The longer window then applies to every recording, and the methods text names it as a difference from Pro Lab.

I-VT also refuses a recording of one eye when **Eye** is *Strict average*, or the eye that was not recorded. Click **Use Average**, then **Run I-VT**.

The sampling rate of a Pro Lab project is the one its file states. For an export, GazePlotter takes the median time between samples and rounds the rate it gives to whole Hz.

### Fixed I-VT rules

- Samples more than 75 ms apart split the recording, and the time between them is *EyesNotFound*.
- When *Average* loses one eye, the angle of the other eye is corrected by the last offset between the two. A switch from two eyes to one is then not read as a saccade.
- Lost samples at the start or end of a recording are never filled in.
- The noise window gets shorter next to a gap.
- A stretch of valid samples shorter than the velocity window has no speed and is *Unclassified*.
- An eye movement begins and ends halfway between two samples, rounded down to a whole microsecond. At the start and end of the recording, and next to a gap of more than 75 ms, it reaches half a sample interval past the last sample.
- The position of a fixation is the mean of its valid samples after eye selection and noise reduction, in pixels of the screen. In a merged fixation, the samples between its parts count too.
- The whole recording is classified in one go. A fixation that runs across a change of stimulus is cut there, and each part keeps the position of the whole.

### Following Pro Lab

Olsen's text leaves some steps open, and describes others differently from what Pro Lab does. GazePlotter does what Pro Lab does.

- Angles lie between two gaze directions, each from where the eye was at that sample. Olsen measures them between two gaze points seen from one position of the eye, which reads about 1% higher.
- Next to a gap, a sample takes the speed of the nearest full velocity window. Olsen gives it no speed.
- Merging tests each pair of fixations as first found, not the growing merged fixation. Olsen does not say which.
- Noise reduction also applies to the gaze point, and so to the position of a fixation. Without this, positions differ from Pro Lab's by up to 89 px.

Pro Lab's manual says that samples next to a gap get no value from the moving median (page 144) and no speed (page 145). Pro Lab's output shows that they get both.

With the *Fixation preset*, GazePlotter gave the same fixations as Pro Lab 26.18 in one project of 13 recordings at 300 Hz: see [Validation](/docs/advanced/validation/). Other values, the *Attention preset*, other sampling rates and recordings of one eye were not compared with Pro Lab.

## I2MC

I2MC moves a window over the recording and splits the gaze points in it into two clusters. Where the gaze jumps from one cluster to the other, a sample gets a high weight. Stretches of low weight are fixations.

GazePlotter's version follows the authors' own program, I2MC_Python 2.2.8, by J. van Leeuwen and D. C. Niehorster. That program has the MIT license, and most parts of the algorithm are under Creative Commons Attribution 4.0.

The usual choice is *authors' values*. They depend on the sampling rate of each recording, as the authors [suggest](https://github.com/royhessels/I2MC):

| Sampling rate | Values |
| --- | --- |
| Above 120 Hz | Those in the table below |
| 120 Hz | Down-sampling by 2, 3 and 5, filter of order 7 |
| Below 120 Hz | Down-sampling by 2 and 3, no filter, step 0 |

### I2MC values

| Value | Above 120 Hz | What it does |
| --- | --- | --- |
| **Gap interpolation** | up to 100 ms, 2 samples at each end | Fills lost samples on a smooth curve (Steffen interpolation), for each eye and for their average, if the gaze moved by no more than 0.28 display widths (0.2 times the square root of 2) across the gap |
| **Window** | 200 ms | Length of the window that is split into two clusters |
| **Step** | 20 ms | How far the window moves each time. 0 moves it sample by sample |
| **Down-sampling** | 2, 5, 10 | Repeats the clustering with the rate divided by each number. Each must divide the rate without a remainder |
| **Low-pass filter** | order 8 | Smooths the data before each down-sampling (Chebyshev type I) |
| **Cutoff** | mean plus 2 SD | A sample can be a fixation if its weight is below this |
| **Fixation edges** | 3 MADs | Moves the start and end of a fixation inward, past samples farther than this from its median. MAD is the median absolute deviation |
| **Merge adjacent fixations** | within 40 ms and 0.7 deg | Two fixations become one if they are less than this time and less than this angle apart |
| **Discard short fixations** | under 40 ms | A shorter fixation becomes *Unclassified* |

Values with a checkbox can be turned off. **Start from** also offers the authors' values for each rate of 120 Hz or less in your study.

Once you change any value, your values apply at every sampling rate.

### Rates that I2MC refuses

The authors' values work at these rates:

- above 120 Hz: multiples of 10
- 120 Hz
- below 120 Hz: multiples of 6 from 24 Hz up, such as 30, 60 and 90 Hz

At other rates the page says, for example, *3 recordings at 100 Hz cannot be down-sampled by 3*.

- At 50 or 100 Hz, start from the authors' values for that rate and type 2 and 5 at **Down-sampling**. Report the change; the methods text names it.
- The filter needs enough samples in the window. A filter of order 8 needs 25, and a 200 ms window at 60 Hz holds 12. The page then offers **Use the authors' values for 60 Hz**. Click it, then **Run I2MC**.
- The window must also hold at least two samples at the largest down-sampling.

### Fixed I2MC rules

- The two eyes are clustered apart and their weights averaged. A recording of one eye uses that eye.
- Samples more than 75 ms apart split the recording, as in I-VT.
- Distances are measured in mm on the screen. The angle for merging is measured from the median position of the eye during the fixations.
- A fixation begins and ends on a measured sample. Interpolated samples alone are no fixation.
- A stretch shorter than the window gets no weight and is *Unclassified*.
- The position of a fixation is the median of its measured samples, averaged over both eyes.

### Differences from the authors' program

- The clustering starts from fixed points, so every run gives the same fixations. The authors' program starts from random points and varies slightly.
- Merging follows the paper: 0.7 degrees and 40 ms. The program's own default is 30 pixels and 30 ms.
- The time between two fixations runs from the end of one to the start of the next, as in the paper. The program takes the time between the two samples that face each other.
- A gap right after the first samples of a recording is filled, and its last sample is included.

With the authors' values, the two programs agreed closely in 13 recordings at 300 Hz. GazePlotter's I2MC at 60, 120 and 150 Hz was compared only with itself at 300 Hz. Rates below 60 Hz, such as a webcam's, were not tested. The figures are in [Validation](/docs/advanced/validation/).

## Compare two classifications

You can see what another method would change before you pick it. The plots stay as they are.

1. On the Classification page, pick the other method at **Compare with**, above the table.
2. Pick a **Measure**: **Fixations**, **Mean duration** or **Time in fixations**. The last is the share of recorded time.
3. Read the difference for each recording: the compared method minus the current one.

A difference is bold when it lies far from those of the other recordings (Tukey's fences). Far means more than 1.5 interquartile ranges below the first [quartile](/docs/guide/words/#quartile) or above the third. The interquartile range is the distance between the first and the third quartile. With fewer than four recordings, nothing is bold.

- A recording that a method could not classify shows the reason, such as *Too slow at 60 Hz*, and no number.
- **Median** and **All classified by both** use only the recordings that both methods could classify. **All classified by both** takes all their fixations together.
- **Compare with** offers the files and the presets, not custom values. Custom values are compared while you type them under **Change values…**.
- Click a recording to see its trace: for I-VT the speed and the threshold, for I2MC the weight and the cutoff, with the fixations of both methods below.

Without a comparison, the table lists for each recording its sampling rate, the share of samples in which each eye was found, and the number of fixations. Bold marks a value far from the others, or 0 fixations.

Comparing methods by such measures follows Komogortsev et al. (2010). Similar totals can hide disagreement on single samples (Andersson et al., 2017). For agreement sample by sample, run [`inspect --classification`](/docs/advanced/headless/#classification) on the command line. It gives Cohen's kappa (Cohen, 1960) and the share of lost samples that each method calls a fixation. When nearly all samples are fixations, kappa can be low although the methods agree (Feinstein and Cicchetti, 1990).

## Methods text

**Methods**, at the end of the Classification page, is a paragraph for your paper with every value that was used. Click **Copy**. The same text is in the [codebook](/docs/export/metric-data/#codebook) of the metric export and in `inspect`. For the *Fixation preset* at 300 Hz it begins:

> Eye movements were classified with GazePlotter 2.0.0's implementation of the Tobii I-VT filter (Olsen, 2012) with the values of Tobii Pro Lab's I-VT Fixation filter, from the raw gaze samples (300 Hz): gaze averaged over both eyes, or the one valid eye; no gap fill-in; moving median over 3 samples; velocity over 20 ms windows (7 samples), with recordings split at gaps over 75 ms; threshold 30 degrees per second; adjacent fixations merged when less than 75 ms and at most 0.5 degrees apart; fixations shorter than 60 ms left unclassified. Fixation positions are the mean of their samples' gaze points after eye selection and noise reduction.

Then come sentences on your data:

- the screen, its size and the viewing distance, and whether they were recorded or typed;
- each value that differs from the nearest Pro Lab filter or from the I2MC authors' values, such as *velocity window of 34 ms (Tobii Pro Lab: 20 ms)*;
- for I2MC with the authors' values, which of their suggestions each sampling rate used;
- recordings that kept the eye movements of their files, and recordings left out, with the number and the reason.

With **From files** it reads, for example, *Eye movements are those classified by Tobii Pro Lab, as exported.* GazePlotter does not know the settings of that software. Add them yourself.

Add two things that the text does not say:

- the share of samples in which each eye was found, from the columns **Left eye found** and **Right eye found**;
- for agreement with Pro Lab or with the authors' I2MC, the result in [Validation](/docs/advanced/validation/).

Exported figures do not say who classified the eye movements. What else to report: [what to write in a paper](/docs/guide/paper/#what-to-report).

## What it cannot do

- It cannot classify files that hold only fixations. Export the [gaze samples](/docs/upload-data/tobii-pro-lab/#gaze-samples) too; GazePlotter reads them from Tobii Pro Lab only.
- It finds no blinks and no smooth pursuit, the slow movement that follows a moving object. Gaze on a moving object can come out as a fixation or be split.
- It cannot use different methods or values for different participants by choice. One study has one setting.
- It cannot correct single fixations by hand.

## References

Andersson, R., Larsson, L., Holmqvist, K., Stridh, M., and Nyström, M. (2017). One algorithm to rule them all? An evaluation and discussion of ten eye movement event-detection algorithms. *Behavior Research Methods*, 49(2), 616-637.

Cohen, J. (1960). A coefficient of agreement for nominal scales. *Educational and Psychological Measurement*, 20(1), 37-46.

Feinstein, A. R., and Cicchetti, D. V. (1990). High agreement but low kappa: I. The problems of two paradoxes. *Journal of Clinical Epidemiology*, 43(6), 543-549.

Hessels, R. S., Niehorster, D. C., Kemner, C., and Hooge, I. T. C. (2017). Noise-robust fixation detection in eye movement data: Identification by two-means clustering (I2MC). *Behavior Research Methods*, 49(5), 1802-1823.

Komogortsev, O. V., Gobert, D. V., Jayarathna, S., Koh, D. H., and Gowda, S. M. (2010). Standardization of automated analyses of oculomotor fixation and saccadic behaviors. *IEEE Transactions on Biomedical Engineering*, 57(11), 2635-2645.

Olsen, A. (2012). *The Tobii I-VT Fixation Filter: Algorithm description*. Tobii Technology.
