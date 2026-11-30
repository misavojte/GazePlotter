# Headless GazePlotter

The analysis engine runs without the workspace, on the command line. It is
the same code the app runs, so the values in a table computed headlessly
equal those of the app's [Metric Data export](/docs/export/metric-data/) for
the same settings. Two things differ in the table. The command line leaves
out the rows of a participant on a stimulus they have no fixation on, which
the app's export fills with zeros. And its `Metric` column holds the name a
metric was asked by or its id, where the app's holds the label.

There are two ways to work, and they mix:

- Configure a study once in the app (rename AOIs, merge participants, save
  selections, build the metric library), export its **Analysis**, and replay
  it on every further recording from a script or a pipeline.
- Without the app: ask for metrics by name, and write a short Analysis by
  hand for whatever goes beyond the defaults. The command line tells you what
  the study contains (`inspect`), what can be computed (`catalog`), and what
  of your request it could not apply, with the reason.

## Quick start

```bash
npx gazeplotter set rec.tsv --out study.gazeplotter   # the only step that reads recordings
npx gazeplotter inspect study.gazeplotter                # participants, stimuli, AOIs, events
npx gazeplotter catalog study.gazeplotter                # metrics it can feed, and the instances to name
npx gazeplotter run study.gazeplotter --metrics absoluteTime,fixationCount --stimuli "Map *" --out metrics.csv
```

## The Analysis

An Analysis is everything a workspace adds to raw recordings to turn them
into a study's analysis, keyed by displayed name so it carries over to other
recordings of the same study. It is a JSON file. In a Methods section, call
it the analysis specification.

| Field | What it holds |
| --- | --- |
| `gazeplotter`, `schema` | The version that wrote it and the schema version (currently 1); a hand-written Analysis may leave both out |
| `design` | What names say: `{"stimulus": "{task}_{difficulty}"}` reads conditions out of stimulus names. See [Conditions from names](#conditions-from-names) |
| `renames` | Source name to displayed name, for stimuli, participants, eye-movement types, and per stimulus for AOIs and event channels |
| `selections` | Named selections and their members, for every library |
| `noAoi` | The name and colour of the No AOI treatment, as shown in the app: `displayedName` and `color` |
| `metrics` | The metric library: every instance with its parameters, projection, window, and label |

Every field is optional, so an Analysis written by hand states
only what it changes. This one groups AOIs, saves a group of participants,
and defines one metric:

```json
{
  "schema": 1,
  "renames": {
    "aois": {
      "*": [{ "from": "Logo *", "to": "Logo" }],
      "Scene": [{ "from": "AOI 2", "to": "Text" }]
    }
  },
  "selections": {
    "participants": [{ "name": "Experts", "members": ["P03", "P07"] }]
  },
  "metrics": [
    { "id": "switches", "baseId": "transitionCount",
      "params": { "mode": "visit" },
      "projection": { "kind": "matrix-aggregate", "reducer": "sum", "exclude": "diagonal" } }
  ]
}
```

### Renaming and grouping

A rename gives a source name (`from`, the name in the file, which is not
the name `inspect` shows once a workspace has renamed it) the name the analysis uses (`to`).
**AOIs that share a name are one AOI**, in every metric, so renaming several
AOIs to one name groups them; this is the app's *Merge* in the
[AOI Library](/docs/workspace/aoi-library/). AOI and event-channel renames
are listed per stimulus. In a `from` and in a stimulus key, `*` matches any
run of characters: `"Logo *"` covers `Logo left` and `Logo right`, the key
`*` is every stimulus, and `Map *` is every stimulus so named. What is named
in full has the last word: a `from` that is exactly a source name means that
name, even with a `*` in it, a rename that names its AOI wins over a pattern
that also covers it, and the list of a stimulus named in full is applied
after the lists of patterns (`*` first; of two patterns, the later one in
the file wins). A stimulus key is the name the analysis uses, so after a
stimulus rename it is the new name.

Stimuli and participants follow the same rule as in the app: those of one
name are one. A participant recorded in two files is joined by one rename,
`{"from": "P01_b", "to": "P01"}`; the first in display order takes the
others in (its id is the one in `Participant_ID`). Their AOI renames stay
apart: one of several stimuli sharing a name is keyed by its name in the
file (written `file:<name>` where a stimulus is shown under that very
name). A list under the shared name covers all that share it, and a list
under a name in the file is applied after it. Those of one name that record
together (two participants on the same stimulus, or one participant on two
of the stimuli) are not joined: one name joins what was split across files,
never repeated sessions. It is reported, and they keep the names they had.
Two that share a name in the files as they come are left as they are, and a
third cannot join them by that name. In a workspace, one that is already
merged into another cannot be renamed apart from it: that is reported;
take it apart in the app.

Also not applied: an AOI renamed to `No_AOI` or `Any_Fixation`, a name
renamed twice, and a selection naming an AOI no stimulus has. Two selections
may share a name, as in the app; asking for that name in `--participants` or
`--stimuli` is then not applied. An Analysis from before 1.11 may hold a
`merges` list. An empty one is ignored; any other is reported and nothing is
computed, because those files did not rename what they merged: rename each
one to be merged to the name of the one it joins, and delete the list.

### Metrics

Each entry of `metrics` is an instance of a base metric: `baseId`, and
optionally `params`, a `projection`, an `id`, and a `label`. Left-out
parameters take their defaults, a left-out projection is the metric's
natural shape, the id defaults to the base id, and the label to the id. The
app also writes `reduction` (`mean` or `sum`), which its plots use and the
table does not. `catalog <metric>` prints what a metric accepts:

```bash
npx gazeplotter catalog fixationDuration
```

It lists the parameters with their defaults and allowed values, every
projection written out with what it gives (one value per AOI, one AOI, all
fixations together, a matrix summary), the values `statistic` takes where a
projection has one, whether it can be cut into windows (as a `windowed`
projection whose `inner` is one of the others) and what a window is counted
in (milliseconds, or fixations for the recurrence metrics), and an
`example` entry to copy. A projection marked `"table": false` gives a shape
the metrics table cannot hold. `catalog <word>` also finds metrics by a part
of their id or label.

`metrics` is the library `--metrics all` and a run without `--metrics`
compute. By id, `--metrics` still reaches the starter instances and the base
metrics. A field that is left out keeps what the dataset has: without
`metrics` its library (the starter library for recordings, the saved one for
a workspace), without `selections` the saved selections.

### Where an Analysis comes from

- **Export** then **Analysis (JSON)** in the app.
- The ZIP of a [Metric Data export](/docs/export/metric-data/#sidecar-codebook) with the codebook enabled, beside the codebook.
- A study: `set new.tsv --analysis study.gazeplotter --out new.gazeplotter` replays its Analysis (renames, selections, metrics, design) onto new recordings. `set study.gazeplotter --analysis ... --out study.gazeplotter` changes a study.

Replaying an Analysis renames by source name, joins what the renames gave
one name, selects by displayed name, then installs the metric library through the same
constructor the app uses. Nothing is skipped silently and nothing is
guessed. If anything cannot be applied, nothing is computed: each item is
listed on stderr with the reason, and the run exits with code 2. That covers
a name that matches nothing, a field the schema does not have, and a metric
with an unknown base, parameter, value, or projection, or a projection the
metric does not support. `--lenient` goes on without those items and lists
them as a warning. A value of the wrong type (a list where an object
belongs, an empty name) is an error that names its place in the file; all
of them are listed at once. The file may be UTF-8 or UTF-16. A merge joins one
entity that was split across files; a merge whose members record on the same
stimulus is refused, as it is in the app, because pooling repeated sessions
would be a different analysis. It is listed with the rest.

### What the Analysis does not contain

Everything upstream of GazePlotter: fixation classification, AOI geometry,
sampling rate, coordinate space, and the vendor's export settings. A Methods
section states those separately. AOI, event, and eye-movement selections are
plot settings; the metrics table always ranges over every AOI, with
`No_AOI` and `Any_Fixation`, as the app's export does.

## Command line

Requires Node 20 or later. Pin the version you cite:

```bash
npx gazeplotter@1.11.0 set recordings/*.tsv --out study.gazeplotter
npx gazeplotter@1.11.0 inspect study.gazeplotter
npx gazeplotter@1.11.0 run study.gazeplotter --metrics scalar --out metrics.csv
```

| Command | Output |
| --- | --- |
| `set <files...>` | The only command that reads recordings. It parses them once into a `.gazeplotter` file (`--out`, required): the study the others read, which also opens in the app. It takes the recordings with their event files, or a study to change, in place if `--out` is that study: look with `inspect`, then set the design or renames. `--analysis`, `--design` and `--prompt` apply there. Every call is logged in the study (when, version, inputs, options as given, the design before and after, the counts an Analysis applied), and `inspect` shows that history: an audit trail that can be replayed on the recordings |
| `inspect <study>` | What the study contains, as JSON: participants, stimuli, AOIs and event channels (once, when every stimulus has the same), the participants `missing` on a stimulus (no fixation there) and its time span, selections |
| `run <study>` | The metrics table as CSV, to stdout or to `--out` |
| `catalog` | Every base metric in the library, a line each: id, unit, shape, description |
| `catalog <study>` | The same for the metrics the study can feed (the rest are named), then the metric instances in it with their ids: what `--metrics` takes |
| `catalog <metric...>` | Those metrics in full, by id or by a word of the id or label: parameters with defaults and allowed values, projections, and an entry to copy into an Analysis |

`gazeplotter --help` prints all of this in short, with an example Analysis;
`--version` prints the version. An option a command does not read is an
error, as is an unknown command or option; the message names the nearest
one when one is near. `--out` never overwrites a file the run reads.

Files are eye-tracker exports in any [supported format](/docs/upload-data/)
with their CSV event files, or `.gazeplotter` workspaces; several workspaces
[combine into one](/docs/export/workspace#combining-workspaces), and so do
several recordings, but not the two kinds together. A `*` in a file name is
expanded by the command itself where the shell does not (PowerShell, cmd).
PowerShell also strips the double quotes from inline JSON and splits it at a
space: there, pass the Analysis as a file. A saved
workspace opens with its merges applied, as in the app.

A metric in the table is a configured instance: a base metric from the
library, its parameter values, and a projection that picks the output shape
(per AOI, one AOI, a summary, a window). Two instances of one base can
differ entirely, so `run` never assumes which ones you want. Name them
with `--metrics`, take every instance with `--metrics all`, or pass an
Analysis that lists them. `all` leaves out the windowed instances (time
series), as the app's export does when it opens: a row per window, they
would outnumber the rest of the table many times over. It names them on
stderr and in the run record's `leftOut`; name them in `--metrics` to
compute them. An Analysis that lists them computes them. `--metrics scalar`
takes only the instances that give one number per trial (participant and
stimulus): with `--format wide`, a trial table with a column per metric and
no ids to look up. The starter library has such a form of most metrics: the
`-any` instances (the whole stimulus), the totals of the transition and
return matrices (`-total`), RQA, and `trialDuration`, the denominator for a
rate per second. `--metrics` takes, in this order of precedence,
the ids and then the labels of the dataset's instances (`inspect` lists
them; a fresh recording carries the app's starter library), the ids of the
starter instances, and base metric ids (`catalog` lists them), which are
computed in their default form, often one value per AOI; a metric whose
default is one value per eye-movement type or event channel does not fit
the table that way. For any other form (one number per trial, a median, one
AOI, a count of switches), write the instance into an Analysis.

Reading the table:

- Per-AOI metrics have one row per AOI plus `No_AOI` for fixations outside
  every AOI, and `Any_Fixation` for all fixations together where the metric has
  a whole-stimulus value (counts, durations, latencies; not *Was fixated* or
  *Relative dwell time*). Leave them out before summing over AOIs. Transition matrices have a `No_AOI` row and
  column, and a matrix summary counts those cells too.
- A participant with no fixation on a stimulus was not recorded there and
  has no rows for it, for any metric, event metrics included. A zero in the
  table is therefore a measured zero. `inspect` lists who is `missing` on
  each stimulus.
- A value is empty where it is undefined, such as the duration of a first
  fixation on an AOI that was never fixated. `catalog <metric>` says when
  for each metric (`emptyWhen`), and so does the codebook (`Empty_When`):
  RQA, for one, is empty on a sequence of fewer than 2 fixations. A metric
  that is never empty counts what was not observed as 0. A windowed metric
  has no rows for a trial shorter than one window.
- The `Metric` column holds the name you asked by in `--metrics`. With `all`
  or an Analysis it holds the instance id, because labels repeat across
  instances. The command line does not print labels.
- `Participant_ID`, `Participant`, and `Stimulus` come first, then only the
  columns the chosen metrics need (`Window_Start` and `Window_End`, `AOI`,
  `From_AOI` and `To_AOI`, `Participant_B`), then `Metric`, `Unit`, `Value`.
  The wide layout has one row per participant and stimulus and a column per
  metric and cell: `<metric>`, `<metric>_<AOI>`, `<metric>_<AOI>_to_<AOI>`,
  or `<metric>_<participant>`, with spaces as `_`.
- `--start` and `--end` are milliseconds from the start of each stimulus
  recording; an `--end` under 100 gets a warning, since it reads like seconds.
  Either may instead name an event channel, with an optional offset in
  milliseconds: `--start "Task start+200" --end "Response"` counts each trial
  from its own first *Task start* plus 200 ms to the first *Response* after
  that. `#2` or `#last` picks another occurrence, `:end` the end of one with a
  duration: `--start "GIS visible" --end "GIS visible:end"` is exactly while
  it was visible, `--start "Question#2"` the second question. The start counts
  occurrences from time 0, the end only those after the start. The run record
  gives the time range in words (`timeRange`), as the codebook does. An
  event name the files do not have is refused with the nearest names, or,
  without event data, with a pointer to adding the event files to the same
  command. A trial without the event has no time range and no rows; the run
  says how many, and the run record lists them as `noTimeRange`. (Not to be
  mixed up with the time windows of a windowed metric, `Window_Start` and
  `Window_End`.)
- A transition matrix has a row for every pair of AOIs. With many AOIs,
  group them first or ask for a summary projection.

Options for `set`:

| Option | Meaning |
| --- | --- |
| `--out <study.gazeplotter>` | The study to write (required). It never overwrites a file the command reads |
| `--analysis <file>` | An Analysis: a JSON file, the JSON itself (inline, for a one-off), or a study or workspace whose Analysis is replayed first. `schema` may be left out |
| `--design stimulus=<pattern>` | Conditions written into stimulus names, a column each after `Stimulus` in every table: `stimulus={task}_{difficulty}` reads `Map_easy` as task `Map`, difficulty `easy`. The same as `design` in an Analysis; the flag wins. Stored in the study. See [Conditions from names](#conditions-from-names) |
| `--prompt <id=value>` | Answer a format prompt. Tobii exports with an Event column ask `tobii-parsing-input`; see below |
| `--lenient` | Go on without what could not be applied, and exit 0 |

Options for `run`:

| Option | Meaning |
| --- | --- |
| `--metrics <ids>` or `all` | The metrics to compute, comma-separated: instance ids or labels, or base metric ids. `all` is every instance the layout can hold. Required. A label shared by several instances cannot be applied; use the id |
| `--participants <names>` | Comma-separated: participant names, saved selections, or patterns where `*` matches any characters (`P0*`). A selection comes before a participant of the same name. Default: all |
| `--stimuli <names>` | The same for stimuli. Default: all |
| `--per participant` or `selection` | One row per participant and stimulus, or one per item of `--participants` and stimulus. See [Summaries across participants](#summaries-across-participants). Default: participant |
| `--format long` or `wide` | Table layout, as in the app. Default: long |
| `--start`, `--end` (ms, or event+ms) | Time range in milliseconds of recording time, or from an event's first onset in each trial (`"Task start+200"`). Omitting `--end` means the recording end; `--start` alone is allowed |
| `--codebook` | Also write the codebook beside the table. Needs `--out` |
| `--decimal ,` | Decimal comma instead of point |
| `--out <file.csv>` | Write to that file (a name, not a folder); `<stem>.run.json` records the run |
| `--lenient` | Go on without what could not be applied, and exit 0 (also for an empty table) |

### Conditions from names

If your stimuli are named after their conditions (`Map_easy`, `Map_hard`, `Text_easy`), `--design` (with `set`) turns the
name into columns. Write one name as a pattern, with each part that changes in `{braces}`:

```sh
gazeplotter set rec.tsv --design "stimulus={task}_{difficulty}" --out study.gazeplotter
gazeplotter run study.gazeplotter --metrics scalar --out trials.csv
```

The design is stored in the study, so `run` needs nothing more. It can also be set in an Analysis: `{"design": {"stimulus": "{task}_{difficulty}"}}`.

`Map_easy` becomes `task = Map`, `difficulty = easy`. The columns follow `Stimulus` in every layout
(long, wide, `--per selection`); rows are still one per participant and stimulus.

- The text outside the braces (here `_`) must match exactly, case included, over the whole name. It is
  how the tool finds where one part ends. A part takes one or more characters.
- A factor name is letters, digits and `_`, starting with a letter, used once, and not a column of the table
  (`Stimulus`, `AOI`, `Value`, ...). Two `{factors}` need text between them.
- A name that does not fit, or fits in more than one way, is listed once and nothing is computed;
  `--lenient` goes on with empty cells for it. `Map_easy_2` fits `{task}_{difficulty}` two ways (is `2` part
  of the difficulty?): write `{task}_{difficulty}_{trial}`.
- Names are read after renames in an Analysis.
- A note shows how the names were read: each factor's levels, and how many of their combinations the
  stimuli fill, so a design that is not a full grid shows before it is analysed. `<stem>.run.json` keeps
  the pattern and the levels (`design`).

### Summaries across participants

`--per selection` gives one row per item of `--participants` and stimulus
where there would be one per participant: an item is a saved participant
selection, a name, or a pattern, and without `--participants` all
participants are one row named `All`.

```sh
gazeplotter run study.gazeplotter --metrics all --participants Experts,Novices --per selection --out groups.csv
```

The `Selection` column takes the place of the participant columns, and each
`Value` has `Reduction`, `N` and `SD` beside it. The value reduces the
participants' values, each computed as in the table per participant:
`Reduction` says whether it is their `mean` or their `sum`. A metric has a
default (`catalog <metric>` prints `reduction`, and `reductions` for what it
allows: a count can be summed, a duration only averaged), and a metric entry
sets its own with `"reduction": "sum"` or `"mean"`.
`N` is the number of participants with a value: one with no fixation on a
stimulus is not among them, and neither is one for whom the value is
undefined. `SD` is the sample standard deviation (n − 1) of their values,
also beside a sum, and empty for fewer than two. Where `Reduction` is
`mean`, these are the numbers the [Stimulus Comparison](/docs/visualizations/stimulus-comparison/)
plot draws; the plot always draws the mean. The table is long only (pivot it
for a wide one). A metric that compares participants with each other has no
value per selection: asked for by name it is not applied, and with `all` or
an Analysis that lists metrics it is left out with a warning. A member of a
selection may be a pattern (`"members": ["P0*"]`). For a median, an interval,
or a model, take the table per participant.

The run record lists the study with its SHA-256, the recordings it was
made from with their size and SHA-256, the participants, stimuli, and metric ids
used, the instances of the library the table could not hold (`leftOut`), the
time range, the layout, the row count, the trials (participant and
stimulus) with no fixation and so no rows (`emptyTrials`), what `--lenient` went on without
(`notApplied`), and the arguments that repeat the run (`rerun`: the study
and the options). Attach it with the table.

Messages go to stderr. A `warning:` does not change the exit code: an import
warning, a metric that names an AOI only some stimuli have (its value is
empty on the others; an AOI named in a projection that no stimulus of the
files has is not applied), and the instances a table cannot hold when a run takes every
instance, with `all` or an Analysis that lists metrics (the app's library
always has some). Asking for such a metric by name with `--metrics` cannot
be applied, like an unknown name; the message says why and suggests the
nearest names. Everything wrong with a request is listed at once, and so is
everything wrong with the options. A `note:` points to a next step: after
`inspect` and after a table asked for with `--metrics`, that
`catalog <metric>` lists the other forms a metric takes (one number per trial from a
value per AOI or AOI pair, one AOI, a median, time windows); the trials
left out for having no fixation; the windowed instances `all` left out.
Exit codes:

| Code | Meaning |
| --- | --- |
| 0 | Done |
| 1 | An error: a file could not be read or parsed, a command or option is unknown, repeated, or invalid, no metrics were chosen, an Analysis has a value of the wrong type |
| 2 | Nothing was computed, because something asked for could not be applied (each item is listed): a name, a field, a metric; or the table has no rows |

The Tobii prompt (a `set` option) takes a JSON parsing configuration, matching the app's
options: an empty value (`--prompt tobii-parsing-input=`) for Media Column,
`{"stimulusStartSuffix":"IntervalStart","stimulusEndSuffix":"IntervalEnd"}`
for Interval Events, the same keys with your own suffixes (such as `_start`
and `_end`) for Custom Markers, and `{"stimulusWeb":true}` for Web Stimulus
Events. A literal `""` is not an empty value and fails. Headlessly the prompt
must be answered; the app asks in a dialog.

From R or Python, call the command and read the table (on Windows the
executable is `npx.cmd`):

```r
status <- system2("npx", c("gazeplotter@1.11.0", "run", "study.gazeplotter", "--metrics", "scalar", "--out", "metrics.csv"))
stopifnot(status == 0)
metrics <- read.csv("metrics.csv")
```

```python
import subprocess, pandas as pd
subprocess.run(["npx", "gazeplotter@1.11.0", "run", "study.gazeplotter", "--metrics", "scalar", "--out", "metrics.csv"], check=True)
metrics = pd.read_csv("metrics.csv")
```

## Not headless

Figures need a browser canvas, so they stay in the app. Reference media is
not loaded headlessly; metrics do not use it. Legacy XML and JSON event
files are mapped in the app's dialog; CSV event files work headlessly.
