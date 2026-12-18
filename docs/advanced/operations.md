# Operations: rename, group and define metrics in lines of text

An operation is one line of text that changes a GazePlotter study: it renames AOIs, puts participants in groups, or defines a metric. The [command line](/docs/advanced/headless/) applies operations with `set --do`. They do what the clicks in the app's libraries do. A file of them records your analysis, and you can run it again on new recordings.

On this page: [All operations](#all-operations), [Pass operations to a command](#pass-operations-to-a-command), [Quote names](#quote-names-with-spaces), [Rename and join](#rename-and-join), [Selections](#selections), [Groups and other variables](#groups-and-other-variables), [Conditions](#conditions-from-stimulus-names), [Metrics](#metrics), [No AOI](#name-and-color-of-no-aoi), [Classification](#classification), [Screens](#screen-size-and-viewing-distance), [Placement](#where-a-picture-was-shown), [Coordinates](#where-gaze-coordinates-count-from), [Remove](#remove), [Operations of a study](#get-the-operations-of-a-study), [Check a change first](#check-a-change-first), [Refused lines](#refused-lines), [What to report separately](#what-operations-do-not-hold).

## All operations

A line has one of three forms:

- `<noun> <key> = <definition>` makes a thing. If a thing with that key exists, the line replaces it.
- `remove <noun> <key>` removes it.
- `rename` gives a new name.

| Operation | What it does |
| --- | --- |
| [`rename <axis> <from> <to>`](#rename-and-join) | Renames stimuli, participants, AOIs, events or eye-movement types. Things renamed alike are joined into one. |
| [`selection <axis> <name> = ...`](#selections) | Makes a named set, such as the participants you keep |
| [`variable <name> <value> = ...`](#groups-and-other-variables) | Gives participants a group, an age or another value |
| [`design stimuli = <pattern>`](#conditions-from-stimulus-names) | Reads conditions out of stimulus names, one column each |
| [`metric <id> = <base> ...`](#metrics) | Defines a metric: which one, of what, with which parameters |
| [`noaoi = <name> [color]`](#name-and-color-of-no-aoi) | Names and colors No AOI |
| [`classification = <file, ivt or i2mc>`](#classification) | Decides who classifies the eye movements: the files, I-VT or I2MC |
| [`screen ... = <size and distance>`](#screen-size-and-viewing-distance) | States the size of the screen and the viewing distance |
| [`placement of <stimuli...> = <answer>`](#where-a-picture-was-shown) | States where on the screen a picture or video was shown |
| [`coordinates ... = <system>`](#where-gaze-coordinates-count-from) | States where gaze coordinates count from, if the file does not |
| [`remove <noun> ...`](#remove) | Removes what one of these lines made |

`gazeplotter help operations` prints the same grammar. `gazeplotter help operations metric` prints one operation in full.

The examples use a small study. It has the participants P01, P02, P03 and P05, the stimuli Map_easy, Map_hard, Text_easy and Text_hard, the AOIs Logo left, Logo right, Price and Text 1, and an event Task.

## Pass operations to a command

`--do` takes one of these, and can be repeated:

- one operation, in quotes
- a file of operations, one per line, in UTF-8 or UTF-16. Empty lines are allowed. A comment starts with `#` at the start of a line, or with ` # ` (a space on both sides) later in a line.
- another study: its operations are applied to this one, but not its plots, pictures and videos.
- `-` for lines piped in

```txt
# analysis.txt: one AOI for both logos, two groups, the conditions, one metric
rename aois 'Logo *' Logo
variable Group control = P01 P02
variable Group dyslexia = P03 P05
design stimuli = {task}_{difficulty}
metric logoDwell = absoluteTime of aoi Logo
```

```bash
npx gazeplotter set study.gazeplotter --do analysis.txt
```

Each line says on stderr what it did:

```text
rename aois 'Logo *' Logo: 8 AOIs in 4 stimuli, joined into Logo
variable Group control = P01 P02: 2 participants
variable Group dyslexia = P03 P05: 2 participants
design stimuli = {task}_{difficulty}: set
metric logoDwell = absoluteTime of aoi Logo: added: metric logoDwell = absoluteTime of aoi Logo across mean
```

The first line counts an AOI once per stimulus: two logos on four stimuli are 8.

- Lines apply in order. A later line uses the names that an earlier one gave.
- A line is done whole or not at all.
- The same file can be applied twice. The second time, a rename that is already done says nothing.

## Quote names with spaces

A name with a space or a `*` needs quotes. Put double quotes around the operation and single quotes around the name:

```bash
npx gazeplotter set study.gazeplotter --do "rename aois 'Text 1' 'Text block'"
```

This works in bash, zsh, cmd and every PowerShell. The other way round fails in Windows PowerShell 5.1.

For more than one line, use a file. In a file, leave out the double quotes around each line. Names with a space or a `*` still need single quotes. In bash and zsh, lines can also be piped in:

```bash
npx gazeplotter set study.gazeplotter --do - <<'EOF'
rename aois 'Logo *' Logo
selection participants Experts = P03 P05
EOF
```

In Windows PowerShell 5.1, use a file instead of a pipe. That shell sends ASCII, so `Sofía` arrives as `Sof?a`.

A name that is also a word of the grammar needs quotes too, such as an AOI named stat: `metric statDwell = absoluteTime of aoi 'stat'`.

## Rename and join

```text
rename <axis> <from> <to> [in <stimulus>]
```

The axis is `stimuli`, `participants`, `aois`, `events` or `categories` (eye-movement types).

```txt
rename aois 'Logo *' Logo
rename aois 'Text 1' Text in 'Map_*'
rename participants P01_b P01
rename events Task 'Search task'
```

What `from` means:

- `from` is a name as it is shown now, as `inspect` prints it. If nothing is shown under that name, it is read as a name in the file.
- `file:<name>` always means the name in the file. Under `renamed`, `inspect` lists the names in the file behind each shown name.
- `*` stands for any characters, so `'Logo *'` covers Logo left and Logo right. If `from` equals a name exactly, it means only that name, even with a `*` in it.

`in` limits a rename of AOIs to the stimuli it names, by their names shown now. Without `in`, the rename applies on every stimulus. `in` is refused for events, because an event is the same event on every stimulus.

### What a join does

Things renamed to one name are joined: they count as one in every metric, plot and table. This is the **Join** of the app's libraries.

- AOIs: a fixation on either AOI counts on the joined one. [The AOI library](/docs/workspace/aoi-library/#join-aois) explains what a join does to the numbers.
- Participants: a person split across files becomes one participant. The first of them keeps their `Participant_ID`.
- Stimuli: after the join, `in` with the shared name covers all of them. `in` with a name in the file covers one of them.

A rename without `in` and without `file:` renames the whole AOI, and the selections, metrics and outlines that use it follow. A rename with `in` or `file:` moves only that part to the AOI of the new name, which is made if it does not exist. The rest keeps the old name.

To take one part out of a join, rename it by its name in the file, such as `file:P01_b` to P01_b. The app calls this **Make it its own**.

### Renames that are refused

- A join of two recordings of the same stimulus: "they record on the same stimulus (one name joins what was split across files, never repeated sessions)". The same holds for two stimuli that one participant has both seen.
- A join of participants who differ in a [variable](#groups-and-other-variables). Give both the same value first.
- An AOI named `No_AOI`, `Outside_Stimulus` or `Any_Fixation`, because the table uses these names.
- A new name for the eye-movement type Fixation.

## Selections

```text
selection <axis> <name> = [members...]
```

A selection is a named set of participants, stimuli, AOIs, events or eye-movement types. Members are names or `*` patterns.

```txt
selection participants Experts = P03 P05
selection aois Branding = 'Logo *' Price
selection stimuli Maps = 'Map_*'
```

Use a selection by its name in `run --participants`, `--stimuli` and `--aois`, and in a [plot line](/docs/advanced/headless/#plots).

- A selection with an existing name replaces the old one. Plots that show it then show the new one.
- A selection picks rows; it does not pool them. With `--aois Branding` the table has a row for each AOI in it. To count AOIs as one, [rename them alike](#rename-and-join).

Names must be unambiguous. If a selection and a participant, or two selections, have the same name, `run` and `plot` refuse it: "which is meant cannot be told; rename one".

## Groups and other variables

```text
variable <name> <value> = <participants...>
rename variable <from> <to>
rename value <variable> <from> <to>
remove variable <name> [for <participants...>]
```

A variable is what you know about the participants beside their recordings, such as a group or an age. One line gives one value to all participants it names, by name or with a `*` pattern. Other participants keep their values.

```txt
variable Group control = P01 P02
variable Group dyslexia = P03 P05
variable Age 24 = P01 P03
rename value Group control typical
rename variable Group Reading
remove variable Age for P03
```

- A variable with 2 to 8 values gives groups. Each value is a group, used like a selection: `run --participants 'Group: control'`.
- A variable counts as numbers only when every value is a number. Numbers are listed by size, words in the order of their lines.
- A line with the value `NA`, `N/A` or an empty text is refused: "NA means no value". To clear a value, write `remove variable Age for P03`.
- A value renamed to another value joins it.
- A variable cannot have the name of a participant selection.

`inspect` lists each variable with its type, its values and how many participants have each.

No command reads a table of participants. Write one line per value from your table, or [add the table in the app](/docs/workspace/participant-library/#add-a-table). The table that `run` writes has no column for a variable: join it to your own table by `Participant`.

## Conditions from stimulus names

```text
design stimuli = <pattern>
```

If stimuli are named after their conditions, `design` turns the name into columns. Write the name as a pattern, with each varying part in braces:

```bash
npx gazeplotter set study.gazeplotter --do "design stimuli = {task}_{difficulty}"
```

The stimulus Map_easy then has Map in the column `task` and easy in the column `difficulty`. In the table, these columns stand after `Stimulus`, in the long and the wide format. A note lists the values and how many combinations the stimuli fill, so you see a missing condition before the analysis:

```text
note: design stimuli = {task}_{difficulty}: 4/4 stimuli; task: Map, Text; difficulty: easy, hard; 4/4 combinations
```

- Text outside the braces must match the name exactly, upper and lower case included. It is not part of the value: `design stimuli = {task}_{step}pt` reads Map_10pt as Map and 10.
- A part takes one character or more. Two parts need text between them.
- A column name is made of letters, digits and `_`, starts with a letter and is used once. It cannot be a column that the table already has, such as `Stimulus` or `AOI`.
- The pattern is matched against the names after all renames.
- A stimulus whose name does not fit, or fits in more than one way, is refused: "2/4 stimuli do not fit: `Text_easy`, `Text_hard`". For example, `Map_easy_2` fits `{task}_{difficulty}` in two ways; a third part for the 2 solves it.
- With `--lenient`, a stimulus that does not fit gets empty cells. Every later `run` that includes it then needs `--lenient` too.

## Metrics

```text
metric <id> = <base> [name=value ...] [of <scope>] [stat <s>] [excluding self-transitions]
              [window <n>ms|<n>fix [step <n>ms|<n>fix]] [across mean|sum] [label <text>]
```

A metric line names the base metric, what to take from it and how to combine the values. Only the id and the base are needed. [All base metrics](/docs/metrics/#all-metrics) are in one table. On the command line, `help metrics <word>` finds them.

```txt
metric medianFixation = fixationDuration of any fixation stat median across mean
metric priceDwell = absoluteTime of aoi Price
metric switches = transitionCount mode=visit of total sum excluding self-transitions across sum
metric early = fixationCount of any fixation window 1000ms step 500ms
metric taskTime = eventTime of channel Task label 'Time on task'
```

The study stores each line with every default written out, so the definition can be read without GazePlotter. For `priceDwell` it adds `across mean`.

A line adds a metric to the study. If the id exists, the line replaces that metric, but only if the base is the same. Another base is refused: "absoluteTime is already the id of a absoluteTime metric; giving it another base would change what asking for absoluteTime means."

### What a metric is taken of

Without `of`, a metric gives its full form, such as one value per AOI or per pair of AOIs. With `of`, it gives one number:

| After `of` | The value is |
| --- | --- |
| `any fixation` | one number from all fixations, whatever the AOI |
| `aoi <name>` | that AOI's |
| `type <name>` | that eye-movement type's |
| `channel <name>` | that event's |
| `highest aoi`, `lowest aoi` | that of the AOI with the highest or lowest value, chosen for each participant |
| `from <aoi>`, `to <aoi>` | transitions that leave or reach that AOI |
| `from <aoi> to <aoi>` | that one transition |
| `self-transitions` | each AOI's transitions to itself |
| `total sum`, `total mean`, `total max`, `total min` | one number for all transitions. Add `excluding self-transitions` to leave out transitions to the same AOI |

Not every metric takes each of these. `help metrics transitionCount` lists what that metric takes. A metric per eye-movement type or per event can be in a table only with `of type` or `of channel`.

Give an AOI by its name. A position such as `#3` is refused, because positions change when AOIs are joined.

### How values are combined

- `stat mean|median|max|min` combines the values of one participant, such as all their fixation durations. It stands after `any fixation`, `aoi`, `type` or `channel`.
- `across mean|sum` combines the participants, where a plot shows one value for all of them. `run` never uses it, because its table has a row per participant.
- The default of `across` is `mean`. For Transitions, Transition dwell sum and Returns it is `sum`.
- `across sum` is only for what adds up, such as counts and dwell times. For other metrics it is refused: "fixationDuration, which can only be averaged across participants".

> `fixationDuration of any fixation stat median across mean` is each participant's median, and then the mean of these medians. Say both steps in a Methods section.

### Parameters, time windows and label

- `name=value` sets a parameter of the base metric, such as `mode=visit`. Parameters stand right after the base; the other parts can come in any order. `help metrics <metric>` lists the parameters and their defaults.
- `no_aoi=keep`, `no_aoi=skip_outside` and `no_aoi=skip` set what happens to fixations in no AOI, in transitions, returns, similarities and recurrence. [The options and their defaults](/docs/metrics/#fixations-in-no-aoi) are with the metrics.
- `window 1000ms step 500ms` gives one value per [time bin](/docs/metrics/#time-bins). Without `step`, the bins do not overlap. Write the unit: `ms`, or for recurrence metrics `fix`, a number of fixations.
- `label` gives the name that the app shows. Without it, the app shows the id.

### What the metric help prints

`help metrics <word>` prints in full, as JSON, every metric with the word in its id or label. For each it gives the parameters with their values and defaults, what the metric takes after `of`, `stat` and `across`, when its value is empty, and a line to copy. Under `needs`, it says what the AOIs of a stimulus must meet: `partition` means that no two AOIs share a fixation, and `known-visibility` that it is known when each AOI is visible.

`everyOccurrence` is present when the metric does not use every occurrence of an event: `first` means that it uses only the first, `refused` that it refuses a time range with several. Check it before you use [`--during`](/docs/advanced/headless/#time-range) with an event that happens more than once.

## Name and color of No AOI

```txt
noaoi = Elsewhere #cccccc
```

The line sets the name and color of No AOI in plots. In the table, its name stays `No_AOI`.

## Classification

```text
classification = file
classification = ivt [preset=<fixation|attention>] [eye=<left|right|average|strictAverage>] [gap=<ms|off>] [noise=<median|mean>:<samples>|off] [window=<ms>] [threshold=<deg/s>] [merge=<ms>:<deg>|off] [min=<ms|off>]
classification = i2mc [preset=authors] [interpolate=<ms>:<samples>|off] [window=<ms>] [step=<ms>] [downsample=<f,f,...>] [filter=<order>|off] [cutoff=<sd>] [edges=<mad>|off] [merge=<ms>:<deg>|off] [min=<ms>|off]
```

The line decides who turns gaze samples into fixations: the eye tracker's software (`file`), or GazePlotter with I-VT or I2MC. Both methods need gaze samples and visual angle. The page on classification explains [what each method and value does](/docs/workspace/classification/), and lists the authors' values for each sampling rate.

```txt
classification = ivt preset=attention
classification = ivt threshold=40 min=80ms
classification = i2mc window=250ms min=60ms
classification = file
```

- `ivt` alone is the *Fixation* preset: `eye=average gap=off noise=median:3 window=20ms threshold=30 merge=75ms:0.5 min=60ms`. The *Attention* preset differs only in `threshold=100`.
- `i2mc` alone is the authors' values, which depend on the sampling rate of each recording.
- A preset comes first. Each value after it replaces the preset's value.
- For I2MC, once you give any value, your values apply at every sampling rate.
- Times need their unit, such as `20ms`. The threshold is in degrees per second. `off` turns a step off.
- The line classifies every recording with gaze samples at once. The study keeps the result, and its history keeps the line with every value.
- A recording that the method cannot classify keeps the eye movements of its file. [`inspect`](/docs/advanced/headless/#classification) says why.
- The line is refused if a value is out of range, or if the method can classify no recording of the study.

## Screen size and viewing distance

```text
screen [of <stimuli...>] [for <participants...>] = [<w> x <h> px,] [<w> x <h> cm,] [<distance> cm]
screen [of <stimuli...>] [for <participants...>] = <w> cm wide [, <distance> cm]
screen of <stimuli...> [for <participants...>] = unknown
```

The size of the screen in pixels and centimeters, and the distance of the eyes from it, give degrees of visual angle: how large a thing is for the eye. Take these values from the lab's notes or the paper.

```txt
screen = 1920 x 1080 px, 53.1 x 29.9 cm, 64 cm
screen of 'Map_*' = 1280 x 800 px, 21.7 x 13.6 cm, 45 cm
screen for P03 P05 = 1280 x 1024 px, 37.6 x 30.1 cm, 60 cm
screen of Map_hard = unknown
```

- The three values come in any order, in px, cm or mm. A value left out counts as not known.
- Without `of`, the line describes the screen the recordings were made on. Values that the eye tracker recorded stay; the line fills in the others.
- With `of`, the line says that these stimuli were shown on another screen. It replaces what the eye tracker recorded for them. A later line without `of` does not change them.
- `for` limits the line to some participants.
- The form `118 cm wide, 180 cm` is for gaze that was mapped onto a real picture, such as a poster or a shelf. It gives the picture's real width and the distance. On any other stimulus it is refused: "a screen needs its width and height".
- `unknown` is for stimuli without one screen, such as the scene video of worn glasses. These stimuli have no visual angle. If such a picture is placed by the screen's size, AOIs drawn on it get no hits.

## Where a picture was shown

```text
placement of <stimuli...> = fitted | centred | top-left | stretched | at <x> <y> <width> <height> | unknown
```

AOIs drawn on a picture need to know where on the screen the experiment showed it. [What each answer means](/docs/workspace/stimuli-library/#where-a-picture-was-shown) is explained with the stimuli.

```txt
placement of * = fitted
placement of 'Map_*' = at 320 60 1280 960
placement of Map_hard = unknown
```

- Write what the experiment did. Never pick the placement that looks best under the gaze: it would decide its own AOI hits.
- `at` takes left, top, width and height in the screen's pixels.
- `fitted`, `centred` and `stretched` need the size of the screen in px. Until a `screen` line gives it, hits of AOIs drawn on the picture are missing, not 0.
- `unknown` is for a picture that moved, such as a page that scrolled. Hits of AOIs drawn on it stay missing.
- The stimulus needs a picture or video for every participant, or the line is refused. Pictures are attached in the app.

## Where gaze coordinates count from

```text
coordinates [of <stimuli...>] [for <participants...>] = <system>
```

Some files do not say which corner their gaze coordinates count from, or in which unit. The system is one of these words:

| Word | Counts |
| --- | --- |
| `px-top-left`, `px-bottom-left` | pixels from that corner |
| `px-centre-down`, `px-centre-up` | pixels from the center, with y growing down or up |
| `share-top-left` | from 0 to 1 over the screen, from the top left, as the Tobii Pro SDK and surfaces from Pupil Cloud do |
| `share-bottom-left` | from 0 to 1 over the screen, from the bottom left, as surfaces from Pupil Core do |
| `norm` | from -1 to 1 from the center, as in PsychoPy |
| `height` | in screen heights from the center, as in PsychoPy |

```txt
coordinates = share-bottom-left
coordinates for P03 P05 = norm
```

- Every system except `px-top-left` needs the size of the screen in px.
- A recording has one system. A line `of` one stimulus therefore also sets it for the other stimuli of the same recordings.
- A system that the values rule out is refused: "norm does not fit the gaze values of Jonas, which can be px-top-left or px-bottom-left".
- If the file states its system, as Tobii files do, the line is refused: "there is nothing to say".

## Remove

```text
remove selection <axis> <name>
remove variable <name> [for <participants...>]
remove metric <id>
remove design stimuli
remove screen [of <stimuli...>] [for <participants...>]
remove placement of <stimuli...>
remove coordinates [of <stimuli...>] [for <participants...>]
```

Each removes what such a line made. `remove variable` with `for` clears the value of these participants only.

Recordings cannot be removed from a study. `remove participants` is refused: "the recordings stay as they are: leave participants out of a table with run --participants". To take a person out of the study file, take their recordings out of the folder and make the study again.

## Get the operations of a study

- From the app: click **Export**, then [**Edit log**](/docs/export/#edit-log). It holds the lines that make the study as it is now. Its first line names the version of GazePlotter. Where one name in the file has two shown names, no rename line can tell them apart, and the log has a `#` comment in its place.
- From a metric export: if its codebook is ticked, the ZIP holds the same lines in a file that ends in `.analysis.txt`.
- From another study: `--do other.gazeplotter` applies its operations. The history names that file with its SHA-256.
- From the command line: `inspect` prints the study's `history`, with the operations of each `set`.

If the lines come from a newer version of GazePlotter, a refusal names that version first. Update GazePlotter before you look for a mistake.

## Check a change first

`plan` takes the same `--do` as `set`, writes nothing and prints JSON. For each line, it says what the line would do or why it cannot. For a change of AOIs, it gives the fixations that each AOI gains and loses:

```bash
npx gazeplotter plan study.gazeplotter --do "rename aois 'Logo *' Logo"
```

```text
"said": "8 AOIs in 4 stimuli, joined into Logo",
"stimuli": ["Map_easy", "Map_hard", "Text_easy", "Text_hard"],
"fixations": {"Logo": {"gained": 34, "lost": 0}, "Logo left": {"gained": 0, "lost": 34}}
```

One of the joined AOIs keeps its fixations and takes the new name; here it is Logo right. The others are listed with what they lose. A rename without a join moves no fixation.

If a line cannot be applied, `plan` exits with code 2, as `set` does. `plan` refuses a plot line too.

`plan` does not check whether a `design` pattern fits the stimulus names. Only `set` does.

## Refused lines

If one line fails, `set` changes nothing. It lists every failed line with the reason, and exits with code 2:

```text
gazeplotter: could not apply, so nothing was written:
  selection aois Branding = Slogan: selection Branding: no AOI Slogan
--lenient goes on without these; it does not correct them.
```

With `--lenient`, the other lines are applied and the failed ones are listed as a warning.

An operations file written for GazePlotter before 2.0 can hold old forms, such as `select`, `unselect` or `include_no_aoi=true`. Each is refused with the line to write now.

## What operations do not hold

Operations hold what you decided in GazePlotter. State these separately in a paper:

- the fixation filter of the eye tracker's software, if it classified the eye movements
- the sampling rate, and the settings of the export from that software
- the outlines of AOIs, and the pairs of start and end events made in the app. Only the study file holds these
- the settings of the plots

[What to report](/docs/guide/paper/#what-to-report) lists the rest.
