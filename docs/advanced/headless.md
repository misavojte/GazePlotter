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
  selections, build the metric library), export its **Operations**, and replay
  them on every further recording from a script or a pipeline.
- Without the app: ask for metrics by name, and write a few operations by
  hand for whatever goes beyond the defaults. The command line tells you what
  the study contains (`inspect`), what can be computed (`help metrics`), and what
  of your request it could not apply, with the reason.

## Quick start

```bash
npx gazeplotter set study.gazeplotter rec.tsv       # the study first; the only step that reads recordings
npx gazeplotter inspect study.gazeplotter           # participants, stimuli, AOIs, events, metrics, history
npx gazeplotter help metrics dwell                  # metrics with "dwell" in the name, in full
npx gazeplotter set study.gazeplotter --do "design stimuli = {task}_{difficulty}"   # change it
npx gazeplotter run study.gazeplotter --metrics absoluteTime,fixationCount --stimuli "Map *" --out metrics.csv
npx gazeplotter run --help                          # what one command takes
```

## Operations

An operation is one change to a study, written as a line in the app's own
words: the same renames, selections and metric definitions you make in the
workspace. Lines are keyed by name, so they carry over to other recordings
of the same study. A list of them is the analysis specification: in a
Methods section, cite the file.

Every line has one of three shapes. `<noun> <key> = <definition>` defines a
thing, or replaces the one of that key; `remove <noun> <key>` removes it;
`rename` gives a name.

| Operation | What it does |
| --- | --- |
| `rename <axis> <from> <to> [in <stimulus>]` | Gives a name the analysis uses: to a name shown now (as `inspect` lists it), else to a name in the file. Axis: `stimuli`, `participants`, `categories`, `aois`, `events`. Names renamed alike become one: this is *Merge*, and the line says so |
| `selection <axis> <name> = [members...]` | Makes the selection of that name, or replaces it. Members are names or `*` patterns, on any axis. A selection filters; it does not pool |
| `design stimuli = <pattern>` | Reads conditions out of stimulus names. See [Conditions from names](#conditions-from-names) |
| `metric <id> = <base> [of <scope>] ...` | Adds a metric instance to the library, or replaces the one of its id. See [Metrics](#metrics) |
| `noaoi = <name> [color]` | The name and colour of the No AOI treatment, as shown in the app |
| `remove selection <axis> <name>`, `remove metric <id>`, `remove design stimuli` | Removes what such a line made. The recordings stay: a participant, stimulus or AOI is left out of a table with `run --participants`, `--stimuli`, `--aois` |

A word with spaces goes in quotes, single ones: `'Logo *'`. A line written
back uses them, and they pass inside a shell's double quotes (see
[Quoting](#quoting)). Pass operations with `set --do`, one each, repeated;
write them in a file, one a line, with `#` comments and blank lines, and pass
the file (`--do analysis.txt`); or pipe them in with `--do -`. They apply in
order, so a later line sees the names an earlier one gave. A line is done
whole or not at all.

```
# groups AOIs, saves a group of participants, and defines a metric
rename aois 'Logo *' Logo
rename aois 'AOI 2' Text in Scene
selection participants Experts = P03 P07
selection aois Branding = Logo Slogan
metric switches = transitionCount mode=visit of total sum excluding self-transitions across sum
```

Each operation says what it did, one line on stderr:

```text
rename aois 'Logo *' Logo: 5 AOIs in 24 stimuli, merged into Logo
selection participants Experts = P03 P07: made, 2 participants
metric switches = transitionCount mode=visit of total sum excluding s...: added
```

One that cannot be done is listed with the reason, and nothing is written (see
the exit codes below). A line of the form before 1.11.0 (`select`,
`unselect`, `design stimulus`, `noaoi` without `=`) is refused with the
line it is now. `gazeplotter help operations` prints the grammar with
examples, and `help operations metric` the scopes and clauses of a metric.

### Quoting

On the command line, put an operation in double quotes and the names in it in
single quotes. That works in bash, zsh, cmd, PowerShell 7 and Windows
PowerShell 5.1:

```
gazeplotter set study.gazeplotter --do "selection aois Faces = 'Women faces' 'Children faces'"
```

The other way round (`--do 'selection aois Faces = "Women faces"'`) arrives
split in Windows PowerShell 5.1, which drops the double quotes inside an
argument it passes to a program. For more than one line, write a file of
operations: it needs no quoting, it is the analysis to keep and cite, and it
may be UTF-8 or UTF-16 (as PowerShell writes it). From bash, a heredoc pipes
lines in:

```bash
gazeplotter set study.gazeplotter --do - <<'EOF'
rename aois 'Logo *' Logo
selection participants Experts = P03 P07
EOF
```

Not so from Windows PowerShell 5.1: its pipe to a program is ASCII, so
`Sofía` arrives as `Sof?a`. Use a file there.

### Renaming and grouping

A rename gives a name (`from`) the name the analysis uses (`to`). `from`
is a name shown now, as `inspect` lists it, so renames chain:
`rename aois Logo Brand` after `rename aois 'Logo *' Logo`. A name no row
shows is taken as a name in the file, and `file:<name>` asks for the name in
the file. Where a name is shown for some rows and is the name in the file of
another that was renamed away (a swap), the line is refused, and says both
ways out. `inspect` lists under `renamed` the names in the file behind each
name shown.

**AOIs that share a name are one AOI**, in every metric, so renaming several
AOIs to one name groups them, and the line says `merged into <name>`; this
is the app's *Merge* in the [AOI Library](/docs/workspace/aoi-library/). AOI
and event-channel renames cover every stimulus unless `in` limits them to the
stimuli it names. In a `from` and after `in`, `*` matches any run of
characters: `'Logo *'` covers `Logo left` and `Logo right`, and
`in 'Map *'` is every stimulus so named. What is named in full has the last
word: a `from` that is exactly a name means that name, even with a `*` in
it. A stimulus after `in` is the name the analysis uses, so after a stimulus
rename it is the new name.

Stimuli and participants follow the same rule as in the app: those of one
name are one. A participant recorded in two files is joined by one rename,
`rename participants P01_b P01`; the first in display order takes the
others in (its id is the one in `Participant_ID`). Their AOI renames stay
apart: one of several stimuli sharing a name is keyed by its name in the
file (written `file:<name>` where a stimulus is shown under that very
name). A rename `in` the shared name covers all that share it, and one `in` a
name in the file is applied after it. Those of one name that record
together (two participants on the same stimulus, or one participant on two
of the stimuli) are not joined: one name joins what was split across files,
never repeated sessions. It is reported, and they keep the names they had.
Two that share a name in the files as they come are left as they are, and a
third cannot join them by that name. In a workspace, one that is already
merged into another cannot be renamed apart from it: that is reported;
take it apart in the app.

Also not applied: an AOI renamed to `No_AOI` or `Any_Fixation`, and a
selection naming an AOI no stimulus has. Two selections may share a name in
the app; asking for that name in `--participants` or `--stimuli` is then not
applied. A `selection` of a name that exists replaces that selection, so the
command line never makes two, and a selection keeps its id, so a plot that
shows it keeps showing it.

### Selections

A selection is a named set of participants, stimuli, AOIs, event channels or
eye-movement types, as saved in the app's libraries. Make one with
`selection`, remove it with `remove selection`, and use it by its name:

- `--participants` and `--stimuli` take selection names, names and patterns
  mixed.
- `--aois` takes AOI selection names, AOI names and patterns. It narrows the
  table as an AOI selection narrows a plot: fixations on the AOIs left out
  count as `No_AOI`, so nothing is dropped and `Any_Fixation` stays the same.

A selection filters: it chooses the rows of a table. It does not pool:
`--aois Faces` with `selection aois Faces = 'Women faces' 'Children faces'`
gives a row for each of the two. To count AOIs as one, rename them to one
name.

```bash
npx gazeplotter set study.gazeplotter --do "selection aois Branding = Logo Slogan" --do "selection participants Experts = P03 P07"
npx gazeplotter run study.gazeplotter --metrics fixationCount --participants Experts --aois Branding
```

### Metrics

A metric is a sentence: the base metric, what to take, and how its values are
collapsed. Everything but the id and the base is optional, and the line is
stored in the study in full, with every default written out, so a reader of a
Methods section can read it without the tool.

```
metric <id> = <base> [name=value ...] [of <scope>] [stat <s>] [excluding self-transitions]
                     [window <n>ms|<n>fix [step <n>ms|<n>fix]] [across mean|sum] [label <text>]

metric medianFixation = fixationDuration of any fixation stat median across mean
metric logoDwell = absoluteTime of aoi Logo across sum
metric switches = transitionCount mode=visit of total sum excluding self-transitions across sum
metric early = fixationCount of any fixation window 1000ms step 500ms across mean
```

- **`of <scope>`** says what to take, in the words the app's plots use:
  `any fixation` (all fixations together, AOIs ignored), `aoi <name>`,
  `type <name>`, `channel <name>`, `highest aoi` and `lowest aoi` (the
  highest- or lowest-scoring AOI, chosen per participant), `from <aoi>`,
  `to <aoi>`, `from <aoi> to <aoi>`, `self-transitions`, and
  `total sum|mean|max|min` (with `excluding self-transitions`). Without `of`
  it is the metric's own shape: one value per AOI, per AOI pair, and so on.
- **`stat mean|median|max|min`** collapses each participant's own values to
  one number, where the scope gives one (`any fixation`, `aoi`, `type`,
  `channel`). It is *within* a participant.
- **`across mean|sum`** then reduces the participants' values to one. It is
  *between* participants, where the app's plots summarise participants (the
  [Stimulus Comparison](/docs/visualizations/stimulus-comparison/), for one);
  the table has a row per participant, so `run` never applies it. `across sum` is only for what adds up (counts,
  durations in total); a duration, a share, a probability or a latency is
  averaged, and `across sum` on one is refused with the way out. A median
  fixation duration is therefore the mean, across participants, of each
  participant's median: say so in a Methods section, or `across` is read as
  the pooled median.
- **`window <n>ms [step <n>ms]`** cuts time into windows. The unit is the
  metric's own and is always written: `ms`, or `fix` (fixations) for the
  recurrence metrics. A bare number is refused. Without `step`, windows do not
  overlap.
- **`name=value`** before the clauses sets a parameter of the base metric
  (`mode=visit`); `help metrics <base>` lists them with their defaults.
- **`label <text>`** is the name shown in the app. The default is the id.

Clauses may come in any order, each once; the stored line has them in one
order. A name that is also a keyword goes in quotes (`of aoi 'stat'`). An AOI
is named, never taken by its position (`#3` is refused): a merge or a replay
onto files that list AOIs in another order would point a position at another
AOI and say nothing. A metric of an id that exists is replaced. What cannot be said is refused with what the base does accept, for
instance `of all` on `fixationDuration`:

```
no scope "all" for fixationDuration. Did you mean aoi, any? After of it takes: aoi <aoi>; any fixation. Without of: one value per AOI. help metrics fixationDuration lists them
```

`help metrics <metric>` prints what a metric accepts: its parameters with
defaults and allowed values, the scopes it takes after `of` with what each gives
(`table: false` marks a shape the metrics table cannot hold), the values `stat`
takes, whether it can be windowed and in what unit, which `across` it allows,
and a line to copy. `help metrics <word>` also finds metrics by a part of their id or label.

The library is what `--metrics all` and a run without `--metrics`
compute. By id, `--metrics` also reaches the starter instances and the base
metrics. A `metric` adds to the library the study has (the starter library
for recordings, the saved one for a workspace); it does not replace it.

### Where operations come from

- **Export** then **Operations (text)** in the app: a file of the lines above for the workspace as it stands. Its first line names the version that wrote it, so a line a newer version wrote, and this one does not know, is said to need an update.
- **A study**: `--do other.gazeplotter` replays its analysis (the same lines) onto the recordings of this `set`: one study's set-up for another data set. The history names the study replayed (`from`, with its SHA-256); its plots and media stay in it.

### Adding recordings

A study grows in place: `set study.gazeplotter wave2/*.tsv` adds the recordings to it, as a later collection of the same study. They are matched by their names in the file, so the study's renames, selections, design, metric library, plots and media hold for them; the line says which participants and stimuli are new, and notes AOI names no rename covers yet and that new participants are in no selection. Nothing is written when a participant already in the study on a stimulus comes again, when the recordings are of another format than the study (formats put time 0 in different places), or when the study has participants or stimuli joined by a rename (it then prints the command that makes a new study of all the recordings with its analysis). The history keeps the recordings, their SHA-256, and `before`, the SHA-256 of the study before the change, which a run record of the earlier study names. To keep the earlier study, copy its file first.
- The ZIP of a [Metric Data export](/docs/export/metric-data/#sidecar-codebook) with the codebook enabled, beside the codebook.
- The `history` of a study (`inspect` shows it) holds the operations of every call: `do` in full form, `typed` as typed where that differs.

Replaying operations renames, joins what the renames gave one name, selects
by displayed name, then installs the metric through the same constructor the
app uses. Nothing is skipped silently and nothing is guessed. If anything
cannot be applied, nothing is computed or written: each item is listed on
stderr with its line and the reason, and the run exits with code 2. That
covers a name that matches nothing, a line that is not an operation, and a
metric with an unknown base, parameter, value, or projection, or a
projection the metric does not support. The operations after a failing one
still run, so all of the failures are listed at once. A line is done whole
or not at all: one that could be done in part is not done. `--lenient` goes
on without those lines and lists them as a warning; it does not correct a
name. A merge joins one entity that was split across files; a merge whose
members record on the same stimulus is refused, as it is in the app, because
pooling repeated sessions would be a different analysis. It is listed with
the rest.

### What operations do not contain

Everything upstream of GazePlotter: fixation classification, AOI geometry,
sampling rate, coordinate space, and the vendor's export settings. A Methods
section states those separately. A plot's AOI, event and eye-movement
selections are settings of that plot; a table ranges over every AOI, with
`No_AOI` and `Any_Fixation`, as the app's export does, unless `--aois` narrows it.

## Command line

Requires Node 20 or later. Pin the version you cite:

```bash
npx gazeplotter@1.11.0 set study.gazeplotter recordings/*.tsv
npx gazeplotter@1.11.0 inspect study.gazeplotter
npx gazeplotter@1.11.0 run study.gazeplotter --metrics scalar --out metrics.csv
```

| Command | Output |
| --- | --- |
| `set <study> [files...]` | The only command that writes, and the only one that reads recordings. The study comes first and is made if it is not there; recordings follow, with their CSV event files. Given an existing study, it changes it in place (written beside, then moved over), and a study made in the app keeps its plots and media: `--do` applies operations (renames, selections, metrics, the design), each reported. Recordings are added to an existing study (see [Adding recordings](#adding-recordings)), and so are event files. Every call is logged in the study: when, version, the recordings by name, and the operations as typed. It prints a short first look (names, what is shared, trials with no fixation), so no `inspect` is needed before the next step. |
| `inspect <study>` | What the study contains, as JSON: participants, stimuli, AOIs and event channels (once, when every stimulus has the same), the participants `missing` on a stimulus (no fixation there) and its time span, selections, the metric instances it can feed (to name in `--metrics`), its design, its `history`, and `trials`: how many of participants × stimuli have no fixation, which is why a table has fewer rows |
| `run <study>` | The metrics table as CSV, to stdout or to `--out` |
| `help` | The commands and options, in short |
| `help metrics` | Every base metric in the library, a line each: id, unit, shape, description |
| `help metrics <word...>` | Those metrics in full, by id or by a word of the id or label: parameters with defaults and allowed values, scopes, and a line to copy |
| `help operations [verb]` | The grammar of `--do`, with examples |
| `<command> --help` | What that command takes, and a line to copy |

`gazeplotter --help` prints all of this in short, with the operations;
`gazeplotter run --help` only what `run` takes; `--version` prints the version. An option a command does not read is an
error, as is an unknown command or option; the message names the nearest
one when one is near. `--out` never overwrites a file the run reads.

Files are eye-tracker exports in any [supported format](/docs/upload-data/)
with their CSV event files, or `.gazeplotter` workspaces; several workspaces
[combine into one](/docs/export/workspace#combining-workspaces), and so do
several recordings, but not the two kinds together. A `*` in a file name is
expanded by the command itself where the shell does not (PowerShell, cmd).
Files of one call that hold the same participant on the same stimulus are joined into one trial, as the app joins
them (an export split across files, or one row per AOI): identical rows are kept once, and a warning says which
cells were joined from which files; rows that overlap in time without being identical, which a split never has and
two sessions of one participant do, are named with a request to check them. The warning stays in the study's record
(`inspect`, `source.excluded.warnings`). For operations with names in quotes, see [Quoting](#quoting). A saved
workspace opens with its merges applied, as in the app.

A metric in the table is a configured instance: a base metric from the
library, its parameter values, and a scope that picks the output shape
(per AOI, one AOI, a summary, a window). Two instances of one base can
differ entirely, so `run` never assumes which ones you want. Name them
with `--metrics`, take every instance with `--metrics all`, or add them with
`metric` operations. `all` leaves out the windowed instances (time
series), as the app's export does when it opens: a row per window, they
would outnumber the rest of the table many times over. It names them on
stderr and in the run record's `leftOut`; name them in `--metrics` to
compute them. `--metrics scalar`
takes only the instances that give one number per trial (participant and
stimulus): with `--format wide`, a trial table with a column per metric and
no ids to look up. The starter library has such a form of most metrics: the
`-any` instances (the whole stimulus), the totals of the transition and
return matrices (`-total`), RQA, and `trialDuration`, the denominator for a
rate per second. `--metrics` takes, in this order of precedence,
the ids and then the labels of the dataset's instances (`inspect` lists
them; a fresh recording carries the app's starter library), the ids of the
starter instances, and base metric ids (`help metrics` lists them), which are
computed in their default form, often one value per AOI; a metric whose
default is one value per eye-movement type or event channel does not fit
the table that way. For any other form (one number per trial, a median, one
AOI, a count of switches), add the instance with a `metric` operation.

Reading the table:

- Whole numbers are written whole, any other value to 7 significant digits
  and never in exponent form: times are stored as 32-bit floats, which hold
  about 7 digits (see [Number Format](/docs/export/metric-data/#number-format)).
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
  fixation on an AOI that was never fixated. `help metrics <metric>` says when
  for each metric (`emptyWhen`), and so does the codebook (`Empty_When`):
  RQA, for one, is empty on a sequence of fewer than 2 fixations. A metric
  that is never empty counts what was not observed as 0. A windowed metric
  has no rows for a trial shorter than one window.
- The `Metric` column holds the name you asked by in `--metrics`. With `all`
  it holds the instance id, because labels repeat across
  instances. The command line does not print labels.
- `Participant_ID` is the participant's position in the study: a study made
  from the same files given in another order numbers them otherwise. Join
  tables on `Participant`, the name.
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
  group them first or ask for a summary (`of total ...`).

Options for `set`:

| Option | Meaning |
| --- | --- |
| `--do <operation, file, study or ->` | An [operation](#operations); a file of them, one a line; a study, whose analysis is replayed; or `-`, the lines piped in. Repeatable, applied in order, each reported; `set` only |
| `--prompt <id=answer>` | Answer a format's question: a Tobii export with an Event column asks `tobii-stimuli` (`media`, `intervals`, `web`, or `"markers <start>;<end>"`); an SMI BeGaze export with events of both eyes asks `begaze-eye` (`left` or `right`). See below |
| `--lenient` | Go on without what could not be applied (each listed), and exit 0; it does not correct a name |

Options for `run`:

| Option | Meaning |
| --- | --- |
| `--metrics <ids>` or `all` | The metrics to compute, comma-separated: instance ids or labels, or base metric ids. `all` is every instance the layout can hold. Required. A label shared by several instances cannot be applied; use the id |
| `--participants <names>` | Comma-separated: participant names, saved selections, or patterns where `*` matches any characters (`P0*`). A selection comes before a participant of the same name. Default: all |
| `--stimuli <names>` | The same for stimuli. Default: all |
| `--aois <names>` | AOI selections, AOI names or `*` patterns, comma-separated: the other AOIs count as `No_AOI`, as in a plot with an AOI selection. Default: every AOI |
| `--hide-no-aoi` | Leave out the `No_AOI` rows and columns, as a plot's Hide No AOI toggle does; no other value changes |
| `--format long` or `wide` | Table layout, as in the app. Default: long |
| `--start`, `--end` (ms, or event+ms) | Time range in milliseconds of recording time, or from an event's first onset in each trial (`"Task start+200"`). Omitting `--end` means the recording end; `--start` alone is allowed |
| `--codebook` | Also write the codebook beside the table. Needs `--out` |
| `--decimal ,` | Decimal comma instead of point, as Excel writes CSV in comma-decimal locales: `;` between columns and a byte-order mark first |
| `--out <file.csv>` | Write to that file (a name, not a folder; the folder is made); `<stem>.run.json` records the run |
| `--lenient` | Go on without what could not be applied, and exit 0; a table with no rows still exits 2 |

### What was read

`set` stores, in the study, the record the app keeps of the files a workspace was made from (the
Source Metadata in the app's info dialog): the file names and sizes, the parse date and duration, the
version, and the parse settings. A study made on the command line opens in the app with that view filled.
It also stores what the app does not: `bytesRead`, the bytes the parser took in, counted as it read, and the
parse `warnings` (events dropped, media not loaded). `inspect` prints it first, in a few lines:

```
"source": {
  "files": ["DP-2024 export.tsv: 8401636338 bytes"],
  "sha256": ["79f7f7fe..."],
  "read": {"bytes": 8401636338, "of": 8401636338, "complete": true, "format": "tobii-with-event", "encoding": "utf-8"},
  "parsed": {"at": "2026-11-30T22:38:33.334Z", "ms": 10571, "by": "gazeplotter-cli/1.11.0 node/22.19.0 win32"},
  "excluded": {"trialsWithoutFixation": 305, "warnings": ["109 event(s) occurred outside any stimulus and were dropped"]}
}
```

The sizes are the file system's and `read.bytes` is the parser's, so a read that stopped short of its file shows as
the two differing (`"complete": false`, `bytes` of `of`). `set` then lists it with the rest of what was not done as asked, writes nothing,
and exits 2; `--lenient` writes the study and keeps the difference in the record. A later `set` that reads no
recording keeps the record as it was.

### Conditions from names

If your stimuli are named after their conditions (`Map_easy`, `Map_hard`, `Text_easy`), the `design` operation turns the
name into columns. Write one name as a pattern, with each part that changes in `{braces}`:

```sh
gazeplotter set study.gazeplotter --do "design stimuli = {task}_{difficulty}"
gazeplotter run study.gazeplotter --metrics scalar --out trials.csv
```

The design is stored in the study, so `run` needs nothing more.

`Map_easy` becomes `task = Map`, `difficulty = easy`. The columns follow `Stimulus` in every layout
(long and wide); rows are still one per participant and stimulus.

- The text outside the braces (here `_`) must match exactly, case included, over the whole name. It is
  how the tool finds where one part ends. A part takes one or more characters.
- A factor name is letters, digits and `_`, starting with a letter, used once, and not a column of the table
  (`Stimulus`, `AOI`, `Value`, ...). Two `{factors}` need text between them.
- A name that does not fit, or fits in more than one way, is listed once and nothing is computed;
  `--lenient` goes on with empty cells for it. `Map_easy_2` fits `{task}_{difficulty}` two ways (is `2` part
  of the difficulty?): write `{task}_{difficulty}_{trial}`.
- Names are read after renames.
- A note shows how the names were read: each factor's levels, and how many of their combinations the
  stimuli fill, so a design that is not a full grid shows before it is analysed. `<stem>.run.json` keeps
  the pattern and the levels (`design`).

The run record lists the study with its SHA-256, the recordings it was
made from with their size and SHA-256, the participants and stimuli, each
metric as its full line (`metric <id> = ...`, every default written out, so
the record defines the numbers even after the study changes), the instances of the library the table could not hold (`leftOut`), the
time range, the layout, the row count, the trials (participant and
stimulus) with no fixation and so no rows (`noFixation`), what `--lenient` went on without
(`notApplied`), and the arguments that repeat the run (`rerun`: the study
and the options). Attach it with the table.

Messages go to stderr. A `warning:` does not change the exit code: an import
warning, a metric that names an AOI only some stimuli have (its value is
empty on the others; an AOI named in a projection that no stimulus of the
files has is not applied), and the instances a table cannot hold when a run takes every
instance, with `all` (the app's library
always has some). Asking for such a metric by name with `--metrics` cannot
be applied, like an unknown name; the message says why and suggests the
nearest names. Everything wrong with a request is listed at once, and so is
everything wrong with the options. A `note:` points to a next step: after
`inspect` and after a table asked for with `--metrics`, that
`help metrics <metric>` lists the other forms a metric takes (one number per trial from a
value per AOI or AOI pair, one AOI, a median, time windows); the trials
left out for having no fixation; the windowed instances `all` left out.
Exit codes:

| Code | Meaning |
| --- | --- |
| 0 | Done |
| 1 | An error: a file could not be read or parsed, a command or option is unknown, repeated, or invalid, no metrics were chosen, a file of operations cannot be read |
| 2 | Nothing was computed or written, because something asked for could not be applied (each item is listed): a name, a field, a metric; or the table has no rows, also with `--lenient` |

A question (a `set` option) is answered with a word, as the app's dialog
offers it, then any free text after a space, separated by `;`:
`--prompt tobii-stimuli=intervals`, `--prompt "tobii-stimuli=markers _start;_end"`,
`--prompt begaze-eye=right`. Headlessly a question must be answered; the app
asks in a dialog. The answer is kept in the study as typed. See
[Tobii Pro Lab](/docs/upload-data/tobii-pro-lab/#stimulus-parsing) and
[SMI BeGaze](/docs/upload-data/smi-begaze/#both-eyes).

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
