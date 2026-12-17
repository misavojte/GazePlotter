# Headless GazePlotter

The `gazeplotter` command computes the metrics table from eye-tracker exports
without the app, in Node.js 20.12 or later. It runs the same code as the app, so
its values equal those of the app's [Metric Data export](/docs/export/metric-data/)
for the same settings. The one difference: the `Metric` column holds the name
a metric was asked by, or its id, where the app writes its label.

Two ways to work, and they mix:

- Set up a study in the app (renames, joins, selections, metric library),
  export its **Edit log**, and replay it on new recordings from a script.
- Without the app: `inspect` shows what a study contains, `help metrics` what
  can be computed, and a few operations add what the defaults lack.

## Quick start

```bash
npx gazeplotter set study.gazeplotter rec.tsv       # make the study; the only step that reads recordings
npx gazeplotter inspect study.gazeplotter           # participants, stimuli, AOIs, events, metrics, history
npx gazeplotter help metrics dwell                  # metrics with "dwell" in the name, in full
npx gazeplotter set study.gazeplotter --do "design stimuli = {task}_{difficulty}"   # change it
npx gazeplotter run study.gazeplotter --metrics absoluteTime,fixationCount --stimuli "Map *" --out metrics.csv
npx gazeplotter plot study.gazeplotter --do "plot scarf stimuli='Map A'" --out scarf.svg   # a figure, SVG or PNG
npx gazeplotter run --help                          # what one command takes
```

## With AI agents

An AI agent that can run commands (an LLM coding agent with a shell) can use
GazePlotter to compute eye-tracking metrics instead of writing its own code
over raw rows, so its numbers are the ones GazePlotter's plots show. Point it
at [gazeplotter.com/llms.txt](/llms.txt), which lists the commands, operations
and rules on one page, generated from the same tables the command line reads.

For example: *"With npx gazeplotter, compute each participant's dwell time on
the AOI Logo in recordings/\*.tsv, and compare P03 and P07 with the rest."*

What makes an agent's result checkable:

- The analysis is text. The operations it applied are stored in the study's
  `history`, and the run record holds the version, the SHA-256 of the inputs
  and each metric's full definition. Review those rather than the agent's
  summary of them.
- A wrong name, metric or option is refused with exit code 2 and the nearest
  valid names; nothing is guessed. `--lenient` skips what failed, it does not
  correct it.
- GazePlotter reads the files locally and sends nothing. The model sees
  what the agent reads: the table, `inspect`, the messages.

## Operations

An operation is one change to a study, a line in the app's own words: the
renames, selections and metric definitions you make in the workspace. Lines
are keyed by name, so they carry over to other recordings of the same study.
A file of them is the analysis specification to cite in a Methods section.

A line has one of three shapes: `<noun> <key> = <definition>` defines a thing
or replaces the one of that key, `remove <noun> <key>` removes it, and
`rename` gives a name.

| Operation | What it does |
| --- | --- |
| `rename <axis> <from> <to> [in <stimulus>]` | Renames. Axis: `stimuli`, `participants`, `categories`, `aois`, `events`. Names renamed alike become one: this is the app's *Join*, and the line says so. Event channels are named across every stimulus, so `in` is refused for them. See [Renaming and joining](#renaming-and-joining) |
| `selection <axis> <name> = [members...]` | Makes or replaces a named selection; no members makes an empty one. Members are names or `*` patterns, and a name not in the study is kept when the selection already holds it. Only that selection changes. It says how many members plots use and, when there are any, how many are not in this study. A selection filters; it does not pool |
| `variable <name> <value> = <participants...>` | Gives these participants a value of a variable, such as a group or an age; the others keep theirs. See [Variables](#variables) |
| `rename variable <from> <to>`, `rename value <variable> <from> <to>` | Renames a variable, or one of its values; a value renamed to another joins it |
| `design stimuli = <pattern>` | Reads conditions out of stimulus names. See [Conditions from names](#conditions-from-names) |
| `metric <id> = <base> [of <scope>] ...` | Adds a metric instance to the library, or replaces the one of that id. See [Metrics](#metrics) |
| `noaoi = <name> [color]` | Name and colour of the No AOI treatment |
| `classification = <file, ivt or i2mc> [<name>=<value>...]` | Who classifies the eye movements: the files' software, or GazePlotter's I-VT or I2MC on the gaze samples. See [Classification](#classification) |
| `screen [of <stimuli...>] [for <participants...>] = <size and distance>` | What gaze was measured on: the screen, or the real width of a picture gaze was mapped onto. See [Screens and placement](#screens-and-placement) |
| `placement of <stimuli...> = <how it was shown>` | Where the picture lay on the screen |
| `coordinates [of <stimuli...>] [for <participants...>] = <origin and unit>` | Where gaze coordinates count from, when the file does not say |
| `remove variable <name> [for <participants...>]` | Removes a variable, or clears it for these participants |
| `remove selection <axis> <name>`, `remove metric <id>`, `remove design stimuli`, `remove screen`, `remove placement`, `remove coordinates` | Removes what such a line made. Recordings stay; leave them out of a table with `run --participants`, `--stimuli`, `--aois` |

Pass operations with `set --do`: one line per `--do` (repeatable), a file of
lines (`--do analysis.txt`, with `#` comments, UTF-8 or UTF-16), or `--do -`
for lines piped in. They apply in order, so a later line sees the names an
earlier one gave. A line is done whole or not at all.

```
# groups AOIs, saves a group of participants, and defines a metric
rename aois 'Logo *' Logo
rename aois 'AOI 2' Text in Scene
selection participants Experts = P03 P07
selection aois Branding = Logo Slogan
metric switches = transitionCount mode=visit no_aoi=keep of total sum excluding self-transitions across sum
```

Each line reports what it did on stderr:

```text
rename aois 'Logo *' Logo: 5 AOIs in 24 stimuli, joined into Logo
selection participants Experts = P03 P07: made, 2 participants
metric switches = transitionCount mode=visit of total sum excluding s...: added
```

`gazeplotter help operations` prints the grammar with examples, and
`help operations metric` the clauses of a metric. A line in the form before
1.11.0 (`select`, `unselect`, `design stimulus`, `noaoi` without `=`) is
refused with the line it is now.

### Quoting

Double quotes around the operation, single quotes around the names in it.
This works in bash, zsh, cmd, PowerShell 7 and Windows PowerShell 5.1:

```
gazeplotter set study.gazeplotter --do "selection aois Faces = 'Women faces' 'Children faces'"
```

The reverse (`--do 'selection aois Faces = "Women faces"'`) arrives split in
Windows PowerShell 5.1, which drops double quotes inside an argument. For more
than one line, use a file: it needs no quoting and is the analysis to keep.
From bash, a heredoc also works:

```bash
gazeplotter set study.gazeplotter --do - <<'EOF'
rename aois 'Logo *' Logo
selection participants Experts = P03 P07
EOF
```

Not from Windows PowerShell 5.1: its pipe to a program is ASCII, so `Sofía`
arrives as `Sof?a`. Use a file there.

### Renaming and joining

- **Names as shown.** `from` is a name as `inspect` lists it now, so renames
  chain: `rename aois Logo Brand` after `rename aois 'Logo *' Logo`. A name no
  row shows is read as a name in the file, and `file:<name>` asks for that
  explicitly. A name that is shown for one row and is the file name of
  another (after a swap) is refused, with both ways out. `inspect` lists
  under `renamed` the file names behind each shown name.
- **Patterns.** In `from` and after `in`, `*` matches any run of characters:
  `'Logo *'` covers `Logo left` and `Logo right`. A `from` that equals a name
  exactly means that name, even with a `*` in it.
- **Scope.** AOI renames apply to every stimulus unless `in` names stimuli,
  by the names the analysis uses now. An event channel is one channel on
  every stimulus, so `rename events ... in` is refused.
- **One name is one thing.** AOIs renamed to one name are one AOI in every
  metric (the app's *Join* in the [AOI Library](/docs/workspace/aoi-library/)).
  An AOI renamed as a whole is renamed everywhere, as in the app: AOI
  selections, metrics that name it and its outlines follow it. A rename
  limited by `in` or by a name in the file moves only those rows, to an AOI
  of that name, made when there is none.
  A participant split across files is joined with
  `rename participants P01_b P01`; the first in display order keeps its
  `Participant_ID`. Stimuli join the same way; after that, `in` the shared
  name covers all of them, and `in` a name in the file one of them, applied
  after.
- **Not joined.** A rename that would join two recordings of one trial (two
  participants on one stimulus, or one participant on two of the stimuli) is
  refused: a name joins what was split across files, never repeated sessions.
  Renaming one name in the file of a joined participant or stimulus takes
  it out of the join, as Make it its own does in the app.
- **Reserved.** An AOI cannot be renamed to `No_AOI`, `Outside_Stimulus` or `Any_Fixation`.

### Selections

A selection is a named set of participants, stimuli, AOIs, event channels or
eye-movement types, as saved in the app's libraries. `selection` of an
existing name replaces it and keeps its id, so a plot showing it keeps
showing it. Use one by name:

- `--participants` and `--stimuli` take selections, names and patterns, mixed.
- `--aois` takes AOI selections, names and patterns. It narrows the table as
  an AOI selection narrows a plot: fixations on the other AOIs count as
  `No_AOI` (or `Outside_Stimulus` off the picture or video), so
  `Any_Fixation` is unchanged.

A selection filters rows; it does not pool. `--aois Faces` with
`selection aois Faces = 'Women faces' 'Children faces'` gives a row for each.
To count AOIs as one, rename them to one name.

```bash
npx gazeplotter set study.gazeplotter --do "selection aois Branding = Logo Slogan" --do "selection participants Experts = P03 P07"
npx gazeplotter run study.gazeplotter --metrics fixationCount --participants Experts --aois Branding
```

Not applied: a selection naming an AOI no stimulus has, and, in `--participants`
or `--stimuli`, a name two selections share (possible in the app).

### Variables

A variable is what is known about the participants beside their recordings, as
in the app's [Participant Library](/docs/workspace/participant-library/#variables):
a name and at most one value per participant. One line gives one value to as
many participants as it names:

```
variable Group control = P01 P02 P05
variable Group dyslexia = P03 'P1*'
variable Age 24 = P01 P03
rename value Group control typical
remove variable Age for P03
```

- The variable is made when it is new. It is numbers when every value is
  one. Words are listed in the order of their lines, numbers by size.
- `NA`, `N/A` and an empty text mean no value and are refused as one:
  `remove variable Age for P03` clears it.
- A variable cannot have the name of a participant selection, nor a selection
  the name of a variable.
- Participants with different values of a variable are not joined by
  `rename participants`: give both the same value first, then rename.
- `inspect` lists `variables`: each with its `type` (`number` or `words`),
  its `values` with how many participants have each, and how many are
  `without` one. Above 20 values it prints the `range` of numbers, or how
  many `different` words, in their place.
- No command reads a table of participants: write a line per value from it,
  or use **Add a table…** in the app. `run` does not use variables; join its
  table to yours by the `Participant` column.

### Metrics

A metric is a sentence: the base metric, what to take, and how its values
are collapsed. Only the id and the base are required. The study stores the
line with every default written out, so a reader can follow it without the
tool.

```
metric <id> = <base> [name=value ...] [of <scope>] [stat <s>] [excluding self-transitions]
                     [window <n>ms|<n>fix [step <n>ms|<n>fix]] [across mean|sum] [label <text>]

metric medianFixation = fixationDuration of any fixation stat median across mean
metric logoDwell = absoluteTime of aoi Logo across sum
metric switches = transitionCount mode=visit no_aoi=keep of total sum excluding self-transitions across sum
metric early = fixationCount of any fixation window 1000ms step 500ms across mean
```

- **`of <scope>`**: what to take, in the words of the app's plots:
  `any fixation` (AOIs ignored), `aoi <name>`, `type <name>`,
  `channel <name>`, `highest aoi` and `lowest aoi` (chosen per participant),
  `from <aoi>`, `to <aoi>`, `from <aoi> to <aoi>`, `self-transitions`, and
  `total sum|mean|max|min` (with `excluding self-transitions`). Without `of`,
  the metric's own shape: a value per AOI, per AOI pair, and so on.
- **`stat mean|median|max|min`**: collapses each participant's values to one
  number, *within* a participant, where the scope gives one (`any fixation`,
  `aoi`, `type`, `channel`).
- **`across mean|sum`**: reduces participants' values to one, *between*
  participants, where the app's plots summarise them (such as
  [Stimulus Comparison](/docs/visualizations/stimulus-comparison/)). The table
  has a row per participant, so `run` never applies it. `across sum` is only
  for what adds up (counts, total durations) and is refused on a duration,
  share, probability or latency. A median fixation duration is thus the mean
  across participants of each participant's median; say so in a Methods
  section.
- **`window <n>ms [step <n>ms]`**: time windows, non-overlapping without
  `step`. The unit is always written: `ms`, or `fix` (fixations) for the
  recurrence metrics.
- **`name=value`**: a parameter of the base metric (`mode=visit`);
  `help metrics <base>` lists them with defaults.
- **`no_aoi=keep|skip_outside|skip`**: [Fixations in no AOI](/docs/metrics#fixations-in-no-aoi)
  of a sequence metric (transitions, returns, scanpath and transition
  similarity, RQA). The default is `keep` for transitions, returns and
  transition similarity, `skip_outside` for Levenshtein and
  Needleman-Wunsch similarity, and `skip` for RQA. `skip_outside` is
  accepted on every study and works as `keep` on a stimulus where
  `Outside_Stimulus` cannot occur. The 1.11 parameters `skip_no_aoi` and
  `include_no_aoi` are refused with the form that replaces them, such as
  `include_no_aoi=true is now written no_aoi=keep`. A study's history is
  rewritten to the new form when the study is read, with the old line kept
  in `typed`; an operation file is not, and stops at the old form.
- **`label <text>`**: the name shown in the app. Default: the id.

Clauses come in any order, each once. A name that is also a keyword goes in
quotes (`of aoi 'stat'`). An AOI is named, never taken by position (`#3` is
refused), since a join or other files can reorder AOIs. A metric of an
existing id is replaced. What the base cannot take is refused with what it
can:

```text
no scope "all" for fixationDuration. Did you mean aoi, any? After of it takes: aoi <aoi>; any fixation. Without of: one value per AOI. help metrics fixationDuration lists them
```

`help metrics <metric>` prints a metric's parameters, scopes (`table: false`
marks a shape the table cannot hold), `stat` values, window unit, allowed
`across`, when it is empty (`emptyWhen`), and a line to copy. `needs` says
what the metric asks of the AOIs on a stimulus: `partition` (no two share a
fixation) or `known-visibility` (when each AOI is visible is known); a
parameter's `whenTrue` says what switching it on adds to that and which
scopes it rules out. The instances `inspect` lists carry the same `needs`.
A parameter with choices lists each as `value`, `label` and `help`. Where a
choice depends on the study, the fact is named in words: `onlyWith` (offered
only there, such as `"a stimulus with a picture or video of known size"`),
`worksAs` (the choice it acts as elsewhere), and `helpWith` or `helpWithout`
(a sentence added where the fact holds or does not).
`help metrics <word>` finds metrics by part of their id or label.

A `metric` line adds to the study's library (the starter library for
recordings, the saved one for a workspace); it does not replace it.

### Classification

A study whose recordings hold gaze samples with visual angle (a
[Tobii Pro Lab project folder](/docs/upload-data/tobii-pro-lab#load-the-project-folder),
or a [Pro Lab TSV](/docs/upload-data/tobii-pro-lab#gaze-samples) with the
per-eye columns) can have its eye movements classified by
[GazePlotter's I-VT or I2MC](/docs/workspace/classification/) instead of the
files' software:

```text
classification = file
classification = ivt [preset=<fixation|attention>] [eye=<left|right|average|strictAverage>] [gap=<ms|off>] [noise=<median|mean>:<samples>|off] [window=<ms>] [threshold=<deg/s>] [merge=<ms>:<deg>|off] [min=<ms|off>]
classification = i2mc [preset=authors] [interpolate=<ms>:<samples>|off] [window=<ms>] [step=<ms>] [downsample=<f,f,...>] [filter=<order>|off] [cutoff=<sd>] [edges=<mad>|off] [merge=<ms>:<deg>|off] [min=<ms>|off]
```

- `ivt` alone is the `fixation` preset, Tobii Pro Lab's default:
  `eye=average gap=off noise=median:3 window=20ms threshold=30 merge=75ms:0.5 min=60ms`.
  `preset=attention` is the same at 100 degrees per second.
- `i2mc` alone is the authors' values (Hessels et al., 2017), which follow
  each recording's rate as the authors' README suggests: above 120 Hz
  `interpolate=100ms:2 window=200ms step=20ms downsample=2,5,10 filter=8 cutoff=2 edges=3 merge=40ms:0.7 min=40ms`;
  at 120 Hz `downsample=2,3,5 filter=7`; below 120 Hz
  `downsample=2,3 filter=off step=0ms`. The history writes it
  `classification = i2mc preset=authors`. I2MC writes fixations only; the
  time between them is Unclassified.
- `preset=` comes first; each value after it replaces its own, and the
  values are then the same at every rate. Times are in
  ms, the threshold in degrees per second, angles in degrees, and `off`
  turns an optional stage off.
- A new setting classifies every recording with gaze samples again before
  anything reads the study; GazePlotter's rows are saved with the study.
  The history keeps the line with every value written out, so it states
  the parameters even when a preset was typed (the I2MC authors' values,
  a rule over rates, stay `preset=authors`).
- `classification = file` reads the eye movements the files' software
  classified.
- Refused, with the reason: values out of range, or a study where the
  method can classify no recording (no gaze samples with visual angle, or
  values the method cannot run at the recordings' rates). Recordings the method cannot classify
  keep their files' eye movements, and `inspect` says so.

```bash
npx gazeplotter set study.gazeplotter --do "classification = ivt preset=attention"
npx gazeplotter set study.gazeplotter --do "classification = i2mc window=250ms min=60ms"
```

`inspect` always prints a `classification` block:

```
"classification": {
  "setting": "classification = ivt eye=average gap=off noise=median:3 window=20ms threshold=30 merge=75ms:0.5 min=60ms",
  "preset": "fixation",
  "recordings": [
    {"participant": "P01", "from": "ivt", "software": "Tobii Pro Lab", "hz": 300, "eyes": "both", "leftFound": 0.9612, "rightFound": 0.9548}
  ],
  "methods": "Eye movements were classified with GazePlotter 2.0.0's implementation of the Tobii I-VT filter (Olsen, 2012) ..."
}
```

- `preset`: the preset the values are (`fixation`, `attention`,
  `authors`), or `custom`; absent for the files.
- `recordings`: per recording, its participant and who classified its eye
  movements (`ivt`, `i2mc`, `file` with its `software`, or `null` for none);
  with gaze samples, its nominal rate, eyes, and the share of samples in
  which each eye was found (`null` for an eye the recording does not hold);
  `lacking`, the capability the method needs that the recording lacks (see
  `capabilities`); `refusal`, why the method could not classify it. Report
  the shares with the methods text.
- `methods`: the paragraph for a Methods section; see
  [Methods text](/docs/workspace/classification#methods-text). The metric
  export's codebook carries the same paragraph, and the table names each
  recording's source in `Classified_By`.
- `note`, when the rows were made by another GazePlotter version: write
  the `classification` line again to classify with this one.

`inspect --classification "<classification>"` compares another
classification with the study's, recording by recording, and changes
nothing: `"i2mc"`, `"ivt preset=attention"`, `"file"`, or the whole line.
It adds `compared` to the block:

```
"compared": {
  "setting": "classification = i2mc preset=authors",
  "recordings": [
    {"participant": "P01", "fixations": [412, 386], "meanDurationMs": [248.1, 266.9], "timeInFixations": [0.8312, 0.8455], "lostAsFixation": [0, 0.4114], "kappa": 0.873}
  ],
  "median": {"fixations": [405, 380], ...},
  "all": {"fixations": [5212, 4930], ...}
}
```

- Each pair is [the study's, the compared one]; `null` where that side did
  not classify the recording, with `lacking` or `refusal` saying why.
- `fixations`, `meanDurationMs`, `timeInFixations` (share of recorded time,
  each recording cut at its stimulus sections): the measures plots and
  metrics move with.
- `kappa`: Cohen's kappa of fixation or not over every recorded sample;
  `null` where it is not defined (every sample in one class). With most
  samples fixation on both sides it swings with small changes: read it
  beside the counts. Given only where both sides lie on the samples' clock
  (GazePlotter's classifications, or a Pro Lab TSV's own fixations).
- `lostAsFixation`: the share of samples with no eye found that each side
  calls fixation, which shows gap interpolation.
- `median` over the recordings both classify; `all` pools them: fixations
  summed, mean duration over every fixation, time over all recorded time,
  kappa from the summed sample tables.

### Screens and placement

`inspect` prints `surfaces`: what gaze was measured on, with the same checks
the app shows in **Prepare**, **Stimuli**. One entry per screen, or for the
real pictures gaze was mapped onto:

```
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

- `state`: `known`; `needed`, AOI hits or positions may be wrong without it;
  `optional`, it adds visual angle; `unknown`, it cannot be known.
- `from`: where a known value comes from (the tracker, the file, typed or
  assumed). `pxPerDegree` is there once the surface has visual angle.
- `operations`: the lines that answer the open checks, with … where a value
  goes. Each reaches exactly the people and stimuli it is about, and holds
  what was typed for them already. Take the values from the paper, the lab's notes or the person, never
  from how the gaze looks: a placement fitted to the gaze decides its own
  AOI hits.

```
screen = 1920 x 1080 px, 53.1 x 29.9 cm, 64 cm
screen of 'Tablet *' = 1280 x 800 px, 21.7 x 13.6 cm, 45 cm
screen for P21 P22 = 1280 x 1024 px, 37.6 x 30.1 cm, 60 cm
screen of 'Wall map' = 118 cm wide, 180 cm
screen of Scene.mp4 = unknown
placement of * = fitted
placement of 'Web map' = unknown
coordinates for P31 = norm
```

- `screen` without `of` is the screen of the recordings: what the tracker
  recorded stays, the line fills in the rest. With `of` it is another screen
  those stimuli were shown on, and replaces what the tracker recorded there.
  Pixels, size and distance come in any order, and each can be left out.
- A picture gaze was mapped onto takes its real width, `... cm wide`, and
  the distance. Its pixels and proportions are known.
- `screen of ... = unknown`: no screen of a known size, as for gaze over the
  video of worn glasses; no visual angle there, and no hits of AOIs drawn on
  a picture placed by the screen's size (`fitted`, `centred`, `stretched`).
- `placement`: `fitted`, `centred`, `top-left`, `stretched`,
  `at <x> <y> <width> <height>` in screen pixels, or `unknown` for a picture
  that moved or that nobody can place; hits of AOIs drawn on it are then
  missing, not zero. `fitted`, `centred` and `stretched` need the screen's
  size in px: until `screen` gives it, the picture has no place and those
  hits are missing too.
- `coordinates` is a fact of a recording: `for` names people, and `of`
  stimuli tells one person's recordings apart. A choice the values rule out
  is refused, with whom it does fit. `help operations` lists the words.

### Capabilities

What the data must have before a plot, metric or export can use it, per
recording or per trial: `eyeMovements`, `gazePositions`, `events`,
`gazeSamples`, `visualAngle`, `stimulusSize`. `help capabilities` prints
each with its meaning and the way to get it, from the same registry the app
reads; the ways to get `gazeSamples` and `visualAngle` name the export
formats that bring them. `inspect` prints the study's document:

```
"capabilities": {
  "of": {"participants": 24, "stimuli": 4, "recordings": 24, "trials": 96, "notRecorded": 0, "withoutFixation": 2},
  "keys": [
    {"key": "visualAngle", "scope": "trial", "meaning": "...", "remedy": "Import the recordings again from ...", "trials": 88, "recordings": 22, "lacking": ["P15", "P16"]}
  ]
}
```

- `of`: the totals; `notRecorded`, participant and stimulus pairs no
  recording holds; `withoutFixation`, trials held with no fixation.
- `keys`: per capability, how many trials and recordings have it, and
  `lacking`, who lacks it (recordings by name; for a trial key, the
  stimuli where some trial lacks it). `remedy` is given only when it can
  work for this study.
- The classification block's `lacking` names one of these keys.

### Where operations come from

- **The app**: **Export** > **Edit log** writes the lines for the
  workspace as it stands. The first line names the version, so a line from a
  newer version is reported as needing an update. A name in the file that is
  shown under two names, as after combining workspaces where `map.png` was
  *Pre* and *Post*, gets no rename line, since a line could not tell the two
  apart; a `#` line says so.
- **Another study**: `--do other.gazeplotter` replays its analysis onto this
  study's recordings. The history names it, with its SHA-256.
- **A Metric Data export**: the ZIP with the
  [codebook](/docs/export/metric-data/#sidecar-codebook) enabled holds them
  beside the codebook.
- **A study's history**: `inspect` shows every call's operations, `do` in
  full form and `typed` as typed where that differs.

### When a line cannot be applied

Nothing is skipped silently and nothing is guessed. If any line cannot be
applied (a name that matches nothing, a line that is not an operation, an
unknown metric, parameter, value or scope), nothing is written: each is
listed on stderr with the reason, and the command exits with code 2. Later
lines still run, so every failure is listed at once. `--lenient` goes on
without the failed lines and lists them as warnings.

### Checking a change first

`plan` takes the same `--do` lines as `set` and writes nothing. For each
line it says what it would do, or why it cannot, and for an AOI change the
fixations each AOI would gain and lose, and on which stimuli:

```bash
npx gazeplotter plan study.gazeplotter --do "rename aois Logo Brand"
```

A rename alone moves no fixation. A join lists the gains of the AOI that
stays and the losses of the one joined into it. Lines apply in order, so each
is checked on the study the lines before it make. A line that cannot be
applied exits with code 2, as in `set`.

### What operations do not contain

Everything upstream of GazePlotter: the vendor's fixation classification,
AOI geometry, sampling rate, coordinate space, and the vendor's export
settings. State those separately in a Methods section. GazePlotter's own
classification is the exception: its `classification` line holds every
value, and `inspect` prints the methods paragraph. A plot's own AOI, event and
eye-movement selections are plot settings; a table covers every AOI, with
`No_AOI` and `Any_Fixation`, unless `--aois` narrows it.

## Command line

Pin the version you cite:

```bash
npx gazeplotter@2.0.0 set study.gazeplotter recordings/*.tsv
npx gazeplotter@2.0.0 inspect study.gazeplotter
npx gazeplotter@2.0.0 run study.gazeplotter --metrics scalar --out metrics.csv
```

| Command | Output |
| --- | --- |
| `set <study> [files...]` | Makes the study from recordings and their CSV event files, or changes it in place. The only command that reads recordings or writes. `--do` applies operations. A study made in the app keeps its plots and media. Every call is logged in the study. Prints a short overview when it makes the study |
| `plan <study>` | What `set --do` would do, as JSON, writing nothing: per line what it does or why not, and for an AOI change the fixations each AOI gains and loses |
| `inspect <study>` | The study as JSON: participants, stimuli, AOIs, event channels, who is `missing` on each stimulus (no fixation there), `outside` on each stimulus where `Outside_Stimulus` can occur, selections, the participants' [`variables`](#variables), the metric instances to name in `--metrics`, the design, the `history`, the [`classification` block](#classification) with each recording's valid samples, the [`surfaces`](#screens-and-placement) gaze was measured on with their checks, and the source record |
| `run <study>` | The metrics table as CSV, to stdout or `--out` |
| `plot <study>` | One plot as a figure, from a [plot line](#plots): drawn by the same engine as the app, on a white page with a margin. An SVG, whose marks stay shapes and whose text is outlines, or a PNG |
| `help` | Commands and options, in short |
| `help metrics` | Every base metric, one line each: id, unit, shape, description |
| `help metrics <word...>` | Those metrics in full |
| `help operations [verb]` | The grammar of `--do`, with examples |
| `help capabilities` | What the data must have for a plot, metric or export, and the way to get each: see [Capabilities](#capabilities) |
| `<command> --help` | What that command takes, with a line to copy |

An unknown command or option is an error that names the nearest one.
`--out` never overwrites a file the run reads.

**Files** are eye-tracker exports in any [supported format](/docs/upload-data/)
with their CSV event files, or `.gazeplotter` workspaces (several
[combine into one](/docs/export/workspace#combining-workspaces)), not both
kinds in one call. A folder is read whole when it is a Tobii Pro Lab project
folder (its `tobii.project` at the top) or an SMI BeGaze experiment folder
(its `experiment.sql` at the top), with its pictures, videos and AOIs; any
other folder is read as the files in it, at any depth. A Pro Lab project is
classified with I-VT, with the project's gaze filter, before `set` writes
the study.
A `*` in a file name is expanded where the shell does not
(PowerShell, cmd). Files of one call that hold the same participant on the
same stimulus are joined into one trial, as in the app; a warning names the
cells and files, and flags rows that overlap in time without being identical
(two sessions?).

### Adding recordings

`set study.gazeplotter wave2/*.tsv` adds recordings to an existing study.
They are matched by their names in the file, so the study's renames,
selections, design, metrics, plots and media apply to them; the output lists
new participants and stimuli and AOI names no rename covers yet. A study whose
participants or stimuli are joined takes them too (earlier versions refused
it). The
added recordings are kept as a read of their own, after the study's earlier
reads (see [What was read](#what-was-read)). Refused: a participant already
in the study on a stimulus, or another file format than the study's. The history records `before`, the study's SHA-256 before the
change. Copy the file first to keep the earlier study.

### Choosing metrics

A table metric is a configured instance: a base metric, its parameters and a
scope. Two instances of one base can differ entirely, so `run` needs
`--metrics`:

- **Names**: instance ids, then instance labels (`inspect` lists them), then
  starter instance ids, then base metric ids (`help metrics`), computed in
  their default form.
- **`all`**: every instance in the library, except windowed ones, which
  would outnumber the rest of the table; they are named on stderr and in the
  run record's `leftOut`, and can be asked for by name.
- **`scalar`**: the instances that give one number per recording. With
  `--format wide`, a recording table with a column per metric. The starter
  library has such a form of most metrics: the `-any` instances, the
  `-total` transition and return counts, RQA, and `trialDuration`, the
  denominator for rates per second.

For any other form (one AOI, a median, a count of switches), add an instance
with a `metric` operation.

### Reading the table

- Whole numbers are written whole, others to 7 significant digits, never in
  exponent form (see [Number Format](/docs/export/metric-data/#number-format)).
- Per-AOI metrics have a row per AOI, plus `No_AOI` and `Outside_Stimulus`
  ([fixations in no AOI](/docs/workspace/aoi-library#no-aoi-outside-the-stimulus-and-no-gaze-position)
  on and off the picture or video; `Outside_Stimulus` only on a stimulus
  where it can occur, which `inspect` marks `outside`) and `Any_Fixation`
  (all fixations, for metrics with a whole-stimulus value). Leave these out
  before summing over AOIs. Before 2.0, `Outside_Stimulus` fixations counted
  in `No_AOI`. Transition matrices have the `No_AOI` and `Outside_Stimulus`
  rows and columns that `no_aoi` keeps, counted in matrix summaries.
- A participant with no fixation on a stimulus has no rows for it, so a zero
  is a measured zero.
- A metric has no rows on a stimulus where the AOIs refuse it: a transition,
  scanpath or AOI recurrence metric where two AOIs share fixations, and
  Visible time or Time to first fixation from when the AOI is visible where
  an AOI's visibility is not known (an AOI counted by the marks in your
  file, on a video). `run` warns for each (`warning: <metric> on <stimulus>: not
  computed, <reason>`). See
  [Metrics that are not computed](/docs/metrics#metrics-that-are-not-computed).
- An empty value is undefined, such as the duration of a first fixation on an
  AOI never fixated; `help metrics <metric>` (`emptyWhen`) and the codebook
  (`Empty_When`) say when. A windowed metric has no rows for a recording
  shorter than one window.
- `Participant_ID` depends on file order; join tables on `Participant`.
- Columns: `Participant_ID`, `Participant`, `Stimulus`, the design factors,
  `Time_Range` with `--during`, the `Occurrence` columns with
  `--rows occurrence`, `Classified_By` (who classified the recording's eye
  movements: `Tobii Pro Lab`, `GazePlotter I-VT`, `GazePlotter I2MC`), then only those the metrics need (`Window_Start`, `Window_End`, `AOI`,
  `From_AOI`, `To_AOI`, `Participant_B`), then `Metric`, `Unit`, `Value`. The
  wide layout has a row per recording and a column per metric and cell
  (`<metric>_<AOI>`, `<metric>_<AOI>_to_<AOI>`, `<metric>_<participant>`),
  spaces as `_`.
- A transition matrix has a row for every AOI pair; with many AOIs, join
  them first or use `of total ...`.

### Time range

`--start` and `--end` are milliseconds from the start of each stimulus
recording (an `--end` under 100 warns, as it reads like seconds). Either can
name an event with an optional shift: `--start "Task start+200" --end "Response"`
runs from each recording's first *Task start* plus 200 ms to the first *Response*
after it. `#2` or `#last` picks another occurrence and `:end` the end of one
with a duration: `--start "GIS visible" --end "GIS visible:end"`. An AOI
hidden for part of some participant's video is named as the codebook names
it: `--start "Menu shown" --end "Menu shown:end"` runs while the menu was first on
each participant's screen (an event of that exact name wins). A recording
without the event has no rows; the run says how many, and the run record
lists them as `noTimeRange`.

`--during "Task 3"` is the time range during a lasting event (an event with
a duration, such as a pair of start and end markers made into one), over
every occurrence of it in each recording: the occurrences are joined where they
overlap, and the time between them is left out. `"Task 3#2"` and
`"Task 3#last"` take one occurrence; `#every` on `--start` takes every one of
any start event (`--start "Task start#every" --end "Response"`). Over every
occurrence, durations and counts are summed, shares and rates divide by the
time the occurrences cover, visits, transitions and recurrences do not
continue from one occurrence into the next, and latencies and first
fixations come from the first occurrence only. A scanpath similarity metric
compares one stretch of gaze per participant, so it has no value over every
occurrence (`warning: ... not computed`); take one with `#1`. `--during` is
repeatable: each event gets its own rows, named in a `Time_Range` column,
and the note counts each recording once per range. A recording without the
event has no range there, and the note says it, with the range in the pane's
words: `note: 29 of 30 recordings (During every Task 5; 1 left out: no Task
5)`. A range that starts before a recording (a negative shift) is kept from
time 0. `inspect` lists each stimulus's
lasting events, with how many participants have each when not all, and the
markers pairing skipped. `--during` with `--start` or `--end` is an error
naming the other.

`--rows occurrence` writes a row per occurrence of the range's start event,
numbered by onset before any join, with its `Occurrence`, `Occurrence_Start`
and `Occurrence_End` (ms): row 2 is exactly `--during "Task 3#2"`. Where
occurrences overlap, the overlap counts in each row, so the rows can sum to
more than the recording.

### Options

`set`:

| Option | Meaning |
| --- | --- |
| `--do <operation, file, study or ->` | Operations: one line, a file of lines, a study whose analysis is replayed, or `-` for lines piped in. Repeatable, applied in order |
| `--prompt <id=answer>` | Answers a format's question. See [Format questions](#format-questions) |
| `--lenient` | Go on without what could not be applied (each listed), exit 0 |

`run`:

| Option | Meaning |
| --- | --- |
| `--metrics <ids>`, `all` or `scalar` | Required. Comma-separated ids, labels or base metric ids. A label shared by several instances is refused; use the id |
| `--participants <names>` | Names, selections, or `*` patterns, comma-separated. A selection wins over a participant of the same name. Default: all |
| `--stimuli <names>` | The same for stimuli |
| `--aois <names>` | AOI selections, names or patterns; other AOIs count as `No_AOI`. Default: all |
| `--hide-no-aoi` | Leave out `No_AOI` and `Outside_Stimulus` rows and columns; no other value changes, as a plot's **AOIs only** |
| `--format long` or `wide` | Table layout. Default: long |
| `--start`, `--end` | [Time range](#time-range) in ms, or an event with a shift; `#every` on `--start` takes every occurrence |
| `--during <event>` | [Time range](#time-range) during a lasting event, every occurrence or `#n`, `#last`; repeatable. Not with `--start` or `--end` |
| `--rows recording` or `occurrence` | One row per recording (default), or per occurrence of the range's start event |
| `--codebook` | Also write the codebook. Needs `--out` |
| `--decimal ,` | Decimal comma, `;` between columns, and a byte-order mark, as Excel expects in comma-decimal locales |
| `--out <file.csv>` | Write to that file (its folder is made) and `<stem>.run.json` beside it |
| `--lenient` | Go on without what could not be applied, exit 0; an empty table still exits 2 |

### Plots

A plot is defined by a line, in the shape of a metric line:
`plot [<name> =] <type> [key=value ...]`. `help plots` lists the types and
`help plots <type>` prints what one takes, with its values and a line to copy.

```bash
npx gazeplotter plot study.gazeplotter \
  --do "plot Readers = scarf stimuli='Map A' participants='Caption readers' timeline=relative" \
  --out readers.svg
```

The keys are words `run` already knows, and the values are names the study
has, never ids: `stimuli` (one, for a plot of one stimulus), `participants`
and `aois` (the name of a [selection](#selections)), `start`, `end` and
`during` (the [time range](#time-range)), `metrics`, and the type's own
settings, such as `timeline` or `hideNoAoi`. A key is matched without case,
hyphens or underscores: `hide-no-aoi`, `hideNoAoi` and `Hide_No_AOI` are one.
A value that is not a choice, a name the study lacks or a key the type does not
take is refused, with what is near and what is taken, and nothing is drawn.

`--do` takes one line, a file of lines or `-`, as for `set`. Other lines in it
(`selection`, `rename`, a `metric`) change the study in memory first, so one
file is a whole recipe, and the study stays as it is: a plot is drawn, not
stored in it, and `set` refuses a plot line. A line without a name is named by
its type (`scarf`, then `scarf 2`). A figure is one plot: where the lines define
several, `--plot <name>` picks one.

| Option | Meaning |
| --- | --- |
| `--do <line, file or ->` | The plot lines, and any lines that change the study first |
| `--plot <name>` | Which plot, when the lines define several |
| `--out <file.svg, file.png or ->` | Required. Write to that file (its folder is made). The extension says which: `.svg`, `.png`, and a name without one gets `.svg`. `-` prints the SVG, which is large: an agent should write a file instead |
| `--dpi <n>` | A PNG's resolution, 72 or more. Default: 96. An SVG has no resolution and ignores it |

The page is the plot at its default size with a 20 px white margin, the same as
**Export figures** gives. The picture or video of a stimulus is not drawn, only
the data over it, and a note says so.

### Format questions

Some formats need a decision before reading; the app asks in a dialog,
headlessly `--prompt` answers it with a word, then any parameters after a
space, separated by `;`. A Tobii export with an Event column asks
`tobii-stimuli` (`media`, `web`), and an SMI BeGaze export with events of
both eyes asks `begaze-eye` (`left`, `right`): `--prompt tobii-stimuli=media`,
`--prompt begaze-eye=right`. The answer is kept in the study. See
[Tobii Pro Lab](/docs/upload-data/tobii-pro-lab/#stimulus-parsing) and
[SMI BeGaze](/docs/upload-data/smi-begaze/#both-eyes).

### Conditions from names

If stimuli are named after their conditions (`Map_easy`, `Map_hard`,
`Text_easy`), `design` turns the name into columns. Write one name as a
pattern, with each varying part in `{braces}`:

```sh
gazeplotter set study.gazeplotter --do "design stimuli = {task}_{difficulty}"
gazeplotter run study.gazeplotter --metrics scalar --out recordings.csv
```

`Map_easy` gives `task = Map`, `difficulty = easy`, in columns after
`Stimulus` in both layouts. The design is stored in the study.

- Text outside the braces must match exactly, case included, over the whole
  name. A part takes one or more characters, and two parts need text between
  them.
- A factor name is letters, digits and `_`, starts with a letter, is used
  once, and is not a table column (`Stimulus`, `AOI`, `Value`, ...).
- A name that does not fit, or fits more than one way, is refused
  (`--lenient`: empty cells). `Map_easy_2` fits `{task}_{difficulty}` two
  ways; write `{task}_{difficulty}_{trial}`.
- Names are read after renames.
- A note lists each factor's levels and how many combinations the stimuli
  fill, so an incomplete design shows before analysis.

### What was read

`set` stores the record Import shows, one per read the study was made from,
oldest first: the original export, recordings added later, and each
workspace combined into it. Each holds the files read with their sizes, parse
date and duration, version and parse settings, so a study made on the command
line shows it in the app, plus `bytesRead` and the read's warnings. A Pro Lab
or BeGaze folder lists the files it read, by their paths in the folder
(`BEGAZE_URBANPLANNER/...`); videos, pictures and webcam recordings beside
them are not read and not listed. `inspect` prints the block first, always
with the same keys:

```
"source": {
  "reads": [
    {
      "files": ["DP-2024 export.tsv: 8401636338 bytes"],
      "sha256": ["79f7f7fe..."],
      "read": {"bytes": 8401636338, "of": 8401636338, "complete": true, "format": "tobii-with-event", "encoding": "utf-8"},
      "parsed": {"at": "2026-11-30T22:38:33.334Z", "ms": 10571, "by": "gazeplotter-cli/2.0.0 node/22.19.0 win32"},
      "warnings": ["109 event(s) occurred outside any stimulus and were dropped"]
    }
  ],
  "excluded": {"trialsWithoutFixation": 305, "malformedTrials": 0},
  "overlaps": ["On Shelf 3, Logo and Price share 6 fixations."]
}
```

`overlaps` names each stimulus where AOIs share fixations, worked out from
the current AOIs; it is not stored.

A read that stopped short of the files' size (`"complete": false`) is refused
and nothing is written; `--lenient` writes the study and keeps the
difference in the record. An intact folder reads complete.

### Run record

`<stem>.run.json` lists the study and the files read from the recordings,
each with its SHA-256 (a folder's files one by one, never the videos beside
them), the
participants and stimuli, each metric as its full line with every default
written out, the instances left out (`leftOut`), the time ranges (`ranges`,
and in words `timeRange`), the rows (`rowsPer`), the layout,
the row count, the trials with no fixation (`noFixation`), each metric and
stimulus the AOIs refuse, with the reason (`notComputed`), what `--lenient`
skipped (`notApplied`), and the arguments that repeat the run (`rerun`).
Attach it to the table.

### Messages and exit codes

Messages go to stderr. A `warning:` does not change the exit code (an import
warning, a metric naming an AOI only some stimuli have). A `note:` points to
a next step. Everything wrong with a request is listed at once.

| Code | Meaning |
| --- | --- |
| 0 | Done |
| 1 | An error: a file cannot be read or parsed; a command or option is unknown, repeated or invalid; no metrics chosen |
| 2 | Nothing written, because something could not be applied (each listed), or the table has no rows |

### From R or Python

On Windows the executable is `npx.cmd`.

```r
status <- system2("npx", c("gazeplotter@2.0.0", "run", "study.gazeplotter", "--metrics", "scalar", "--out", "metrics.csv"))
stopifnot(status == 0)
metrics <- read.csv("metrics.csv")
```

```python
import subprocess, pandas as pd
subprocess.run(["npx", "gazeplotter@2.0.0", "run", "study.gazeplotter", "--metrics", "scalar", "--out", "metrics.csv"], check=True)
metrics = pd.read_csv("metrics.csv")
```

## Not headless

Pictures and videos are attached to stimuli in the app; those a study already
holds stay in it, and count for AOIs drawn on them. Legacy XML and JSON event
files are mapped in the app's dialog; CSV event files work headlessly.
