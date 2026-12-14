# Validation against vendor software

GazePlotter reads Tobii Pro Lab projects and SMI BeGaze experiment folders directly, and classifies eye movements with its own I-VT and I2MC. This page lists every check of those results against the vendor software's own output, or against the method authors' own implementation: what was compared, on which data, how, and what came out. Each result holds for the vendor version, the filter setting and the dataset named with it, not for the vendor software in general.

Every check can be run again by anyone, on their own data, with the scripts in [`scripts/validation`](https://github.com/misavojte/GazePlotter/tree/main/scripts/validation). They print counts and differences only, never names, keys or sample values, so the output can be shared without sharing the data. See [Run the checks on your data](#run-the-checks-on-your-data).

Checks below: GazePlotter 2.0.0, 2026-12-09 (checks 1 to 3) and 2026-12-10 (checks 4 and 5).

## 1. I-VT against Tobii Pro Lab's I-VT

**Compared**: the eye-movement intervals GazePlotter's [I-VT](/docs/workspace/classification/) classifies from a Pro Lab project's raw gaze samples, against the intervals Pro Lab classified itself with the same gaze filter. Pro Lab keeps its own results in the project (`Data/TransformCache`, one file per recording and gaze filter, the filter's settings in the file's header); GazePlotter's import never reads them, the check does.

**Data**: a Pro Lab 26.18 project (database version 6) with 13 screen-based recordings at 300 Hz, both eyes, 1,077,899 gaze samples. Gaze filter: Pro Lab's *Fixation* filter (average eye, no gap fill-in, moving median of 3 samples, 20 ms velocity window, 30 degrees per second, merge within 75 ms and 0.5 degrees, discard under 60 ms).

**Procedure**: for each recording with a Pro Lab result made with the project's selected filter, run GazePlotter's I-VT on the raw samples with that filter and compare:

- fixations: each of Pro Lab's found among GazePlotter's with start and end within one sample gap, then how many to the microsecond, and the distance between positions;
- intervals of every type (Fixation, Saccade, Unclassified, EyesNotFound): start, end and type identical, in both directions;
- samples: the type each gives every gaze sample from the recording's start.

**Result**:

| Figure | Value |
| --- | --- |
| Fixations, Pro Lab and GazePlotter | 9,488 and 9,488 |
| Pro Lab's fixations found, start and end to the microsecond | 9,488 of 9,488 |
| Position difference | median 0.00002 px, max 0.0003 px |
| Intervals the same, Pro Lab's in GazePlotter's | 27,143 of 27,143 |
| Intervals the same, GazePlotter's in Pro Lab's | 27,143 of 27,143 |
| Samples given the same type | 1,077,572 of 1,077,572 |

**Known differences**: none in the compared span. The 327 samples recorded before Pro Lab's recording start are not compared: Pro Lab's results begin at the start, so GazePlotter's intervals before it are left out and the one across it is cut there. Those samples still take part in the classification, as in Pro Lab.

Where Olsen's description of the I-VT filter and Pro Lab's output differ, GazePlotter follows Pro Lab; each such choice is listed under [Following Pro Lab](/docs/workspace/classification/).

## 2. Pro Lab project import against Pro Lab's TSV export

**Compared**: the study GazePlotter makes from a Pro Lab project folder (stimulus intervals, fixations from GazePlotter's I-VT, AOIs) against the same project's TSV export from Pro Lab, each loaded through GazePlotter's own import.

**Data**: the project of check 1, and its TSV export as it survives in GazePlotter's [demo study](/docs/upload-data/): made from the export by an earlier GazePlotter version, trimmed to 4 stimuli (3 pictures and 1 video) and 13 participants, with stimuli, participants and AOIs renamed. No unchanged TSV export was available for this release.

**Procedure**: stimuli and participants are paired by name, and where the export renamed them, by the fixation times their cells share. Per stimulus and participant:

- the stimulus interval: the shift that aligns the two sides' fixations (where each places the stimulus start) and the interval's length;
- every exported fixation: found in the import with start and end within 1 ms after that shift, and at the whole pixel the export gives;
- AOIs with the same name on the same stimulus, and whether a fixation hits the same ones.

**Result**:

| Figure | Value |
| --- | --- |
| Stimuli and participants paired | 4 of 4, 13 of 13 (all by fixation times) |
| Stimulus start difference | median 0.83 ms, max 1.62 ms |
| Stimulus interval length within 1 ms | 49 of 52 (max difference 3.19 ms) |
| Exported fixations found within 1 ms | 2,106 of 2,146 |
| of these, at the export's whole pixel | 2,106 of 2,106 (difference at most 0.70 px) |
| Fixations not found | 40, all the first or last of a stimulus (see below) |
| AOI names on both sides | 4 of 30 exported AOIs |
| Fixations on those AOIs, same AOI hit | 66 of 67 |

**Known differences**:

- **Stimulus start, up to 1.7 ms**: the demo study's earlier importer put a stimulus change halfway between two samples; the project reader puts it where Pro Lab recorded the stimulus's first frame reaching the screen. The interval lengths differ by up to one sample (3.3 ms at 300 Hz) for the same reason.
- **40 fixations at stimulus edges**: the export cuts a fixation running across a stimulus start or end at the edge, so its start or end moves by the difference above. In all 40 the other end agrees within 1 ms.
- **AOIs**: the demo renamed its AOIs and kept 30 of the project's 114, so AOI hits could be compared for 4 AOIs only. One fixation on the video, on an AOI the export counts, is on no AOI in GazePlotter; not yet traced.

The gap: AOI names and hits, and the stimulus start against Pro Lab's own TSV timing, need an unchanged TSV export. Run the check with one (see below) to close it.

## 3. BeGaze experiment folder against BeGaze's event export

**Compared**: the study GazePlotter makes from a BeGaze experiment folder against BeGaze's own Metrics Export of the same experiment (Event Statistics, one row per event), per participant and trial.

**Data**: a BeGaze experiment of 25 participants recorded with SMI Experiment Center, right eye: 275 trials on per-participant screen recordings (11 each) and 275 custom trials cut from them in BeGaze, 550 trials in all; 1,199 moving AOIs. BeGaze does not write its program version into the folder; the folder's settings give version 5. A pseudonymized copy was used; files that still held names were left unopened.

**Procedure**: trials paired with GazePlotter's stimuli by name, else by their fixation times; then per trial:

- the number of fixations, saccades and blinks of the eye, and of left and right clicks;
- every exported fixation: start and end within 0.1 ms, position within 0.1 px;
- whether the AOI BeGaze names for a fixation is one GazePlotter finds it on.

**Result**:

| Figure | Export | Import | Trials with the same count |
| --- | --- | --- | --- |
| Fixations | 139,896 | 139,896 | 550 of 550 |
| Saccades | 144,499 | 144,499 | 550 of 550 |
| Blinks | 3,715 | 3,715 | 550 of 550 |
| Left clicks | 7,542 | 7,542 | 550 of 550 |
| Right clicks | 4 | 4 | 550 of 550 |

All 139,896 exported fixations are found in the import with start and end within 0.05 ms and position within 0.05 px (the export's rounding).

AOIs, on the 20 stimuli with AOIs:

| Figure | Value |
| --- | --- |
| Fixations BeGaze puts on the stimulus: its AOI is one GazePlotter finds | 48,926 of 49,159 (99.5 %) |
| Fixations BeGaze puts off the stimulus: GazePlotter finds no AOI | 5,297 of 5,929 (89.3 %) |
| Fixations in trials where the export names no AOI, not compared | 63,632 |

**Known differences**:

- **Moving AOIs are counted by a different rule.** BeGaze tests one moment of each fixation; GazePlotter counts a fixation on an AOI when its point is inside the outline in any frame the fixation lasts, on the video's own frame times. An earlier study of the same experiment rebuilt BeGaze's rule (the AOI at about 60 ms after the fixation's start, first AOI in list order, off the stimulus by whole-pixel truncation) and matched BeGaze's labels for 72,215 of 72,423 fixations (99.7 %), the rest within one video frame of a keyframe or 2 px of an edge. GazePlotter keeps its own rule, which does not depend on one sampled moment. Of the 233 fixations on the stimulus that differ, 227 are on no AOI in GazePlotter and 6 on another one; they are not yet traced one by one.
- **Off the stimulus**: 632 fixations BeGaze places off the stimulus fall inside an AOI for GazePlotter. Not yet traced; an AOI drawn past the edge of the video would give this.
- **Custom trials**: BeGaze's export names no AOI for any fixation of a custom trial, while GazePlotter applies the recording's AOIs, moved by the cut. These, and recorded trials where the export names no AOI at all, are not compared.

## 4. I2MC against the authors' reference implementation

**Compared**: the fixations GazePlotter's I2MC classifies from raw gaze samples, against those of I2MC_Python 2.2.8, the implementation by the method's authors (J. van Leeuwen and D. C. Niehorster, after Hessels, Niehorster, Kemner and Hooge, 2017), run as a black box with the same values. Its licence: the package is under the MIT licence; its README and the MATLAB original's put most parts of the algorithm under Creative Commons Attribution 4.0, which allows running and adapting it with credit. GazePlotter's I2MC credits both.

**Data**: the Pro Lab project of check 1: 13 recordings at 300 Hz, both eyes, 1,077,899 gaze samples, read through GazePlotter's import.

**Procedure**: for each recording, GazePlotter's I2MC with the authors' values (Hessels et al. 2017, Table 1, with the reference's low-pass filter and edge steps), and the reference with the same values, its gaze points piped to it per eye in px. The reference's merge distance is in px at one viewing distance; it was given GazePlotter's 0.7 degrees at the recording's mean eye distance. Compared:

- fixations: each of the reference's found among GazePlotter's with first and last sample within one sample, how many with the same first and last sample, and the distance between positions;
- samples: fixation or not, for every gaze sample, with Cohen's kappa;
- the reference against itself, run twice on each recording.

**Result**:

| Figure | Value |
| --- | --- |
| Fixations, reference and GazePlotter | 9,400 and 9,350 |
| Reference's fixations found, first and last sample within one sample | 8,912 of 9,400 (94.8 %) |
| of these, the same first and last sample | 8,163 of 8,912 (91.6 %) |
| GazePlotter's first sample one later or earlier | 85 and 87 |
| GazePlotter's last sample one later or earlier | 340 and 281 |
| Position difference | median 0.00002 px, 95th percentile 0.04 px, max 267 px; 50 more than 1 px apart |
| Samples given the same class | 1,071,861 of 1,077,899 (99.44 %) |
| Sample kappa | median over recordings 0.981, pooled 0.978 |
| The reference against itself, samples given the same class | 1,076,523 of 1,077,899 (99.87 %) |

**Known differences**:

- **The reference differs from itself.** Run twice on the same recording, it gives 1,376 samples another class: its two-means clustering starts from random points, so its weights near the cutoff vary from run to run. GazePlotter's clustering starts from fixed points and gives the same fixations every run. About a fifth of the samples that differ between GazePlotter and the reference differ this way.
- **Edges one sample apart, both ways.** Of the matched fixations, 7 % end and 2 % start one sample apart, as often later as earlier: no fixed offset. Not yet traced beyond this; the clustering weights near the cutoff are the likely place.
- **Merge rule.** The paper merges fixations less than 0.7 degrees and 40 ms apart; the reference compares pixels and the time between the two facing samples. GazePlotter follows the paper. With merging off on both sides the agreement is the same (99.42 % of samples), so the merge rule is not what differs.
- **Low-pass filter.** With the filter off on both sides the agreement is the same (99.46 % of samples).
- **50 positions more than 1 px apart**, up to 267 px. Not yet traced; GazePlotter takes the median of the measured samples only, without the interpolated ones.

No difference was traced to a rule the paper or the reference documents, so GazePlotter's I2MC is unchanged.

## 5. I2MC at slower rates

**Question**: I2MC's authors suggest values by sampling rate. How close does I2MC with those values come, on slower data, to what it finds at 300 Hz? The figures are evidence about I2MC at these rates; they are not a gate, and no rate is refused for them.

**Values**: the authors' values, as GazePlotter resolves them per recording rate from the README of the MATLAB original (github.com/royhessels/I2MC): "For data with sampling frequencies > 120Hz, the defaults should be a good starting point. For 120Hz data, we suggest to start with opt.downsamples set to [2 3 5], and opt.chebyOrder to 7. For data with lower frequencies, we suggest to start with opt.downsampFilter set to 0, opt.downsamples to [2 3], and opt.steptime to 0." Every other value the authors' defaults. So 150 Hz runs the defaults, 120 Hz the 120 Hz set, 60 Hz the set for lower rates.

**Data**: the 13 recordings of check 1. 150 Hz is every 2nd sample, 60 Hz every 5th, 120 Hz the samples linearly interpolated onto a 120 Hz grid (a grid point lost for an eye when either neighbour is).

**Procedure**: per rate, against GazePlotter's I2MC at 300 Hz: the sample kappa (fixation or not, on the 300 Hz samples), the median fixation count and the median of the recordings' mean fixation duration. I-VT (Fixation preset; at 60 Hz, where a 20 ms window holds 2 samples, 34 ms) is shown beside it, down-sampled the same way.

**Result** (at 300 Hz: median 736 fixations, mean duration 317.5 ms):

| Rate | I2MC values | Sample kappa, I2MC | Sample kappa, I-VT | Fixations | Mean duration |
| --- | --- | --- | --- | --- | --- |
| 150 Hz | authors' defaults | 0.901 | 0.906 | 719 (-2.3 %) | 318.8 ms (+0.4 %) |
| 120 Hz | authors' 120 Hz set: down-sampling 2, 3, 5, order 7 filter | 0.863 | 0.939 | 727 (-1.2 %) | 315.0 ms (-0.8 %) |
| 60 Hz | authors' set for lower rates: down-sampling 2, 3, no filter, step of one sample | 0.811 | 0.862 | 715 (-2.9 %) | 319.9 ms (+0.8 %) |

At every rate the fixation count and the mean duration stay within 3 % of 300 Hz, and the sample kappa stays above 0.8. The sample classes move more with the rate than I-VT's do on this data.

A relative criterion was set before the first run (kappa no lower than I-VT's at the same rate). It was dropped: it failed even at 150 Hz, where the authors' own default values apply, so it measured how stable I-VT is under down-sampling, not whether I2MC is valid. GazePlotter follows the authors: their values for each rate, and no rate floor. A recording is refused only where the reference implementation would stop with the values in use (a low-pass filter longer than the window, or a down-sampling factor that does not divide the rate).

Rates below 60 Hz (webcams, for example) were not tested on this data. The figures will be run again with the reference beside them when the demo project is at hand.

**I-VT at 60 Hz**: Olsen's window rule (length over the sample interval, plus one) gives a 20 ms window 2 samples at 60 Hz, and Pro Lab's manual (1.162, B2.5) describes the velocity as the angle between a preceding and a subsequent sample over the time between them, naming no minimum. GazePlotter refuses a window under 3 samples and offers the shortest that holds 3 (34 ms at 60 Hz), named as a deviation. Whether Pro Lab classifies 60 Hz data with a 2-sample window cannot be measured on this 300 Hz project; check 1 run on a 60 Hz project would settle it. Nothing is changed until then.

## Run the checks on your data

You need Node.js 20 or later and a copy of the GazePlotter source:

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

- `ivt-prolab` needs the project folder, closed in Pro Lab, with the recordings classified by Pro Lab at least once (open them in Pro Lab so it computes its I-VT results). It refuses a Pro Lab version GazePlotter has not been checked against, and says *this Pro Lab version is not known* rather than reporting a disagreement when Pro Lab's stored results do not read.
- `prolab-import` needs the project folder and the project's data export from Pro Lab (TSV, with the eye-movement and AOI hit columns), or a GazePlotter study made from it.
- `i2mc-reference` needs a study with gaze samples (a Pro Lab project folder, a TSV export with gaze samples, a GazePlotter study) and a Python with the reference installed: `python3 -m venv i2mc-venv && i2mc-venv/bin/pip install I2MC==2.2.8`. The samples go to the reference through a pipe; no file holds them.
- `i2mc-rates` needs a study with gaze samples at one rate above 150 Hz. It prints figures only; its exit code is 0 when it ran.
- `begaze-folder` needs the experiment folder and BeGaze's Event Statistics export of the same experiment, of one eye, with every column. `--leave-out list.txt` leaves the files named in the list (one file name per line) unopened.

The scripts read the data only; nothing is written next to it. Exit code 0 means agreement, 1 differences, 2 that the check could not be made (the printed sentence says why). The figures above are the scripts' own output on the data described. The [README](https://github.com/misavojte/GazePlotter/tree/main/scripts/validation/README.md) beside them says what each line means.

Results on other data, versions or filters are welcome as an issue on [GitHub](https://github.com/misavojte/GazePlotter/issues): the output holds no personal data.

## Trademarks

Tobii and Tobii Pro Lab are trademarks of Tobii AB. SMI and BeGaze are trademarks of their respective owners. GazePlotter is independent and not affiliated with, endorsed by or supported by them.
