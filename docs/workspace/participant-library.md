# Participants: groups, ages and other variables

The participant library holds who took part in your study and what you know about them, such as a group, an age or a test score. Open it with **Participants** in the panel, or with **Edit participants & selections** in a plot's settings.

Add a table of your participants, and each value of a column such as Group becomes a group that any plot can show. To pick people by hand, make a selection.

| | Group | Selection |
| --- | --- | --- |
| Use it when | The people share a fact: control, left-handed | You choose them: those with good tracking |
| How it is made | By itself, from the values of a [variable](#variables) | You tick [its members](#participant-selections) |
| When a value changes | Follows it | Stays as it is |

On this page: [Add a table](#add-a-table), [Variables](#variables), [Groups in plots and exports](#groups-in-plots-and-exports), [Correct a value](#correct-a-value), [Join participants](#join-participants), [Rename several](#rename-several-participants), [Participant selections](#participant-selections), [What the library shows](#what-the-library-shows), [What it cannot do](#what-the-library-cannot-do).

## Add a table

The table needs a first row with the column names, and no title above it. Below it comes one row per participant. One column holds the participants' names, as the library shows them. Every other column becomes a [variable](#variables). An example for the demo study, with made-up values:

```txt
Name,Group,Age
Astrid,novice,24
Stanislav,expert,31
Margot,novice,27
Luca,expert,45
```

1. Click **Actions**, **Add a table…**.
2. Copy the cells in your spreadsheet and paste them, or click **Choose a .csv file**. You can also type the table and click **Read the table**.
3. Check **Names are in**: it shows which column holds the names. You can pick another.
4. Check **Which row goes to which participant**: it shows the participant found for each row. If a name or a number is unclear, GazePlotter asks [a question](#names-that-do-not-match-exactly).
5. Click the button that adds the table, such as "Add to 4 participants". One Undo takes all of it back.

The file may be `.csv`, `.txt` or `.tsv`, in UTF-8 or UTF-16. The cells may be separated by a tab, `;` or `,`. GazePlotter does not read `.xlsx` files: paste the cells, or save the sheet as CSV UTF-8.

Other ways to add a table:

- Drop the file on the open study, with no other file, or choose it in **Import**.
- Copy the cells and press `Ctrl+V` outside a text field. On the board, this works only when the names fit the participants of the study.

### Names that do not match exactly

A row goes to the participant of the same name, either the name shown in the library or the name in your file. Capitals and spaces at the ends do not matter.

- A close name, such as `1` or `P1` for `P01`, is matched only when you tick the box, such as "Read the close name as that participant". One box stands for all close names.
- A name that fits several participants, such as `P01` for `P01_pre` and `P01_post`: pick one of the answers below.
- A name that fits nobody: pick the participant, or leave the row out. You get the same choice when two names in the table seem to be one participant.
- A row without a name is left out. Merged cells cause this; fill the name in on every row.

| Answer | What happens |
| --- | --- |
| *One person, recorded twice* | The participants are joined. Not available when they share a stimulus or differ in a variable. |
| *Different people* | Each participant gets the values of the row. |
| *Pick for each name* | For each such name in the table, you pick where it goes. |

The column of names is added as a variable too when at least half of its names say more than the participants' own names, such as `Anna` matched by hand to `P01`. A name such as `1` for `P01` says nothing more.

### Numbers in a table

- "Read -99 as no value" starts ticked when a column holds -9, -99, -999 or -9999 and no other number below 0. Untick it if these values were measured.
- "Read 12,500 as 12500, not as 12.5" starts unticked. Tick it if the comma separates thousands.

When you add a table again, both boxes start as you left them.

### Columns that are not added

**Not added** lists the columns left out, for one of these reasons:

- two columns have the same name, or a column has no name;
- a selection already has the name;
- the values differ between the rows of one participant. Make one column for each value, such as `correct_1` and `correct_2`.

### Add the table again after a change

A column with the name of a variable updates that variable. An empty cell clears the value. Participants and variables that are not in the table stay as they are.

## Variables

A variable has a name and at most one value per participant, for the whole study. A score measured for each stimulus needs one variable per stimulus.

- Numbers or words: GazePlotter decides from the values. A variable is numbers only when every value is a number without a unit. The decimal mark may be a point or a comma. `12 500` and `1.234,5` are numbers; `50 %` and `50%` are words. A single value such as `5 years` makes the whole variable words.
- No value: an empty cell, `NA` or `N/A`.
- The same value: capitals and spaces at the ends do not matter, and `24`, `24.0` and `24,0` are one number. The first spelling is kept.
- Order: numbers by size. Values that all start with a digit, such as `18-25`, go by that number. Other words keep the order they came in.

Click the name of a variable to open its page, where you can rename or delete it. If the variable makes groups, its page compares the groups in every other variable, for example whether your groups differ in age. For numbers, a black line marks each group's median.

## Groups in plots and exports

A variable with 2 to 8 values makes groups: one group for each value. In a plot's **Participants** setting the groups stand after your selections, with the number of people in each: *Group: novice*, *Group: expert*. The exports and the [command line](/docs/advanced/headless/) offer the same groups.

A variable with more than 8 values, such as an age in years, makes no groups. Add a column with ranges, such as `18-25`.

A participant without a value is in no group, so no plot of a group includes them.

If a plot shows a group that is gone, because its variable was deleted or nobody has the value any more, the plot shows all participants again.

### Compare two groups

1. Select a plot and pick the first group in **Participants**.
2. Click **Duplicate**.
3. Pick the second group in the copy.

The copy stands next to the first plot. On the board, [comparable plots share one scale](/docs/visualizations/#shared-scales). Exported figures do not: type the same range into both plots.

GazePlotter runs no significance test. See [what you may claim from two groups](/docs/guide/compare-groups/#what-you-may-claim).

## Correct a value

- For one participant: click their row and type into the field of the variable. An empty field means no value. If the variable has up to 12 different values, the field offers them.
- For everyone with the value: rename it under **Values** on the variable's page. If you give it the name of another value, the two become one value. With more than 12 values, **Values** has no fields: correct the values on the participants' pages.

## Join participants

Join the recordings of one person that came in under two names, such as `P07` and `P07 retake`. They then count as one participant in every number.

1. Click **Actions**, **Join several…**.
2. Pick the participants, then the one they join into. Typing part of a name in **Pick by name** ticks every match.
3. Check the result and click the button, such as "Join 1 into P07".

For two participants, you can also open one and click **Join into another participant…**. A selection that held one of the joined participants then holds the joined one.

To take a join apart, open the participant, click **Show** beside **Made from**, then **Make it its own**.

A join is refused when:

- both have recordings on the same stimulus ("Both have recordings on 3 stimuli.");
- they have different values of a variable ("Group differs: P01_pre has A, P01_post has B. Clear one first."). If only one of them has a value, the joined participant gets it.

On import, GazePlotter joins names that differ only in capitals or in spaces at the ends, without asking. If both were recorded on the same stimulus, it keeps the later one apart as `p01 (2)`. **Import**, under **Current data**, lists each of these.

## Rename several participants

Click **Actions**, **Rename several…**. **Names like** says which names to change, and **Change to** what they become.

A `*` or `#` in **Names like** is a gap: it stands for the part of the name that varies.

| You type | Meaning |
| --- | --- |
| `*` in **Names like** | Any text or none, the shortest that fits |
| `#` in **Names like** | A whole number |
| `*` or `#` in **Change to** | What the gaps matched, in order |
| `$1`, `$2` in **Change to** | What the first, the second gap matched, in any place |
| `\*`, `\#` | The character itself |

| Names like | Change to | Result |
| --- | --- | --- |
| `Recording* P#` | `P$2` | `Recording34 P20` becomes `P20` |
| `P# *` | `$2 $1` | `P7 retake` becomes `retake 7` |

- The pattern must fit the whole name. Capitals do not matter.
- A gap that **Change to** does not use is left out of the new name.
- Several spaces in a row become one.
- A participant who gets the name of another participant joins them, unless [the join is refused](#join-participants). The button counts these joins, as in **Rename 12 and join 2**.

## Participant selections

A selection is a saved set of participants. Plots and exports offer it by name.

1. Click the button above the list, such as **All 13 participants**, then **New selection…**.
2. Tick the participants. A name is filled in; change it if you like.
3. Check the result and click **Create**.

The same button lists the selections, with the number of plots that use each. Open a selection to rename it, delete it, or change its members with **Change members…**. Plots that used a deleted selection show all participants again.

- A selection may be empty. Plots that use it show nobody, and exports do not offer it.
- A member who is not in the study stays in the selection as *Not in this study*. No plot counts them. To take them out, untick them in **Change members…**.

## What the library shows

**Who took part** draws one dot per participant, with a line for each value of each variable. A grey ring is someone with no value. **Recorded on** shows who was recorded on which stimulus. Point at a line or a dot, and the same people stay dark in every other line. Click a line to see the names.

Click a participant to see their recordings, one row per stimulus, with every fixation at its true length. The page also gives the name in your file, if you changed it, and the selections that hold the participant.

To narrow the list to one group, pick the group with the button above the list. The plots do not change.

## What the library cannot do

- It cannot remove a participant for good. To leave someone out of plots and exports, use a selection without them. To remove their data, for example after withdrawn consent, take their recordings out of the files and import again. This starts a new study.
- It cannot anonymize a study. Renaming changes the name you see, but the saved `.gazeplotter` file still holds the name from your file. To share a study without names, replace the names in the files before you import. See [what a saved file holds](/docs/about/privacy/#what-a-saved-file-holds).
- It does not read variables from the eye tracker's files. Add them from a table.
