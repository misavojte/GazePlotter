# Participant Library

The Participant Library shows who took part and what is known about them ([variables](#variables) such as a group or an age), renames, reorders and joins participants, and keeps [participant selections](#participant-selections). It works like [every library](/docs/workspace/#how-every-library-works). Renaming changes only the displayed name; the name in your file is kept.

## Opening the library

1. Select a plot to open its [Pane](/docs/visualizations/#visualization-configuration-pane).
2. In the **Participant** or **Participants** section, click **Edit participants & selections**. It opens in a large dialog; the plots behind it follow every edit.

Or click **Prepare** in the header and pick **Participants**. **Close** (`×`) or `Esc` closes it; see [Closing a library](/docs/workspace/#closing-a-library).

## The list and a participant's page

Each row is a participant, in plot order. Once the study has variables, a second line holds their values ("Group: control, Age: 24", or *no values*).

Beside the list, **Who took part** draws a dot for each participant the list shows:

- One section per variable, with a line for each value: its name, how many have it, and their dots, set apart in tens. Numbers stand on a scale instead, unless a few of them are shared by many. Those without a value are grey rings on a line of their own. Click a variable's name to open [its page](#a-variables-page).
- **Recorded on**: who was recorded on which stimulus, a grey ring for who was not, or one line *all 6 stimuli* when nobody is missing.

Point at a value, a dot or a name in the list: the same people stay dark in every line and the others fade. Click a value (tap it on a phone, or `Enter`) to keep its people marked and see their names, each a link to their page; `Esc` or a second click lets go. Click a dot to open that participant.

**Find**, and the [groups in the list's menu](#groups-in-the-list), narrow the list and the dots together.

Click a row: the participant's page opens on the left. The right shows their recordings, one row per stimulus, on one time axis, with every fixation drawn at its true length; the gaps between fixations are saccades, blinks and lost tracking. **Fixations** counts them; a recording without any is in bold.

- **Recorded on**: on how many of the stimuli they were recorded. **Recorded for**: all their recordings together.
- **Name**: type to rename; a name another participant has offers **Join**.
- A field for each [variable](#variables), *no value* when empty.
- **Name in your file**, when renamed, and **In selections**, the selections that hold them.
- **Made from N names in your file**, for a joined participant: **Show** lists them, each with **Make it its own**.
- **Join into another participant…**: tap the one it joins into; the right shows what the join makes, each stimulus with the one recording it would hold, in amber where both were recorded.

## Joining participants

Join participants recorded as two or more files, such as `P07` and `P07 retake`: **Actions**, **Join several…**, or a participant's page. Their recordings are read as one participant, and **Make it its own** splits one off again; the recordings themselves never move. A join is refused when the recordings overlap on a stimulus, or when the participants have different values of a variable (*Group differs: P01_pre has A, P01_post has B. Clear one first.*); the reason shows beside the join button. Where only one of them has a value, the joined participant has it. On import, two participants whose names differ only in case or in the spaces around them are joined when their recordings do not overlap; otherwise the later one gets a number, such as `p01 (2)`. Each such join or number is listed as a note in the import's details (**Import**, **Current data**), for example `Joined p01 into P01` or `p01 and P01 both recorded Shelf, kept apart as p01 (2)`. A selection that holds any of the joined participants holds the joined one.

## Variables

A variable is something known about the participants beside their recordings: a group, an age, a questionnaire score. It has a name and at most one value per participant, for the whole study. What was measured per stimulus goes in as one variable per stimulus, such as `correct_1` and `correct_2`.

- **Numbers or words** is read from the values, never set. A variable is numbers when every value is one, with a decimal point or comma and no unit; thousands may be set apart by spaces (`12 500`), or by points where a decimal comma follows (`1.234,5`). A single *5 let* makes it words; the variable's page says who has it, and that participant's page says *not a number* beside it, so it can be corrected. `50 %` is a word.
- **No value**: an empty cell, `NA` or `N/A`.
- **The same value**: texts that differ only in case or in the spaces around them, and numbers of one size (`24`, `24.0` and `24,0`). The first spelling stays.
- **Order**: numbers by size, texts that start with a digit (`18-25`, `3rd year`) by that number, other words in the order they were first met.

Variables are saved in the [workspace file](/docs/export/workspace/). Plots and exports do not use them.

### Add a table

**Actions**, **Add a table…** takes a table from Excel, Numbers, SPSS or anywhere else: a row of column names first, with no title above it, then one row per participant. One column says who; every other column becomes a variable.

1. Bring it in: **Choose a .csv file** (`.csv`, `.txt` or `.tsv` in UTF-8, cells separated by a tab, `;` or `,`), or copy the cells in your spreadsheet and paste them. You can also type it, with commas between the cells, and click **Read the table**. Without a row of column names it is not read, and what you typed stays in the field to be completed. An `.xlsx` file is not read: copy its cells, or save it as CSV UTF-8. With a study loaded, a table about its participants dropped on the workspace, picked in **Import** or pasted outside a field opens here too.
2. See who gets what. The left side asks only what the table leaves open, and the right shows **Which row goes to which participant**: an arrow leads from each row to its participant; an orange one, with words such as *close to* beside the name, waits for your answer. Nothing changes yet.
3. **Add to 40 participants** adds it all as one **Undo** step, and a message says what it did, with the rows it left out.

What it may ask:

- **Names are in**: the column that says who, found by its names.
- **Close names**: a row goes to the participant with the same name, shown or in your file, whatever its case. A name that is only close (`1` or `P1` for `P01`) is matched with one tick, off at first.
- **A name that fits several participants**, such as `P01` with `P01_pre` and `P01_post`:
  - *One person, recorded twice* joins them, as [joining](#joining-participants) does. It is off, with the reason, when they were recorded on the same stimulus or differ in a variable.
  - *Different people* gives each the values of the row.
  - *Pick for each name* asks one by one.
- **Names that go to nobody**: pick the participant, or leave the row out.
- **Read -99 as no value**, ticked: -9, -99, -999 and -9999 in a column whose other numbers are 0 or more. Untick it when they are measured.
- **Read 12,500 as 12500**, not ticked: commas that may separate thousands.

For a table you add again, both ticks start as its stored values were read, so the same table changes nothing.

**Not added** names the columns that stay out and why: two columns of one name, a column without a name, a name a saved selection has, or a column that differs between the rows of one participant.

**The same table again** updates: a column with a variable's name changes that variable. Old values show struck through beside the new ones, and the left side counts how many it replaces, fills in and clears. An empty cell clears the value; a variable or participant the table does not hold stays as it is.

### Correct a value

- **One participant**: on their page, type into the variable's field. Known values are offered. Emptying the field takes the value away.
- **Everyone with a value**: rename it on the variable's page. Given the name of another value, the two become one (*12 joined control.*).

### A variable's page

Click the variable's name beside the list.

- **Name** renames it. A name another variable or a participant selection has is refused.
- **Values**: each with how many have it, renamed in place. With more than 12, correct them on the participants' pages.
- **Delete Group** removes the variable at once; **Undo** brings it back.

The right side depends on the values:

- **2 to 8 values**: the groups, each in its colour, and then how they stand in every other variable: the number of people for each value, or each person on the scale with the group's median as a black line. A variable of more than 8 different words says how many it has instead.
- **More numbers**: everyone on one scale with the median, and under it everyone in the order of their numbers.
- **More words, or a single value**: a line for each value, with the names where only one or two participants have it.

### Groups in the list

The button at the top of the list also holds the values of every variable with 2 to 8 of them, each with its number of participants. Picking one narrows the list and the dots to them (**Group: control, 12**); the first entry, or `Esc`, goes back to all. It is a way to look: nothing is saved, and plots do not change. Rows cannot be moved while it is on.

## Participant selections

Named participant subsets let each plot show *All participants* or one selection. The button at the top of the list (**All 15 participants**) lists them, with how many plots use each:

- **New selection…**: name it, tick the participants, check, **Create**.
- Open a selection to see its members; **Change members…** ticks them in or out. Its name is renamed in place.
  - A selection may hold no participants: untick them all, or create one with none ticked. Plots that use it show no participants.
  - A participant the selection holds who is no longer in the study stays in it, greyed at the bottom as *Not in this study*. No plot counts them. Untick one in **Change members…** to take it out.
- **Delete** at the end of its page removes the selection at once (the participants stay); plots that used it show all participants again. **Undo** brings it back.
