# Validation: GazePlotter against Tobii Pro Lab, SMI BeGaze and I2MC

GazePlotter's eye movements, imports and Area of Interest (AOI) hits were compared with the output of Tobii Pro Lab and SMI BeGaze. Its I2MC was compared with the program of the method's authors.

| Check | Data | Result |
| --- | --- | --- |
| [I-VT against Tobii Pro Lab](#i-vt-against-tobii-pro-lab) | 13 recordings at 300 Hz, Pro Lab 26.18, *Fixation* filter | 9488 of 9488 fixations with the same start and end, to the microsecond |
| [Pro Lab project folder against Pro Lab's TSV export](#pro-lab-project-folder-against-its-tsv-export) | the same project; 4 stimuli, 13 participants | 2106 of 2146 fixations within 1 ms; the other 40 are the first or last of a stimulus |
| [BeGaze experiment folder against BeGaze's export](#begaze-experiment-folder-against-begazes-export) | 25 participants, 550 trials, BeGaze settings of version 5 | all 139896 fixations within 0.05 ms and 0.05 px |
| [AOIs in that folder](#aois-in-the-begaze-folder) | 20 stimuli with moving AOIs | the same AOI for 48926 of 49159 fixations on the stimulus (99.5%); off the stimulus, no AOI for 5297 of 5929 (89.3%) |
| [I2MC against the authors' I2MC_Python 2.2.8](#i2mc-against-the-authors-reference-implementation) | the 13 recordings at 300 Hz | the same class for 99.44% of gaze samples; 94.8% of fixations within one sample |
| [I2MC at 150, 120 and 60 Hz](#i2mc-at-slower-rates) | the 13 recordings, made slower | fixation count and mean duration within 3% of those at 300 Hz |

Each result holds for the version, the filter setting and the data named with it, not for the vendor's software in general. No metric value, such as dwell time, was compared with other software: see [Not checked](#not-checked).

The checks ran on the code of GazePlotter 2.0.0 before its release: those against Pro Lab and BeGaze on 2026-12-09, those of I2MC on 2026-12-10. You can [run them on your own data](#run-the-checks-on-your-data).

A gaze sample is one measured gaze position. A fixation or other eye movement is a run of samples.

## I-VT against Tobii Pro Lab

Compared: the eye movements that GazePlotter's [I-VT](/docs/workspace/classification/) makes from the raw gaze samples of a Pro Lab project, against those Pro Lab made itself with the same gaze filter. Pro Lab stores its results in the project folder, in `Data/TransformCache`, one file per recording and gaze filter. The check reads them; GazePlotter's import never does.

Data: a project of Pro Lab 26.18 (database version 6) with 13 screen-based recordings at 300 Hz, both eyes, 1077899 gaze samples. The gaze filter is Pro Lab's *Fixation* filter:

- average of both eyes, no gap fill-in, moving median of 3 samples
- 20 ms velocity window, threshold 30 degrees per second
- merge within 75 ms and 0.5 degrees, discard under 60 ms

Procedure: for each recording, GazePlotter's I-VT ran on the raw samples with that filter. Compared were:

- fixations: whether each of Pro Lab's is among GazePlotter's with start and end within one sample, how many agree to the microsecond, and how far the positions are apart
- intervals of every type (Fixation, Saccade, Unclassified, EyesNotFound): whether start, end and type are identical, in both directions
- samples: whether each has the same type, from the start of the recording

Result:

| Figure | Value |
| --- | --- |
| Fixations in Pro Lab and in GazePlotter | 9488 and 9488 |
| Pro Lab's fixations found, start and end to the microsecond | 9488 of 9488 |
| Position difference | median 0.00002 px, at most 0.0003 px |
| Pro Lab's intervals that are in GazePlotter's | 27143 of 27143 |
| GazePlotter's intervals that are in Pro Lab's | 27143 of 27143 |
| Samples given the same type | 1077572 of 1077572 |

Known differences: none in the compared time. The 327 samples before Pro Lab's recording start are not compared, because Pro Lab's results begin at that start. GazePlotter's intervals before it are left out, and the one across it is cut there. Both programs still use these samples to classify.

Where Pro Lab's output differs from Olsen's (2012) description of the I-VT filter, GazePlotter follows Pro Lab. Each such case is listed under [Following Pro Lab](/docs/workspace/classification/#following-pro-lab).

## Pro Lab project folder against its TSV export

Compared: the study GazePlotter makes from a Pro Lab project folder, against the TSV export of the same project, both loaded through GazePlotter's import. The fixations of the folder come from GazePlotter's I-VT, those of the export from Pro Lab.

Data: the project of the I-VT check. No unchanged TSV export of it was available. The check used GazePlotter's [demo study](/docs/upload-data/) instead, which an earlier GazePlotter version made from that export. The demo study is cut to 4 stimuli (3 pictures and 1 video) and 13 participants, and its stimuli, participants and AOIs are renamed.

Procedure: stimuli and participants are paired by name. Where the export renamed them, they are paired by the fixation times they share. Compared per stimulus and participant were:

- the stimulus interval: its length, and the time shift that brings the fixations of both sides together. The shift shows where each side puts the stimulus start.
- every exported fixation: whether the import has it, with start and end within 1 ms after that shift, and at the same position when rounded to the whole pixels of the export
- AOIs with the same name on the same stimulus: whether a fixation is on the same ones

Result:

| Figure | Value |
| --- | --- |
| Stimuli and participants paired | 4 of 4 and 13 of 13, all by fixation times |
| Difference in stimulus start | median 0.83 ms, at most 1.62 ms |
| Stimulus intervals with the same length within 1 ms | 49 of 52 (at most 3.19 ms apart) |
| Exported fixations found within 1 ms | 2106 of 2146 |
| Of these, at the export's whole pixel | 2106 of 2106 (at most 0.70 px apart) |
| Fixations not found | 40, each the first or last of a stimulus |
| AOI names on both sides | 4 of the export's 30 AOIs |
| Fixations on those 4 AOIs, on the same AOI in both | 66 of 67 |

Known differences:

- The stimulus start differs by at most 1.62 ms. The import that made the demo study put a change of stimulus halfway between two gaze samples. The project reader puts it where Pro Lab recorded the stimulus's first frame reaching the screen. For the same reason, the interval lengths differ by up to one sample (3.3 ms at 300 Hz).
- 40 fixations at stimulus edges differ. The export cuts a fixation that runs across a stimulus start or end. The cut end then moves with that stimulus start or end, by the difference above. In all 40, the other end agrees within 1 ms.
- Few AOIs could be compared. The demo study kept 30 of the project's 114 AOIs and renamed them, which left 4 names on both sides. One fixation on the video is on an AOI in the export and on none in GazePlotter. This is not yet traced.

An unchanged TSV export is needed to compare all AOI names and hits, and the stimulus start against Pro Lab's own times.

## BeGaze experiment folder against BeGaze's export

Compared: the study GazePlotter makes from a BeGaze experiment folder, against BeGaze's own Metrics Export of the same experiment (Event Statistics, one row per event), per participant and trial. A trial is one showing of a stimulus to one participant.

Data: an experiment of 25 participants recorded with SMI Experiment Center, right eye. It has 550 trials: 275 on screen recordings (11 for each participant) and 275 custom trials cut from them in BeGaze. The folder holds 1199 moving AOIs. BeGaze does not write its program version into the folder; the settings in the folder are those of version 5. A pseudonymized copy was used, and files that still held names were left unopened.

Procedure: trials are paired with GazePlotter's stimuli by name, or else by their fixation times. Compared per trial were:

- the number of fixations, saccades and blinks of the eye, and of left and right clicks
- every exported fixation: start and end within 0.1 ms, position within 0.1 px

Result:

| Events | In the export | In the import | Trials with the same count |
| --- | --- | --- | --- |
| Fixations | 139896 | 139896 | 550 of 550 |
| Saccades | 144499 | 144499 | 550 of 550 |
| Blinks | 3715 | 3715 | 550 of 550 |
| Left clicks | 7542 | 7542 | 550 of 550 |
| Right clicks | 4 | 4 | 550 of 550 |

All 139896 exported fixations are in the import, with start and end within 0.05 ms and position within 0.05 px, which is the rounding of the export.

When the folder reader was written, all 288110 exported fixations, saccades and blinks were also compared one by one. Start, end and fixation position were equal for every one. The script compares fixations one by one, and only counts the other events.

### AOIs in the BeGaze folder

Compared: on the 20 stimuli with AOIs, whether GazePlotter finds each fixation on the AOI that BeGaze names for it. Where BeGaze names no AOI, GazePlotter must find none either.

| Figure | Value |
| --- | --- |
| Fixations BeGaze puts on the stimulus, same AOI in GazePlotter | 48926 of 49159 (99.5%) |
| Fixations BeGaze puts off the stimulus, no AOI in GazePlotter | 5297 of 5929 (89.3%) |
| Fixations not compared, in trials where the export names no AOI | 63632 |

Known differences:

- BeGaze has another rule for moving AOIs: it tests one moment of each fixation. GazePlotter counts a fixation on an AOI if its position is inside the outline in any video frame during the fixation, at the video's own frame times. This does not depend on one chosen moment, so [GazePlotter keeps its rule](/docs/methods/counting/#which-aoi-a-fixation-counts-on).
- On the stimulus, 233 fixations differ: 227 are on no AOI in GazePlotter, and 6 on another AOI. They are not yet traced one by one.
- Off the stimulus, 632 fixations differ: BeGaze puts them off the stimulus, GazePlotter on an AOI. This is not yet traced. An AOI drawn past the edge of the video would give this.
- Custom trials are not compared. BeGaze's export names no AOI for any of their fixations, while GazePlotter uses the AOIs of the recording, shifted by the cut. Recorded trials where the export names no AOI at all are not compared either.

To see whether BeGaze's rule explains the differences, an earlier analysis of the same experiment rebuilt that rule. It is not among the scripts.

- It takes the AOI at about 60 ms after the start of the fixation, and the first AOI in the order of the list.
- A fixation is off the stimulus if its position, cut to whole pixels, is outside.
- The rebuilt rule gives BeGaze's label for 72215 of 72423 fixations (99.7%). Most of the rest are within one video frame of a keyframe or 2 px of an edge. A keyframe is a moment for which the place of a moving AOI is stored.

The 99.7% is the agreement of the rebuilt rule. GazePlotter's own rule agrees for 99.5%.

### BeGaze AOI files

For AOI files saved from BeGaze's AOI Editor (`.xml`), one comparison was made without a script. On a BeGaze sample study with moving AOIs, the time each AOI is shown equals BeGaze's own *Visible Time* to 0.15 ms, in all 120 values compared.

## I2MC against the authors' reference implementation

Compared: the fixations GazePlotter's I2MC makes from raw gaze samples, against those of I2MC_Python 2.2.8. The program is by J. van Leeuwen and D. C. Niehorster, after the method of Hessels, Niehorster, Kemner and Hooge (2017). It ran unchanged with the same values and is called the reference below.

Data: the 13 recordings of the I-VT check (300 Hz, both eyes, 1077899 gaze samples), read through GazePlotter's import.

Procedure: both programs ran on each recording with the authors' values (Hessels et al. 2017, Table 1), including the reference's low-pass filter and edge steps. The reference got the gaze points of each eye in px. It measures its merge distance in px, at one viewing distance, so it got GazePlotter's 0.7 degrees converted to px at the mean eye distance of the recording. Compared were:

- fixations: whether each of the reference's is among GazePlotter's with first and last sample within one sample, how many have the same first and last sample, and how far the positions are apart
- samples: fixation or not, for every gaze sample, with Cohen's kappa, which is agreement beyond chance (1 is full agreement)
- the reference against itself, run twice on each recording

Result:

| Figure | Value |
| --- | --- |
| Fixations in the reference and in GazePlotter | 9400 and 9350 |
| Reference's fixations found, first and last sample within one sample | 8912 of 9400 (94.8%) |
| Of these, the same first and last sample | 8163 of 8912 (91.6%) |
| GazePlotter's first sample one later, one earlier | 85 and 87 |
| GazePlotter's last sample one later, one earlier | 340 and 281 |
| Position difference | median 0.00002 px, 95th percentile 0.04 px, at most 267 px |
| Positions more than 1 px apart | 50 |
| Samples given the same class | 1071861 of 1077899 (99.44%) |
| Sample kappa | median over recordings 0.981, all samples together 0.978 |
| Reference against itself, samples given the same class | 1076523 of 1077899 (99.87%) |

Known differences:

- The reference differs from itself. Run twice on the same recording, it gives 1376 samples another class, because its clustering starts from random points and weights near the cutoff change from run to run. GazePlotter's clustering starts from fixed points and gives the same fixations every time. GazePlotter and the reference differ in 6038 samples, over four times as many.
- Some fixation edges are one sample apart. Of the fixations found, 7% end and 2% start one sample apart, about as often later as earlier, so there is no fixed offset. The likely cause is clustering weights near the cutoff. This is not traced further.
- The merge rule differs. The paper merges fixations less than 0.7 degrees and 40 ms apart. The reference compares pixels, and the time between the two facing samples. GazePlotter follows the paper. With merging off on both sides the agreement is the same (99.42% of samples), so the merge rule is not the cause.
- The low-pass filter is not the cause either. With the filter off on both sides, the agreement is the same (99.46% of samples).
- 50 positions are more than 1 px apart, up to 267 px. This is not yet traced. GazePlotter takes the median of the measured samples only, without the interpolated ones.

No difference was traced to a rule that the paper or the reference documents. GazePlotter's I2MC was therefore not changed.

The reference is under the MIT license. Its README and that of the MATLAB original put most parts of the algorithm under Creative Commons Attribution 4.0, which allows running and adapting it with credit. GazePlotter credits both.

## I2MC at slower rates

Question: the authors of I2MC suggest values for each sampling rate. On slower data with these values, how close does I2MC come to what it finds at 300 Hz? The figures describe I2MC at these rates. GazePlotter refuses no rate because of them.

Values: the suggestions are in the README of the MATLAB original (github.com/royhessels/I2MC). All other values are the authors' defaults. A step time of 0 moves the window by one sample.

| Rate | README | Used here for |
| --- | --- | --- |
| above 120 Hz | "For data with sampling frequencies > 120Hz, the defaults should be a good starting point." | 150 Hz |
| 120 Hz | "For 120Hz data, we suggest to start with opt.downsamples set to [2 3 5], and opt.chebyOrder to 7." | 120 Hz |
| lower | "For data with lower frequencies, we suggest to start with opt.downsampFilter set to 0, opt.downsamples to [2 3], and opt.steptime to 0." | 60 Hz |

Data: the 13 recordings of the I-VT check, made slower:

- 150 Hz is every 2nd sample, 60 Hz every 5th.
- 120 Hz is a linear interpolation onto a 120 Hz grid. A grid point is lost for an eye if either sample beside it is lost.

Procedure: each rate is compared with GazePlotter's I2MC at 300 Hz. The table gives medians over the recordings. Sample kappa is for fixation or not, on the 300 Hz samples. For comparison, the table also gives I-VT with the *Fixation* preset on the same slower data. At 60 Hz its velocity window is 34 ms, because 20 ms holds only 2 samples.

Result: at 300 Hz the median is 736 fixations, with a mean duration of 317.5 ms.

| Rate | Sample kappa, I2MC | Sample kappa, I-VT | Fixations, I2MC | Mean duration, I2MC |
| --- | --- | --- | --- | --- |
| 150 Hz | 0.901 | 0.906 | 719 (-2.3%) | 318.8 ms (+0.4%) |
| 120 Hz | 0.863 | 0.939 | 727 (-1.2%) | 315.0 ms (-0.8%) |
| 60 Hz | 0.811 | 0.862 | 715 (-2.9%) | 319.9 ms (+0.8%) |

- At every rate, the fixation count and the mean duration are within 3% of those at 300 Hz.
- Sample kappa is above 0.8 at every rate. I2MC's classes change more with the rate than I-VT's do on this data.

Before the first run, a criterion was set: I2MC's kappa should be no lower than I-VT's at the same rate. It failed even at 150 Hz, where the authors' own defaults apply. The criterion measured how stable I-VT is on slower data, not whether I2MC is valid, so it was dropped.

GazePlotter refuses a recording only where the reference would stop with the values in use: see [Rates that I2MC refuses](/docs/workspace/classification/#rates-that-i2mc-refuses).

I-VT has a limit at 60 Hz. By Olsen's window rule (length divided by the sample interval, plus one), a 20 ms window holds 2 samples at 60 Hz. Pro Lab's manual (1.162, B2.5) describes the velocity as the angle between a preceding and a subsequent sample, divided by the time between them, and names no minimum. GazePlotter refuses a window under 3 samples and offers the shortest one that holds 3, which is 34 ms at 60 Hz. The methods text names this as a deviation. Whether Pro Lab classifies 60 Hz data with a window of 2 samples is not known; the I-VT check on a 60 Hz project would show it.

## Not checked

The following was not compared with other software. If your result rests on one of them, compare a few values yourself.

Metrics and plots:

- Metric values: no dwell time, visit, time to first fixation or other metric was compared with a metric table of Pro Lab or BeGaze, and no transition, similarity or recurrence metric with another program. GazePlotter's automated tests compare metrics with small made-up examples worked out by hand.
- Plots: no heatmap or other plot was compared with the same plot of another program.

Eye movements:

- Other I-VT settings: only Pro Lab's *Fixation* filter was compared. The *Attention* filter, gap fill-in, one eye, moving mean and your own values were not.
- Other rates and eye trackers: I-VT was compared at 300 Hz only, in one project. I2MC was not tested below 60 Hz, for example on webcam data. The reference was not run at the slower rates.
- Eye movements classified with a typed screen size and viewing distance: in the checks, both come from the eye tracker.

Imports:

- Other versions: Pro Lab 26.18 and BeGaze settings of version 5 are the only ones checked. In the BeGaze check, only the right eye was compared.
- The Pro Lab TSV export as GazePlotter 2.0.0 reads it. Web pages and snapshots are in no check.
- The BeGaze text export as GazePlotter reads it.
- Gazepoint, Pupil Cloud, Varjo, OGAMA and CSV files. GazePlotter's automated tests cover their import. No check compares it with the software that made the files.
- BeGaze AOIs on still pictures, and ellipses and polygons: all AOIs in the check are rectangles on screen recordings.
- AOI files of Pro Lab (`.aois`, `.json`). That their times are recording time is an assumption.

## Run the checks on your data

The scripts are in [`scripts/validation`](https://github.com/misavojte/GazePlotter/tree/main/scripts/validation). They only read the data and write nothing beside it. They print counts and differences, never names or sample values, so you can share the output without sharing the data. The one exception: a refusal can name the file or folder you gave.

You need [Node.js](https://nodejs.org) in its current LTS version ([which versions work](/docs/advanced/app-dev-build/)) and a copy of the GazePlotter source:

```bash
git clone https://github.com/misavojte/GazePlotter.git
cd GazePlotter
npm install
```

Then, with the paths of your own data:

```bash
node scripts/validation/run.mjs ivt-prolab "path/to/Pro Lab project"
node scripts/validation/run.mjs prolab-import "path/to/Pro Lab project" "path/to/export.tsv"
node scripts/validation/run.mjs begaze-folder "path/to/BeGaze experiment folder" "path/to/Event Statistics.txt"
node scripts/validation/run.mjs i2mc-reference "path/to/study" --python i2mc-venv/bin/python
node scripts/validation/run.mjs i2mc-rates "path/to/study"
```

| Script | What it needs |
| --- | --- |
| `ivt-prolab` | The project folder, closed in Pro Lab. Pro Lab must have classified the recordings with the gaze filter selected in the project; opening them in Pro Lab once does this. The filter must average both eyes, fill no gaps, and use a moving median or no noise reduction. |
| `prolab-import` | The project folder, closed in Pro Lab, and its TSV data export with the eye-movement and AOI hit columns, or a GazePlotter study made from that export. |
| `begaze-folder` | The experiment folder and BeGaze's Event Statistics export of the same experiment, of one eye, with every column. |
| `i2mc-reference` | A study with gaze samples and a known screen size and eye distance: a Pro Lab project folder, a TSV export with gaze samples, or a GazePlotter study. Also a Python with the reference installed. |
| `i2mc-rates` | Such a study, with all recordings at one rate above 60 Hz. |

- To install the reference: `python3 -m venv i2mc-venv && i2mc-venv/bin/pip install I2MC==2.2.8`. The samples go to it through a pipe, and no file holds them.
- `begaze-folder` with `--leave-out list.txt` leaves the files named in the list unopened, one file name per line.
- `i2mc-reference` with `--values "merge=off"` changes values on both sides, to trace a difference to a step.
- `i2mc-rates` with `--python i2mc-venv/bin/python` also runs the reference at each slower rate.
- A Pro Lab version that GazePlotter does not know is refused with *this Pro Lab version is not known*. That is not a disagreement.

Exit code 0 means agreement, 1 differences, and 2 that the check could not be made; the printed sentence then says why. The exit code does not cover everything that is printed:

- `begaze-folder` gives 0 also when AOIs differ. Read its AOI lines.
- `prolab-import` gives 0 also when fixations cut at a stimulus start or end, the length of stimulus intervals or the names of AOIs differ.
- `i2mc-rates` judges nothing: 0 means that it ran.
- `i2mc-reference` gives 1 as soon as one sample differs. The reference itself varies from run to run, so expect 1.

The figures on this page are the output of these scripts on the data described, except where a comparison without a script is named. The [README](https://github.com/misavojte/GazePlotter/tree/main/scripts/validation/README.md) beside the scripts explains each printed line. Results on other data, versions or filters are welcome as an issue on [GitHub](https://github.com/misavojte/GazePlotter/issues).

## References

Hessels, R. S., Niehorster, D. C., Kemner, C., and Hooge, I. T. C. (2017). Noise-robust fixation detection in eye movement data: Identification by two-means clustering (I2MC). *Behavior Research Methods*, 49(5), 1802-1823.

Olsen, A. (2012). *The Tobii I-VT Fixation Filter: Algorithm description*. Tobii Technology.

## Trademarks

Tobii and Tobii Pro Lab are trademarks of Tobii AB. SMI and BeGaze are trademarks of their respective owners. GazePlotter is independent and not affiliated with, endorsed by or supported by them.
