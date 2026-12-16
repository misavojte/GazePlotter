# Validation scripts

Checks of GazePlotter's results against the vendor software's own output, or against the authors' own implementation of a method, run on your own data. Each prints agreement figures only: counts, matches and differences (median, 95th percentile, maximum). No participant or stimulus name, recording key, metadata text or sample value is printed, so the output can be shared without sharing the data. The data is only read; nothing is written next to it.

The results on the reference data, with their known differences, are in the documentation: [Validation against vendor software](../../docs/advanced/validation.md).

## Running

Node.js 20 or later, in a clone of this repository after `npm install`:

```bash
node scripts/validation/run.mjs <script> [arguments]
```

`run.mjs` bundles the script with GazePlotter's own readers (the way `vite.node.config.ts` builds the CLI) into `node_modules/.cache/gazeplotter-validation`, then runs it. Exit code 0: agreement; 1: differences found; 2: not checked, with a sentence saying why (a version GazePlotter does not know, Pro Lab still open, a missing column).

## ivt-prolab

```bash
node scripts/validation/run.mjs ivt-prolab "path/to/Pro Lab project"
```

GazePlotter's I-VT against the I-VT results Pro Lab stores in the project (`Data/TransformCache`). For every recording Pro Lab has classified with the project's selected gaze filter, it runs GazePlotter's I-VT on the raw gaze with that filter and prints:

- the Pro Lab version and the recordings compared, and the gaze filter;
- Pro Lab's fixations found by GazePlotter (start and end within one sample gap), how many to the microsecond, the fixation counts of both, and the position difference in px;
- intervals of every type with identical start, end and type, Pro Lab's in GazePlotter's and the reverse;
- gaze samples given the same type, and the samples before the recording start, not compared.

Close Pro Lab first: a project whose database has changes still in Pro Lab's write-ahead log is refused, as by the importer. A project of a Pro Lab version GazePlotter was not checked against is refused naming the version, and when Pro Lab's stored results do not read as the known layout the script says *this Pro Lab version is not known* instead of reporting a disagreement. Recordings Pro Lab has not classified yet have no stored results: open them in Pro Lab once.

## prolab-import

```bash
node scripts/validation/run.mjs prolab-import "path/to/Pro Lab project" "path/to/export.tsv"
```

The project folder as GazePlotter imports it against the same project's data export from Pro Lab (TSV with the eye-movement and AOI hit columns), or against a GazePlotter study made from that export. Both go through GazePlotter's import. Stimuli and participants are paired by name, and where the export renamed them, by the fixation times their cells share. It prints:

- how many stimuli and participants were paired, by name and by fixation times;
- the stimulus start difference (the shift that aligns the fixations of a cell) and the stimulus interval lengths within 1 ms;
- the export's fixations found in the import (start and end within 1 ms after that shift), how many at the whole pixel the export gives, and the position difference;
- fixations not found: the first or last of a cell cut at the stimulus edge (the other end agreeing), and any other;
- the AOIs on both sides by name, and for fixations on AOIs both sides have, whether the same AOIs are hit.

## begaze-folder

```bash
node scripts/validation/run.mjs begaze-folder "path/to/BeGaze experiment folder" "path/to/Event Statistics.txt" [--leave-out list.txt]
```

The experiment folder as GazePlotter imports it against BeGaze's Metrics Export of the same experiment (Event Statistics, every column, one eye). Trials are paired with GazePlotter's stimuli by name, else by their fixation times. It prints:

- the eye, the participants and the trials paired;
- per event type (fixations, saccades, blinks of the eye; left and right clicks): the totals of both and the trials with the same count;
- the exported fixations found in the import (start and end within 0.1 ms), those within 0.1 px, and the time and position differences;
- on stimuli with AOIs: fixations BeGaze puts on the stimulus whose AOI GazePlotter also finds, fixations BeGaze puts off the stimulus that GazePlotter finds on no AOI, and the fixations of trials where the export names no AOI, which are not compared.

`--leave-out list.txt` names files of the folder (one file name per line) that are never opened, for a copy in which some files must stay unread.

## i2mc-reference

```bash
python3 -m venv i2mc-venv && i2mc-venv/bin/pip install I2MC==2.2.8
node scripts/validation/run.mjs i2mc-reference "path/to/study" --python i2mc-venv/bin/python [--values "merge=off"]
```

GazePlotter's I2MC against the authors' reference implementation, I2MC_Python 2.2.8 (J. van Leeuwen and D. C. Niehorster, after Hessels et al. 2017; the package under the MIT licence, most parts of the algorithm under CC BY 4.0 as its README says), run as a black box. The study (a Pro Lab project folder, a TSV export with gaze samples, a GazePlotter study) goes through GazePlotter's import; every recording with gaze samples and visual angle is classified by GazePlotter with the authors' values, and its gaze points (px, per eye) are piped to `i2mc_reference.py` in the given Python, which answers with the reference's fixations. No file holds samples. The reference takes the same values; its merge distance, in px at one viewing distance, is GazePlotter's 0.7 degrees at the mean eye distance. A recording whose stimuli were shown on different screens is compared one screen's stretch at a time, as GazePlotter classifies it. It prints:

- the recordings and their rate, and how many the reference refused, with its reason;
- the fixation counts of both, the reference's fixations found by GazePlotter (first and last sample within one sample) and how many have the same first and last sample;
- the start, end and position differences of those (median, 95th percentile, maximum);
- the reference against itself, run twice on each recording (its clustering starts from random points);
- gaze samples given the same class (fixation or not) and Cohen's kappa, per recording (median) and pooled.

`--values` replaces values of the authors' on both sides, as `classification = i2mc` takes them (`merge=off`, `filter=off`, `edges=off`), to trace a difference to a step.

## i2mc-rates

```bash
node scripts/validation/run.mjs i2mc-rates "path/to/study" [--python i2mc-venv/bin/python]
```

What I2MC with the authors' values finds at 150, 120 and 60 Hz against what it finds at the recordings' native rate: evidence for the docs, not a gate. From each recording's native samples it makes 150 Hz and 60 Hz by taking every n-th sample where the native rate divides (every 2nd and 5th at 300 Hz), and 120 Hz by linear interpolation onto a 120 Hz grid (a grid point lost for an eye when either native neighbour is). Each slower rate is classified with I2MC's authors' values, which resolve per rate to the suggestions of the MATLAB original's README (above 120 Hz the defaults, at 120 Hz down-sampling 2, 3, 5 and an order 7 filter, below it down-sampling 2, 3, no filter and a step of one sample), and with I-VT (Fixation preset; 34 ms window at 60 Hz), and compared with the same method at the native rate, sample by sample on the native samples. It prints per rate the values, the kappa of both methods, and the fixation count and mean duration and their change. A relative criterion set before the first run was dropped: it failed even at 150 Hz with the authors' defaults, so it measured I-VT's stability, not I2MC's validity. With `--python`, the reference classifies each slower rate with the same values too, and its sample kappa against GazePlotter is printed.
