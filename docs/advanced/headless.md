# Headless GazePlotter

The `gazeplotter` command computes the metrics table from eye-tracker exports
without the app, in Node.js 20 or later. It runs the same code as the app, so
its values equal those of the app's [Metric Data export](/docs/export/metric-data/)
for the same settings. The one difference: the `Metric` column holds the name
a metric was asked by, or its id, where the app writes its label.

Two ways to work, and they mix:

- Set up a study in the app (renames, merges, selections, metric library),
  export its **Operations**, and replay them on new recordings from a script.
- Without the app: `inspect` shows what a study contains, `help metrics` what
  can be computed, and a few operations add what the defaults lack.

## Quick start

```bash
npx gazeplotter set study.gazeplotter rec.tsv       # make the study; the only step that reads recordings
npx gazeplotter inspect study.gazeplotter           # participants, stimuli, AOIs, events, metrics, history
npx gazeplotter help metrics dwell                  # metrics with "dwell" in the name, in full
npx gazeplotter set study.gazeplotter --do "design stimuli = {task}_{difficulty}"   # change it
npx gazeplotter run study.gazeplotter --metrics absoluteTime,fixationCount --stimuli "Map *" --out metrics.csv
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
| `rename <axis> <from> <to> [in <stimulus>]` | Renames. Axis: `stimuli`, `participants`, `categories`, `aois`, `events`. Names renamed alike become one: this is the app's *Merge*, and the line says so. See [Renaming and merging](#renaming-and-merging) |
| `selection <axis> <name> = [members...]` | Makes or replaces a named selection. Members are names or `*` patterns. A selection filters; it does not pool |
| `design stimuli = <pattern>` | Reads conditions out of stimulus names. See [Conditions from names](#conditions-from-names) |
| `metric <id> = <base> [of <scope>] ...` | Adds a metric instance to the library, or replaces the one of that id. See [Metrics](#metrics) |
| `noaoi = <name> [color]` | Name and colour of the No AOI treatment |
| `remove selection <axis> <name>`, `remove metric <id>`, `remove design stimuli` | Removes what such a line made. Recordings stay; leave them out of a table with `run --participants`, `--stimuli`, `--aois` |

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
metric switches = transitionCount mode=visit of total sum excluding self-transitions across sum
```

Each line reports what it did on stderr:

```text
rename aois 'Logo *' Logo: 5 AOIs in 24 stimuli, merged into Logo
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

### Renaming and merging

- **Names as shown.** `from` is a name as `inspect` lists it now, so renames
  chain: `rename aois Logo Brand` after `rename aois 'Logo *' Logo`. A name no
  row shows is read as a name in the file, and `file:<name>` asks for that
  explicitly. A name that is shown for one row and is the file name of
  another (after a swap) is refused, with both ways out. `inspect` lists
  under `renamed` the file names behind each shown name.
- **Patterns.** In `from` and after `in`, `*` matches any run of characters:
  `'Logo *'` covers `Logo left` and `Logo right`. A `from` that equals a name
  exactly means that name, even with a `*` in it.
- **Scope.** AOI and event-channel renames apply to every stimulus unless
  `in` names stimuli, by the names the analysis uses now.
- **One name is one thing.** AOIs renamed to one name are one AOI in every
  metric (the app's *Merge* in the [AOI Library](/docs/workspace/aoi-library/)).
  A participant split across files is joined with
  `rename participants P01_b P01`; the first in display order keeps its
  `Participant_ID`. Stimuli join the same way; after that, `in` the shared
  name covers all of them, and `in` a name in the file one of them, applied
  after.
- **Not joined.** A rename that would join two recordings of one trial (two
  participants on one stimulus, or one participant on two of the stimuli) is
  refused: a name joins what was split across files, never repeated sessions.
  Two that already share a name in the files stay as they are, and a third
  cannot join them by that name. In a workspace, one already merged into
  another cannot be renamed apart; split it in the app.
- **Reserved.** An AOI cannot be renamed to `No_AOI` or `Any_Fixation`.

### Selections

A selection is a named set of participants, stimuli, AOIs, event channels or
eye-movement types, as saved in the app's libraries. `selection` of an
existing name replaces it and keeps its id, so a plot showing it keeps
showing it. Use one by name:

- `--participants` and `--stimuli` take selections, names and patterns, mixed.
- `--aois` takes AOI selections, names and patterns. It narrows the table as
  an AOI selection narrows a plot: fixations on the other AOIs count as
  `No_AOI`, so `Any_Fixation` is unchanged.

A selection filters rows; it does not pool. `--aois Faces` with
`selection aois Faces = 'Women faces' 'Children faces'` gives a row for each.
To count AOIs as one, rename them to one name.

```bash
npx gazeplotter set study.gazeplotter --do "selection aois Branding = Logo Slogan" --do "selection participants Experts = P03 P07"
npx gazeplotter run study.gazeplotter --metrics fixationCount --participants Experts --aois Branding
```

Not applied: a selection naming an AOI no stimulus has, and, in `--participants`
or `--stimuli`, a name two selections share (possible in the app).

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
metric switches = transitionCount mode=visit of total sum excluding self-transitions across sum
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
- **`label <text>`**: the name shown in the app. Default: the id.

Clauses come in any order, each once. A name that is also a keyword goes in
quotes (`of aoi 'stat'`). An AOI is named, never taken by position (`#3` is
refused), since a merge or other files can reorder AOIs. A metric of an
existing id is replaced. What the base cannot take is refused with what it
can:

```text
no scope "all" for fixationDuration. Did you mean aoi, any? After of it takes: aoi <aoi>; any fixation. Without of: one value per AOI. help metrics fixationDuration lists them
```

`help metrics <metric>` prints a metric's parameters, scopes (`table: false`
marks a shape the table cannot hold), `stat` values, window unit, allowed
`across`, when it is empty (`emptyWhen`), and a line to copy.
`help metrics <word>` finds metrics by part of their id or label.

A `metric` line adds to the study's library (the starter library for
recordings, the saved one for a workspace); it does not replace it.

### Where operations come from

- **The app**: **Export** > **Operations (text)** writes the lines for the
  workspace as it stands. The first line names the version, so a line from a
  newer version is reported as needing an update.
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

### What operations do not contain

Everything upstream of GazePlotter: fixation classification, AOI geometry,
sampling rate, coordinate space, and the vendor's export settings. State
those separately in a Methods section. A plot's own AOI, event and
eye-movement selections are plot settings; a table covers every AOI, with
`No_AOI` and `Any_Fixation`, unless `--aois` narrows it.

## Command line

Pin the version you cite:

```bash
npx gazeplotter@1.11.0 set study.gazeplotter recordings/*.tsv
npx gazeplotter@1.11.0 inspect study.gazeplotter
npx gazeplotter@1.11.0 run study.gazeplotter --metrics scalar --out metrics.csv
```

| Command | Output |
| --- | --- |
| `set <study> [files...]` | Makes the study from recordings and their CSV event files, or changes it in place. The only command that reads recordings or writes. `--do` applies operations. A study made in the app keeps its plots and media. Every call is logged in the study. Prints a short overview when it makes the study |
| `inspect <study>` | The study as JSON: participants, stimuli, AOIs, event channels, who is `missing` on each stimulus (no fixation there), selections, the metric instances to name in `--metrics`, the design, the `history`, and the source record |
| `run <study>` | The metrics table as CSV, to stdout or `--out` |
| `help` | Commands and options, in short |
| `help metrics` | Every base metric, one line each: id, unit, shape, description |
| `help metrics <word...>` | Those metrics in full |
| `help operations [verb]` | The grammar of `--do`, with examples |
| `<command> --help` | What that command takes, with a line to copy |

An unknown command or option is an error that names the nearest one.
`--out` never overwrites a file the run reads.

**Files** are eye-tracker exports in any [supported format](/docs/upload-data/)
with their CSV event files, or `.gazeplotter` workspaces (several
[combine into one](/docs/export/workspace#combining-workspaces)), not both
kinds in one call. A `*` in a file name is expanded where the shell does not
(PowerShell, cmd). Files of one call that hold the same participant on the
same stimulus are joined into one trial, as in the app; a warning names the
cells and files, and flags rows that overlap in time without being identical
(two sessions?).

### Adding recordings

`set study.gazeplotter wave2/*.tsv` adds recordings to an existing study.
They are matched by their names in the file, so the study's renames,
selections, design, metrics, plots and media apply to them; the output lists
new participants and stimuli and AOI names no rename covers yet. Refused: a
participant already in the study on a stimulus, another file format than the
study's, or a study with participants or stimuli joined by a rename (the
message gives the command to make a new study of all recordings with the
same analysis). The history records `before`, the study's SHA-256 before the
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
- **`scalar`**: the instances that give one number per trial. With
  `--format wide`, a trial table with a column per metric. The starter
  library has such a form of most metrics: the `-any` instances, the
  `-total` transition and return counts, RQA, and `trialDuration`, the
  denominator for rates per second.

For any other form (one AOI, a median, a count of switches), add an instance
with a `metric` operation.

### Reading the table

- Whole numbers are written whole, others to 7 significant digits, never in
  exponent form (see [Number Format](/docs/export/metric-data/#number-format)).
- Per-AOI metrics have a row per AOI, plus `No_AOI` (fixations outside every
  AOI) and `Any_Fixation` (all fixations, for metrics with a whole-stimulus
  value). Leave both out before summing over AOIs. Transition matrices have a
  `No_AOI` row and column, counted in matrix summaries.
- A participant with no fixation on a stimulus has no rows for it, so a zero
  is a measured zero.
- An empty value is undefined, such as the duration of a first fixation on an
  AOI never fixated; `help metrics <metric>` (`emptyWhen`) and the codebook
  (`Empty_When`) say when. A windowed metric has no rows for a trial shorter
  than one window.
- `Participant_ID` depends on file order; join tables on `Participant`.
- Columns: `Participant_ID`, `Participant`, `Stimulus`, the design factors,
  then only those the metrics need (`Window_Start`, `Window_End`, `AOI`,
  `From_AOI`, `To_AOI`, `Participant_B`), then `Metric`, `Unit`, `Value`. The
  wide layout has a row per trial and a column per metric and cell
  (`<metric>_<AOI>`, `<metric>_<AOI>_to_<AOI>`, `<metric>_<participant>`),
  spaces as `_`.
- A transition matrix has a row for every AOI pair; with many AOIs, merge
  them first or use `of total ...`.

### Time range

`--start` and `--end` are milliseconds from the start of each stimulus
recording (an `--end` under 100 warns, as it reads like seconds). Either can
name an event channel with an optional offset: `--start "Task start+200" --end "Response"`
runs from each trial's first *Task start* plus 200 ms to the first *Response*
after it. `#2` or `#last` picks another occurrence and `:end` the end of one
with a duration: `--start "GIS visible" --end "GIS visible:end"`. A trial
without the event has no rows; the run says how many, and the run record
lists them as `noTimeRange`.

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
| `--hide-no-aoi` | Leave out `No_AOI` rows and columns; no other value changes |
| `--format long` or `wide` | Table layout. Default: long |
| `--start`, `--end` | [Time range](#time-range) in ms, or an event with an offset |
| `--codebook` | Also write the codebook. Needs `--out` |
| `--decimal ,` | Decimal comma, `;` between columns, and a byte-order mark, as Excel expects in comma-decimal locales |
| `--out <file.csv>` | Write to that file (its folder is made) and `<stem>.run.json` beside it |
| `--lenient` | Go on without what could not be applied, exit 0; an empty table still exits 2 |

### Format questions

Some formats need a decision before reading; the app asks in a dialog,
headlessly `--prompt` answers it with a word, then any parameters after a
space, separated by `;`. A Tobii export with an Event column asks
`tobii-stimuli` (`media`, `intervals`, `web`, `markers`), and an SMI BeGaze
export with events of both eyes asks `begaze-eye` (`left`, `right`):
`--prompt tobii-stimuli=intervals`, `--prompt "tobii-stimuli=markers _start;_end"`,
`--prompt begaze-eye=right`. The answer is kept in the study. See
[Tobii Pro Lab](/docs/upload-data/tobii-pro-lab/#stimulus-parsing) and
[SMI BeGaze](/docs/upload-data/smi-begaze/#both-eyes).

### Conditions from names

If stimuli are named after their conditions (`Map_easy`, `Map_hard`,
`Text_easy`), `design` turns the name into columns. Write one name as a
pattern, with each varying part in `{braces}`:

```sh
gazeplotter set study.gazeplotter --do "design stimuli = {task}_{difficulty}"
gazeplotter run study.gazeplotter --metrics scalar --out trials.csv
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

`set` stores the app's Source Metadata record (file names and sizes, parse
date and duration, version, parse settings), so a study made on the command
line shows it in the app, plus `bytesRead` and the parse warnings. `inspect`
prints it first:

```
"source": {
  "files": ["DP-2024 export.tsv: 8401636338 bytes"],
  "sha256": ["79f7f7fe..."],
  "read": {"bytes": 8401636338, "of": 8401636338, "complete": true, "format": "tobii-with-event", "encoding": "utf-8"},
  "parsed": {"at": "2026-11-30T22:38:33.334Z", "ms": 10571, "by": "gazeplotter-cli/1.11.0 node/22.19.0 win32"},
  "excluded": {"trialsWithoutFixation": 305, "warnings": ["109 event(s) occurred outside any stimulus and were dropped"]}
}
```

A read that stopped short of the file size (`"complete": false`) is refused
and nothing is written; `--lenient` writes the study and keeps the
difference in the record.

### Run record

`<stem>.run.json` lists the study and the recordings with their SHA-256, the
participants and stimuli, each metric as its full line with every default
written out, the instances left out (`leftOut`), the time range, the layout,
the row count, the trials with no fixation (`noFixation`), what `--lenient`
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
