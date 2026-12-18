# Compare two groups of participants

To compare two groups in GazePlotter, add a table that says who is in which group. Then make two copies of one plot and show one group in each. GazePlotter draws the values, the means and their confidence intervals. It does not test whether the groups differ.

The example uses the demo study. Its stimulus *Promo video* shows six captions. Of the 13 participants, 8 looked at four to six captions: these are the readers. The other 5 looked at one or two: the skippers. The question: do the readers also look longer at the women's faces in a painting?

## Add the groups

1. Write a table with one row per participant. The first row names the columns. Write each name as GazePlotter shows it:

   ```
   Name,Group
   Astrid,reader
   Stanislav,reader
   Margot,skipper
   Luca,reader
   Sofía,skipper
   Jonas,reader
   Aoife,reader
   Mateusz,skipper
   Eleni,skipper
   Joost,reader
   Inês,skipper
   Bence,reader
   Liisa,reader
   ```

2. Copy the table. For your own study, copy the cells from your spreadsheet.
3. Click **Participants** in the panel, then **Actions**, **Add a table…**, and paste.
4. Check which row goes to which participant, and click the button "Add to 13 participants".

Each value in the column is now a group: *Group: reader* and *Group: skipper*. Add a column for anything else you know, such as age. The page of the variable *Group* then compares [the groups in every other variable](/docs/workspace/participant-library/#variables), such as age.

If some names do not match, see [Add a table](/docs/workspace/participant-library/#add-a-table). To choose the people by hand instead, make a [selection](/docs/workspace/participant-library/#participant-selections). The demo study already has the two groups as selections, *Caption readers* and *Caption skippers*.

## Put two plots side by side

1. Press `Esc` until the board is back. Click **Add plot** and pick **AOI Comparison**, the usual plot for "who looked longer" and "who looked sooner".
2. In **Stimulus**, pick *Yarbus Remember clothes*.
3. In **Metric**, pick *Relative dwell time*: the time spent on an Area of Interest (AOI), as a percentage of all the participant's [fixation](/docs/guide/words/#fixation) time. When all recordings are equally long, take *Absolute dwell time*, in ms, instead. Here they last from 3.7 to 15.2 s.
4. In **Participants**, pick *Group: reader*.
5. Click **Duplicate**. In the copy, pick *Group: skipper*.
6. In both plots, point at an empty place in the row *Women faces*. Read n, the mean and the 95% confidence interval.

| Group | n | Mean relative dwell time on *Women faces* | 95% confidence interval, in percentage points |
| --- | --- | --- | --- |
| reader | 8 | 20.2% | ± 6.6 |
| skipper | 5 | 9.3% | ± 4.1 |

- Other plots work the same way, except Scanpath and Recurrence Plot, which show one person.
- Do not compare totals, because a total grows with the number of people. [AOI Timeline](/docs/visualizations/aoi-timeline/#two-groups) and [Transition Matrix](/docs/visualizations/transition-matrix/#two-groups) show a total at first. Pick a mean or a share there.
- On the board, both plots [share one scale](/docs/visualizations/#shared-scales). Exported figures do not. Before you export, type the same **Scale max** into both, at least as large as the largest dot in either plot.

## What you may claim

The plots describe the people in your study. They do not show that the groups differ in general.

| You may write | Two plots do not show |
| --- | --- |
| "The 8 readers gave the women's faces 20.2% of their fixation time on average, the 5 skippers 9.3%." | That readers in general look longer. This needs a [test](#where-to-test) |
| "Readers looked longer at the faces." | That reading captions is the reason. Nobody was assigned to a group, so the groups can differ in other ways |

Choose the AOI and the metric before you look at the plots. The example breaks this rule. The painting was shown with three tasks and has 8 AOIs, which makes 24 comparisons. This one was picked because its difference is large. In 24 tests at the 5% level, about one comes out significant by chance, even if the groups do not differ.

### What the confidence interval says

The whiskers are the 95% [confidence interval](/docs/guide/words/#confidence-interval) of the mean of one group: if the study were repeated 100 times, about 95 of these ranges would hold the true mean.

- It does not show how much the people differ from each other. For that, set **Statistical overlay** to *Mean ± SD* or *Boxplot*.
- It is not the interval of the difference between the groups. Intervals that overlap do not show that the groups are equal (Cumming & Finch, 2005).
- With few people, the interval is wide. With few people and many zeros, it is only approximate.
- If the same people are in both plots, for example with two tasks, the two intervals do not answer your question. What counts then is the change within each person.

### One value per participant

A test needs one value per participant, not one per fixation. The fixations of one person resemble each other, so 100 fixations of 5 people are not 100 observations.

With *Fixation duration* and *Visit duration*, the mean in AOI Comparison is over [single fixations or visits](/docs/methods/counting/#across-participants), not over participants. The exported table has one value per participant, unless you export time bins or one row per occurrence of an event. Test these values per participant.

### Who is missing from a mean

Compare n with the size of the group before you compare means. With *Time to first fixation*, people who never looked are not in the mean. On *Visitor face* in the same two plots:

| Group | Looked at the face | Mean time to first fixation |
| --- | --- | --- |
| reader | 5 of 8 | 8002 ms |
| skipper | 3 of 5 | 6979 ms |

The skippers seem faster, but 2 of the 5 never looked. Beside such a mean, report *Was fixated*, the percentage of people who looked. Dwell time and counts are different: people who never looked are in their mean as 0.

People with no value in the column *Group* are in neither plot. Other reasons are under [Missing participants and values](/docs/guide/missing-data/).

## Where to test

1. Click **Export**, then **Metrics…**, and export the metric for all participants in [one table](/docs/export/metric-data/).
2. The exported table has no column for the group. [Add it](/docs/export/metric-data/#add-groups-ages-and-other-variables) from your own table, matched by `Participant`.
3. In a statistics program, run a test of [two groups](/docs/guide/statistics/#two-groups-in-r). That page tests this example in R. For the same people with two tasks, use a [paired test](/docs/guide/statistics/#the-same-people-on-two-stimuli).

Then see [what to report](/docs/guide/paper/#what-to-report).

## Check

- **Participants** offers *Group: reader* with 8 people and *Group: skipper* with 5.
- The two plots have the same stimulus, metric and time range. They differ only in the group.
- The row *Women faces* shows n = 8 and 20.2% in one plot, n = 5 and 9.3% in the other.

## Reference

Cumming, G., & Finch, S. (2005). Inference by eye: Confidence intervals and how to read pictures of data. *American Psychologist*, 60(2), 170-180. https://doi.org/10.1037/0003-066X.60.2.170
