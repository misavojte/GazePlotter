# GazePlotter on the command line

The `gazeplotter` command makes a study from eye-tracker exports, writes its metrics as a table and draws plots as figures, without opening the app. It runs the same code as the app, so the same settings give the same values.

You need [Node.js](https://nodejs.org). Install the current LTS version. If you already have Node.js, `node --version` shows which one: 20.12 and newer work, except 21.0 and 21.1. Type the commands in a terminal. `npx` comes with Node.js and downloads GazePlotter the first time.

```bash
npx gazeplotter set first.gazeplotter recordings.csv
npx gazeplotter inspect first.gazeplotter
npx gazeplotter run first.gazeplotter --metrics absoluteTime,fixationCount --out first.csv
```

`set` reads the recordings into a study file. `inspect` prints what the study holds. `run` writes the table.

On this page: [From recordings to a finished study](#from-recordings-to-a-finished-study), [Hand the study to a person](#hand-the-study-to-a-person), [AI agents](#work-with-an-ai-agent), [Commands](#commands), [Recordings and folders](#recordings-and-folders), [Operations](#operations), [What inspect prints](#what-inspect-prints), [Choose metrics](#choose-metrics), [Read the table](#read-the-table), [Time range](#time-range), [Options of run](#options-of-run), [Plots](#plots), [Messages and exit codes](#messages-and-exit-codes), [R and Python](#from-r-or-python), [What it cannot do](#what-the-command-line-cannot-do).

## From recordings to a finished study

The examples use a small study: participants P01, P02, P03 and P05, stimuli Map_easy, Map_hard, Text_easy and Text_hard, AOIs Logo left, Logo right, Price and Text 1.

1. Make the study from the recordings and their event files. Any [format that the app reads](/docs/upload-data/) works.

```bash
npx gazeplotter set study.gazeplotter recordings.csv events.csv
```

It prints, with a list of metrics after it:

```text
Wrote study.gazeplotter: 4 participants, 4 stimuli
note: 4 participants: P01, P02, P03, P05; 4 stimuli: Map_easy, Map_hard, Text_easy, Text_hard
note: AOIs: Logo left, Logo right, Price, Text 1 (every stimulus)
```

2. Look at the study. [`inspect`](#what-inspect-prints) prints the names, who is missing on which stimulus, what is known about the screen, and the metrics. If a person or a stimulus is missing, check the files before you compute anything.

```bash
npx gazeplotter inspect study.gazeplotter
```

3. Write the changes into a file, one [operation](/docs/advanced/operations/) per line. This is `analysis.txt`:

```txt
# One AOI for both logos, two groups, conditions from the stimulus names, one metric
rename aois 'Logo *' Logo
variable Group control = P01 P02
variable Group dyslexia = P03 P05
design stimuli = {task}_{difficulty}
metric logoDwell = absoluteTime of aoi Logo
```

4. See what the lines would do, then apply them.

```bash
npx gazeplotter plan study.gazeplotter --do analysis.txt
npx gazeplotter set study.gazeplotter --do analysis.txt
```

5. Write the table. With `--codebook`, a second file explains every metric.

```bash
npx gazeplotter run study.gazeplotter --metrics logoDwell,fixationCount --out metrics.csv --codebook
```

6. Draw figures, if you need them.

```bash
npx gazeplotter plot study.gazeplotter --do "plot scarf stimuli=Map_easy participants='Group: dyslexia'" --out scarf.svg
```

7. Keep the recordings and `analysis.txt`. With them, one line makes the study again, and the same line runs the analysis on other recordings:

```bash
npx gazeplotter set again.gazeplotter recordings.csv events.csv --do analysis.txt
```

`set` changes the study file in place. To keep the earlier state, copy the file first. For a paper, name the version in every command, such as `npx gazeplotter@2.0.0 run`.

### Studies with gaze samples

In 2.0.0, do not run `set` on an existing study that holds [gaze samples](/docs/upload-data/tobii-pro-lab/#gaze-samples). The command reports success, but the file it writes is damaged and cannot be opened again.

Your study holds gaze samples if you made it from a Tobii Pro Lab project folder. A study from a Pro Lab TSV export holds them if the export has the gaze point columns of one or both eyes, such as `Gaze point left X`. For such a study:

- Give all recordings, event files and operations in the one `set` that makes the study.
- To change it later, make it again from the recordings, under a new name.
- `plan`, `inspect`, `run` and `plot` only read the study and are safe.

## Hand the study to a person

The `.gazeplotter` file opens in the app at [gazeplotter.com](https://gazeplotter.com). A study made on the command line has no plots: the board is empty and says **No plots**. Do one of these:

- Tell the person which plots to [add](/docs/workspace/#add-a-plot), with the stimulus, the group and the metric of each. This is usually enough.
- Send the figures that `plot` drew with the study.
- Let the person open the recordings in the app first, add the plots and save the study. `set` on that file keeps its plots, pictures, videos and AOI outlines. Studies [with gaze samples](#studies-with-gaze-samples) are the exception.

Everything else is in the study: names, joins, groups, selections, metrics, screens and classification. Ask the person to check these:

| What to check | Where in the app |
| --- | --- |
| Screen size, viewing distance, and where pictures were shown. An orange circle marks a question to answer | [Stimuli](/docs/workspace/stimuli-library/#checks) |
| Who classified the eye movements, and recordings that could not be classified | [Eye movements](/docs/workspace/classification/) |
| The groups, and people without one | [Participants](/docs/workspace/participant-library/#variables) |
| AOIs that were joined, and AOIs still to be drawn | [Areas of Interest](/docs/workspace/aoi-library/) |
| Every change, as lines of text | **Export**, then [**Edit log**](/docs/export/#edit-log) |

Pictures can be attached and AOIs drawn only in the app. If a study needs them, make it with `set`, let the person attach the pictures, draw the AOIs and save. Then go on with `set` and `run` on the saved file. A study [with gaze samples](#studies-with-gaze-samples) cannot take this route: do everything except `run` in the app.

## Work with an AI agent

An AI agent that can run commands can do these steps. Its numbers are then computed by GazePlotter, not by a script that the agent wrote. Give the agent [gazeplotter.com/llms.txt](https://gazeplotter.com/llms.txt), which lists the commands, the operations and the rules on one page, and a task such as:

> With npx gazeplotter, compute each participant's dwell time on the AOI Logo in recordings/\*.tsv, and compare the groups control and dyslexia.

Check the files, not only the agent's summary:

- `inspect` prints the study's `history`: every `set`, with its date, files and operations.
- The [run record](#run-record) beside the table holds the version, the SHA-256 of the files, and every metric with all its parameters.
- GazePlotter guesses no name. A name, metric or option that does not exist is refused, and the message lists the nearest ones that do.

GazePlotter reads the files on your computer and sends nothing. The agent's AI model, however, receives what the agent reads, such as names and tables: see [personal data and AI agents](/docs/about/privacy/#command-line-and-ai-agents).

## Commands

| Command | What it does |
| --- | --- |
| `set <study> [files...]` | Makes the study from recordings, or changes it. The only command that reads recordings and writes the study |
| `plan <study>` | Says what `set --do` would do, and writes nothing |
| `inspect <study>` | Prints what the study holds, as JSON |
| `run <study>` | Writes the table of metrics, as CSV |
| `plot <study>` | Draws one plot, as SVG or PNG |
| `help` | All commands and options in short |
| `help metrics` | All base metrics, one line each. `help metrics dwell` prints in full every metric with "dwell" in its id or name |
| `help operations` | The grammar of operations. `help operations metric` prints one |
| `help plots` | The types of plots. `help plots scarf` prints the settings of one |
| `help capabilities` | What the data must have for a metric or plot, and how to get it |
| `<command> --help` | The options of one command |

The study is the first argument, and its name ends in `.gazeplotter`. One call works on one study. To apply the analysis of another study, pass that study with `--do other.gazeplotter`.

Options of `set`:

| Option | Meaning |
| --- | --- |
| `--do <operation, file, study or ->` | [Operations](#operations) to apply. `-` reads them from the pipe. Can be repeated; applied in order |
| `--prompt <id=answer>` | Answers the [question of a format](#questions-of-a-format) |
| `--lenient` | Goes on without what could not be applied, lists it as a warning and exits with 0 |

`plan` takes `--do`. `inspect` takes [`--classification`](#classification).

## Recordings and folders

`set` takes files, folders and `*` patterns. It expands `*` itself, so patterns work in PowerShell and cmd too.

- A [Tobii Pro Lab project folder](/docs/upload-data/tobii-pro-lab/#load-the-project-folder) (with `tobii.project` in it) and an [SMI BeGaze experiment folder](/docs/upload-data/smi-begaze/#load-the-experiment-folder) (with `experiment.sql` in it) are read whole, with their pictures, videos and AOIs.
- A Pro Lab project is classified with I-VT and the filter values of the project. If GazePlotter [cannot follow the project's filter](/docs/upload-data/tobii-pro-lab/#fixations-in-a-project), it uses the *Fixation* preset instead and says so in a note.
- Any other folder is read as the files in it, at any depth. If one file has an unknown type, the command stops with "Unknown file type". A hidden `.DS_Store` file from macOS is enough to stop it. Give a pattern such as `recordings/*.csv` instead.
- Pictures, videos and AOI files are not read, whether given on their own or found in such a folder. A warning names them, and the rest of the call goes on.
- [Event files](/docs/upload-data/events/#event-files) are CSV. They can come with the recordings or later.
- All recordings of a study must have one format. A file of another format is refused, also with `--lenient`, because [time 0 differs between formats](/docs/methods/counting/#time-0-and-the-end-of-a-recording).
- If two files in one call hold the same participant on the same stimulus, their rows are joined. A warning names the files. If their rows overlap in time without being equal, the warning says so too: the files are probably two sessions.
- A file that could be read only in part is refused, and nothing is written. With `--lenient` the study is written, and `inspect` shows `"complete": false`.

For files of 256 MB or more, the command lets Node.js use up to 85% of the computer's memory. To set another limit, give it in MB in the environment variable `GAZEPLOTTER_MAX_MEMORY`.

### Add recordings to a study

```bash
npx gazeplotter set study.gazeplotter wave2.csv
```

```text
added wave2.csv: participants P06, P07
Wrote study.gazeplotter: 6 participants (+2), 4 stimuli
```

The study's renames, joins, selections, conditions and metrics apply to the new recordings, by the names in the file.

- New participants are in no selection and no group. Add them with a `selection` or `variable` line.
- A participant who already has a recording of the stimulus is refused: a recording "is joined to a study once, never twice".
- From a project folder, the screens, pictures and AOIs are not added to an existing study. A warning says how many screens were left out. Make a new study from such a folder.

### Questions of a format

Some formats need an answer before they are read. The app asks in a dialog; on the command line, `--prompt` gives the answer. Without it, the command stops and names the question.

| Question | Asked for | Answers |
| --- | --- | --- |
| `tobii-stimuli` | a Tobii Pro Lab TSV with an `Event` column | `media`, the usual answer, takes the stimuli from the media column. `web` takes [each visited web page](/docs/upload-data/tobii-pro-lab/#media-column-or-web-pages) as a stimulus |
| `begaze-eye` | an SMI BeGaze export with events of [both eyes](/docs/upload-data/smi-begaze/#both-eyes) | `left` or `right` |

```text
npx gazeplotter set study.gazeplotter export.tsv --prompt tobii-stimuli=media
```

The study keeps the answer.

## Operations

An operation is one line of text that changes a study, such as a rename, a group or a metric definition. The page [Operations](/docs/advanced/operations/) has all of them, with grammar and examples.

```bash
npx gazeplotter set study.gazeplotter --do "rename aois 'Logo *' Logo" --do "selection participants Experts = P03 P05"
```

Each line says what it did. Without `--lenient`, the lines of one call are applied all together or not at all.

The app writes the operations of a study with **Export**, then [**Edit log**](/docs/export/#edit-log). So you can set up one study by hand in the app, and apply its log to new recordings from a script.

## What inspect prints

`inspect` prints one JSON object:

| Key | Content |
| --- | --- |
| `source` | What was read: each file with its size and SHA-256, the format, the date and the warnings. Then the number of trials without a fixation (a trial is one participant's recording of one stimulus), and under `overlaps` the AOIs that share fixations. For a project folder, only the files that were read are listed, not the videos in it |
| `capabilities` | [What the data have](#capabilities) |
| `surfaces` | [Screens and placement](#screens-and-placement) |
| `participants`, `categories` | The names of participants and of eye-movement types |
| `aois`, `events` | The names. If they differ between stimuli, they stand with each stimulus |
| `stimuli` | One entry per stimulus, listed below |
| `variables` | Groups and other variables, with how many participants have each value |
| `selections` | The named sets |
| `renamed` | For each shown name, the names in the file behind it |
| `metrics` | The study's metrics, with the ids that `run --metrics` takes. `"table": false` marks those a table cannot hold |
| `design` | The conditions read from stimulus names |
| `history` | Every `set`: date, version, files, and the operations in full under `do`. If you typed them differently, `typed` has them as typed |
| `classification` | [Who classified the eye movements](#classification) |

An entry of `stimuli` has:

- `name`
- `missing`: the participants without a fixation on this stimulus
- `lastingEvents`: the events that have a duration, how many participants have each, and start or end events that found no partner
- `endMs`: the end of the longest recording
- `outside`: present if gaze off the stimulus can be told apart from gaze on it

### Capabilities

A capability is something the data must have before a metric or plot can use them:

| Key | The data have |
| --- | --- |
| `eyeMovements` | eye movements, from the file or classified in GazePlotter |
| `gazePositions` | positions of the eye movements on the stimulus |
| `events` | events |
| `gazeSamples` | gaze samples: every single measured gaze position |
| `visualAngle` | the size of the screen and the distance of the eyes, which give degrees |
| `stimulusSize` | a picture or video of known size |

Under each key:

- `trials` and `recordings` count how many have the capability.
- `lacking` names the participants whose recordings lack it. For `visualAngle` and `stimulusSize`, it names the stimuli.
- `remedy` says how to get the capability. It is null if this study cannot get it.

`of` holds the totals. `notRecorded` counts the pairs of participant and stimulus with no recording, and `withoutFixation` the trials without a fixation.

### Screens and placement

`surfaces` lists each screen, or each real picture that gaze was mapped onto, with the [checks of the app](/docs/workspace/stimuli-library/#checks). Without gaze positions, `surfaces` is empty.

```text
"surfaces": [
  {
    "stimuli": ["Map A", "Map B"],
    "checks": [
      {"check": "Screen", "state": "needed", "value": "Not known"},
      {"check": "Real size", "state": "optional", "value": "Not known"},
      {"check": "Eye distance", "state": "optional", "value": "Not known"},
      {"check": "Placement", "state": "needed", "value": "Not said", "stimuli": ["Map A"]}
    ],
    "operations": ["screen of 'Map A' 'Map B' = … x … px, … x … cm, … cm", "placement of 'Map A' = …"]
  }
]
```

- `stimuli` and `participants` are left out when the screen is the same for all.
- `state` is one of four words:
  - *known*: nothing to do
  - *needed*: positions or AOI hits may be wrong until you answer
  - *optional*: nothing is wrong, and an answer adds visual angle
  - *unknown*: it cannot be known
- `from` says where a known value comes from: the tracker, typed or assumed. `pxPerDegree` appears once the visual angle is known.
- `operations` are the lines to fill in, with … in place of each value. Values that are known are already filled in, and the lines name the stimuli and people they are about. See [`screen`](/docs/advanced/operations/#screen-size-and-viewing-distance), [`placement`](/docs/advanced/operations/#where-a-picture-was-shown) and [`coordinates`](/docs/advanced/operations/#where-gaze-coordinates-count-from).
- Take the values from the lab's notes or the paper, never from how the gaze looks. A placement fitted to the gaze decides its own AOI hits.

### Classification

The key `classification` says who turned gaze into fixations: the eye tracker's software, or GazePlotter's I-VT or I2MC. A [`classification` line](/docs/advanced/operations/#classification) changes it.

| Key | Content |
| --- | --- |
| `setting` | The line, with every value |
| `preset` | `fixation`, `attention`, `authors` or `custom`. Missing if the eye movements come from the files |
| `recordings` | One entry per recording |
| `methods` | The [paragraph for a Methods section](/docs/workspace/classification/#methods-text) |
| `note` | Only if an earlier GazePlotter version made the fixations: "Write the classification line again to classify with this one." |

An entry of `recordings` has:

- `participant`
- `from`: `ivt`, `i2mc` or `file`, or null if the recording has no eye movements. With `file`, `software` names the eye tracker's software.
- `hz`, `eyes`, `leftFound`, `rightFound`: the sampling rate, the recorded eyes, and for each eye the share of samples in which it was found. Only recordings with gaze samples have these. Report the shares in the Methods section.
- `lacking` or `refusal`: the missing capability, or why the method could not classify the recording. Such a recording keeps the eye movements of its file.

To compare another classification with the study's without changing the study:

```bash
npx gazeplotter inspect study.gazeplotter --classification "ivt preset=attention"
```

`--classification` takes `file`, or `ivt` or `i2mc` with values, as a classification line does. The output then has the key `compared`, with three parts: one entry per recording; `median`, over the recordings that both sides classify; and `all`, those recordings taken together. Each value is a pair: the study's first, the compared one second. A side that could not classify the recording has null.

```text
{"participant": "P01", "fixations": [412, 386], "meanDurationMs": [248.1, 266.9], "timeInFixations": [0.8312, 0.8455], "lostAsFixation": [0, 0.4114], "kappa": 0.873}
```

- In `all`, the fixations are summed, and the mean duration is taken over every fixation.
- `timeInFixations` is the share of the recorded time on a stimulus.
- `lostAsFixation` is the share of samples with no eye found that the side calls a fixation. It shows how much was filled in.
- `kappa` is Cohen's kappa: the agreement, sample by sample, on fixation or not. It is given only for GazePlotter's own classifications and for the fixations of a Pro Lab TSV. It is null if all samples are in one class.
- When nearly all samples are fixations, kappa can be low although both sides agree. Read it beside the counts.

## Choose metrics

`--metrics` is needed. It takes one of these:

- Names, separated by commas. GazePlotter looks for each name in this order: the ids of the study's metrics, their labels, the ready-made metrics of a new study. If none fits, the name is read as a [base metric](/docs/metrics/#all-metrics) in its default form.
- `scalar`: every metric of the study that gives one number per recording. With `--format wide`, the table then has one row per recording. In a new study, these are the metrics whose id ends in `-any` (all fixations, whatever the AOI) or `-total`, the recurrence metrics, and `trialDuration`. Divide a count by `trialDuration` to get a rate.
- `all`: every metric of the study, with two exceptions. Metrics in time bins are left out, and a note names them; ask for them by name. Metrics with a value per eye-movement type or per event are left out with a warning.

`all` and `scalar` cannot be combined with names.

For another form of a metric, such as the dwell time on one AOI or a median, [define a metric](/docs/advanced/operations/#metrics) first.

## Read the table

```bash
npx gazeplotter run study.gazeplotter --metrics logoDwell,fixationCount --stimuli Map_easy --participants P03
```

```text
Participant_ID,Participant,Stimulus,task,difficulty,Classified_By,AOI,Metric,Unit,Value
2,P03,Map_easy,Map,easy,The file,,logoDwell,ms,1580
2,P03,Map_easy,Map,easy,The file,Logo,fixationCount,count,5
2,P03,Map_easy,Map,easy,The file,Price,fixationCount,count,0
2,P03,Map_easy,Map,easy,The file,Text 1,fixationCount,count,2
2,P03,Map_easy,Map,easy,The file,No_AOI,fixationCount,count,1
2,P03,Map_easy,Map,easy,The file,Any_Fixation,fixationCount,count,8
```

The table is the same as the app's [metric export](/docs/export/metric-data/), whose page describes [every column](/docs/export/metric-data/#columns), the [wide format](/docs/export/metric-data/#wide-format) and the [format of numbers](/docs/export/metric-data/#number-format). Two things differ:

- `Metric` holds the name you asked for. With `all` and `scalar`, it holds the id. The app writes the label.
- The conditions of a [`design` line](/docs/advanced/operations/#conditions-from-stimulus-names) are columns after `Stimulus`.

Mistakes to avoid:

- `Any_Fixation` is all fixations together. Before you add up AOIs, remove its rows and those of `No_AOI` and `Outside_Stimulus`.
- A participant without a fixation on a stimulus has no rows for it. A 0 is a measured 0.
- An empty value means that there was [nothing to measure](/docs/methods/counting/#empty-and-0), such as the time to first fixation on an AOI that nobody looked at.
- A metric can be [impossible on a stimulus](/docs/metrics/#metrics-that-are-not-computed), such as transitions where two AOIs share a fixation. It then has no rows there, and a warning gives the reason.
- A transition metric has a row for every pair of AOIs, `No_AOI` and `Outside_Stimulus` included. [`no_aoi`](/docs/metrics/#fixations-in-no-aoi) can skip these two. With many AOIs, join some first, or define the metric with `of total sum`.
- `Participant_ID` depends on the order of the files. Join tables by `Participant`.
- There is no column for a group or another variable. Run one group at a time with `--participants 'Group: control'`, or join your own table by `Participant`.

### Run record

With `--out metrics.csv`, a file `metrics.run.json` is written beside the table. Keep it with the table. It holds:

- the version, and the study and the recordings it was made from, each with its SHA-256
- the participants, stimuli, AOIs and conditions
- each metric as a full line, and the metrics left out (`leftOut`)
- the time range, and whether a row is a recording or an occurrence (`rowsPer`)
- the recordings without a fixation (`noFixation`) or without the event of the time range (`noTimeRange`)
- the metrics not computed on a stimulus, with the reason (`notComputed`), and what `--lenient` left out (`notApplied`)
- the layout and the number of rows
- the arguments that repeat the run (`rerun`), without `--out` and `--codebook`

Event files are not listed in the run record. The study's `history` names them.

## Time range

`--start` and `--end` limit each recording. They take ms from [time 0](/docs/methods/counting/#time-0-and-the-end-of-a-recording), or an event:

| Written | Time range |
| --- | --- |
| `--start 500 --end 2000` | from 500 to 2000 ms |
| `--start "Task"` | from the first Task to the end of the recording |
| `--start "Task+200" --end "Click"` | from 200 ms after the first Task to the first Click after it |
| `--start "Task#2"`, `--start "Task#last"` | from the second or the last Task |
| `--start "Task" --end "Task:end"` | from the start to the end of the first Task |
| `--start "Task#every" --end "Click"` | from each Task to the next Click |

`--during` limits each recording to the time of an event that has a duration:

```bash
npx gazeplotter run study.gazeplotter --metrics fixationCount-any --during Task
```

```text
note: 2 of 16 recordings (During every Task; 14 left out: no Task (P03 on Map_easy))
Participant_ID,Participant,Stimulus,task,difficulty,Time_Range,Classified_By,Metric,Unit,Value
0,P01,Map_easy,Map,easy,During Task,The file,fixationCount-any,count,3
1,P02,Map_easy,Map,easy,During Task,The file,fixationCount-any,count,2
```

- `--during Task` takes every occurrence of Task, that is, every time it happened. `--during "Task#2"` and `--during "Task#last"` take one.
- Metrics differ in [how they count over several occurrences](/docs/methods/counting/#several-occurrences-of-an-event). Most scanpath similarities need one occurrence.
- `--during` can be repeated. Each event then has its own rows, named in `Time_Range`.
- `--during` cannot be combined with `--start` or `--end`.
- An event without a duration is refused: "no lasting event Click. There is Task."

`--rows occurrence` writes one row per occurrence instead of one per recording. Some of its columns:

```text
Participant,Stimulus,Time_Range,Occurrence,Occurrence_Start,Occurrence_End,Metric,Value
P01,Map_easy,During Task,1,500,1200,fixationCount-any,1
P01,Map_easy,During Task,2,1500,2100,fixationCount-any,2
P02,Map_easy,During Task,1,600,1300,fixationCount-any,2
```

The second row is what `--during "Task#2"` gives for P01. If occurrences overlap, each row contains the overlap, so the rows can add up to more than the recording.

- A recording without the event has no rows. The note counts these recordings, and the run record lists them.
- With `#every`, each start needs an end. If P01 has no Click after the second Task, P01 has no rows at all.
- A range that would start before time 0 starts at 0.

On a video, an AOI that is not visible the whole time gives an event. For an AOI named Menu, `--start "Menu shown" --end "Menu shown:end"` is the time while Menu was first visible. If your data has an event with exactly that name, your event is used instead.

## Options of run

| Option | Meaning |
| --- | --- |
| `--metrics <names>`, `all` or `scalar` | [Which metrics](#choose-metrics). Needed |
| `--participants <names>` | Names, `*` patterns, selections and groups, such as `'Group: control'`, separated by commas. Default: all |
| `--stimuli <names>` | Names, `*` patterns and selections. Default: all |
| `--aois <names>` | Names, `*` patterns and selections. Default: all. Fixations on the AOIs left out count as `No_AOI`, or as `Outside_Stimulus` if they are off the picture. `Any_Fixation` does not change |
| `--hide-no-aoi` | Leaves out the rows of `No_AOI` and `Outside_Stimulus`. No other value changes |
| `--format long` or `wide` | Default: `long`, one row per value. Metrics in time bins need `long` |
| `--start`, `--end`, `--during` | The [time range](#time-range). Default: the whole recording |
| `--rows recording` or `occurrence` | Default: `recording` |
| `--out <file.csv>` | Writes the table to a file, with the [run record](#run-record) beside it. A missing folder is made, and `.csv` is added to a name without it. Without `--out`, the table is printed |
| `--codebook` | Writes the [codebook](/docs/export/metric-data/#codebook) beside the table. Needs `--out` |
| `--decimal ,` | For Excel in countries that write a decimal comma: a decimal comma, `;` between columns and a byte-order mark |
| `--lenient` | Goes on without what could not be applied |

Names must be unambiguous. A name that fits both a selection and a participant is refused: "which is meant cannot be told; rename one". A label that two metrics share is refused too; use the id.

## Plots

`plot` draws one plot from a line of text. The line names the type and its settings:

```text
plot [<name> =] <type> [key=value ...]
```

```bash
npx gazeplotter plot study.gazeplotter --do "plot scarf stimuli=Map_easy timeline=relative" --out scarf.svg
npx gazeplotter plot study.gazeplotter --do "plot aoiComparison stimuli=Map_easy metrics=fixationCount during=Task" --out counts.png --dpi 300
```

To choose, see [which plot answers which question](/docs/visualizations/#which-plot-answers-which-question). The types are:

| Type | Plot |
| --- | --- |
| `scarf` | Scarf Plot |
| `fixationHeatmap` | Fixation Heatmap |
| `scanpath` | Scanpath |
| `aoiComparison` | AOI Comparison |
| `aoiStreamPlot` | AOI Timeline |
| `transitionMatrix` | Transition Matrix |
| `recurrencePlot` | Recurrence Plot |
| `scanpathSimilarity` | Scanpath Similarity |
| `stimulusComparison` | Stimulus Comparison |
| `eyeMovementComparison` | Eye-movement Comparison |
| `eventComparison` | Event Comparison |
| `evolvingMetrics` | Metric Timeline |
| `metricMatrix` | Metric Matrix |
| `metricCorrelation` | Metric Correlation |

Settings that many types share:

- `stimuli`: the stimulus, by name
- `participants`: a selection or a group, such as `'Group: control'`. The name of one person is refused; make a selection with one member.
- `aois`: an AOI selection
- `start`, `end`, `during`: the [time range](#time-range)
- `metrics`: the metric, by id or label. Use the id: if several metrics share a label, the first one is drawn.

`help plots scarf` prints all settings of a type, with their values and defaults. In a setting's name, upper and lower case, hyphens and underscores do not matter: `hide-no-aoi` is `hideNoAoi`.

| Option | Meaning |
| --- | --- |
| `--do <line, file or ->` | The plot line. Other lines in it, such as `selection`, change the study only for this figure |
| `--plot <name>` | Which plot to draw, if the lines define several. A plot without a name is called by its type: `scarf`, then `scarf 2` |
| `--out <file.svg or file.png>` | Needed. Without an ending, the file is an SVG. `-` prints the SVG, which is long |
| `--dpi <n>` | The resolution of a PNG, 72 or more. Default: 96. For print, 300 is usual. An SVG ignores it |

The figure is the plot at its default size, on a white page with a margin of 20 px. In an SVG, the marks are shapes. The text is drawn as outlines, so it cannot be edited as text.

Limits of a figure from the command line:

- It has no picture or video behind the data. A note says so. If you need the picture, [export the figure in the app](/docs/export/figures/).
- `scanpath` and `recurrencePlot` show the first participant of the study. Another participant can be picked only in the app.
- Where the app would show a message in place of the plot, the figure holds that message, and the exit code is still 0. A heatmap of recordings without gaze positions says "Missing spatial coordinate data". A metric that the plot cannot show gives "Select a metric in Plot Settings > Metric". Look at each figure before you use it.
- Each figure has its own scale. Read the axes before you compare two figures.

## Messages and exit codes

Messages go to stderr, so they never end up in the table. A `warning:` or `note:` does not change the exit code. Everything that is wrong with a call is listed at once, and nothing is written.

| Code | Meaning |
| --- | --- |
| 0 | Done |
| 1 | An error in the call or the files. A file cannot be read; a command or option is unknown, wrong or missing; a format's question has no answer; formats are mixed; or a recording is already in the study |
| 2 | Something could not be applied, such as a name that does not exist. Also when the table has no rows |

```text
gazeplotter: could not apply, so nothing was computed:
  no metric logoDwel. Did you mean logoDwell?
--lenient goes on without these; it does not correct them.
```

With `--lenient`, `set` and `run` go on without what could not be applied. `plot` has no such option. A table without rows gives code 2 also with `--lenient`.

## From R or Python

On Windows, write `npx.cmd` in place of `npx`.

```r
status <- system2("npx", c("gazeplotter@2.0.0", "run", "study.gazeplotter", "--metrics", "scalar", "--format", "wide", "--out", "metrics.csv"))
stopifnot(status == 0)
metrics <- read.csv("metrics.csv")
```

```python
import subprocess, pandas as pd
subprocess.run(["npx", "gazeplotter@2.0.0", "run", "study.gazeplotter", "--metrics", "scalar", "--format", "wide", "--out", "metrics.csv"], check=True)
metrics = pd.read_csv("metrics.csv")
```

## What the command line cannot do

- It cannot draw AOIs or attach pictures, videos or AOI files. Do this in the app and save the study. A Pro Lab project folder and a BeGaze experiment folder bring their own.
- It cannot store plots in a study: `set` refuses a plot line. Add plots in the app.
- It cannot pair start and end events, or delete an event. [Pair them in the app](/docs/workspace/event-library/#pair-start-and-end-events).
- It cannot combine two studies. [Open both files in the app](/docs/export/workspace/#combining-workspaces).
- It cannot remove a participant from a study. Make the study again without their files.
- It cannot read a table of participants. Write [`variable` lines](/docs/advanced/operations/#groups-and-other-variables), or [add the table in the app](/docs/workspace/participant-library/#add-a-table).
- It cannot write the exports [for ScanGraph](/docs/export/scangraph/), of [single eye movements](/docs/export/segmented-data/) or of [events](/docs/export/event-data/). Use **Export** in the app.
- It runs no significance test. Use the table in R, JASP or another program.
