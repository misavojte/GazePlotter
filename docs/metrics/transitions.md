# AOI transitions, transition probability and returns

A transition is a step of gaze from one fixation to the next, or from one visit to the next, named by the Area of Interest (AOI) gaze left and the AOI it reached. A visit is one or more fixations in a row on one AOI. Each metric on this page gives one value per participant for every ordered pair of AOIs, so A to B and B to A are two values.

| Metric | One value, for the pair A to B | Unit | A participant who never looked at A | Command-line id |
| --- | --- | --- | --- | --- |
| [Transitions](#transitions) | the number of steps from A to B | count | 0 | `transitionCount` |
| [Transition probability](#transition-probability) | the share of the steps out of A that went to B | % | no value | `transitionProbability` |
| [Transition relative frequency](#transition-relative-frequency) | the share of all the participant's steps that went from A to B | % | 0, or no value if the participant made no step at all | `transitionRelativeFrequency` |
| [Mean transition dwell time](#mean-transition-dwell-time) | the mean time spent on A just before a step to B | ms | no value | `transitionDwellMean` |
| [Transition dwell sum](#transition-dwell-sum) | the total time spent on A just before the steps to B | ms | 0 | `transitionDwellSum` |
| [Returns](#returns) | how often gaze went from A to B and straight back to A | count | 0 | `returnCount` |

By default, the pairs also include No AOI (gaze on the stimulus but on no AOI). Where it can occur, they also include Outside the stimulus (gaze off the picture or video). A participant without any fixation on the stimulus has no value in any of the six metrics. Metric Timeline is the [one exception](/docs/methods/counting/#empty-and-0).

On this page: [an example with all six](#one-sequence-all-six-metrics), [what a step is](#count-mode), [fixations in no AOI](#fixations-in-no-aoi), [overlapping AOIs](#one-aoi-per-fixation), the six metrics in the table above, [other plots than Transition Matrix](#one-value-per-aoi-or-one-number).

## One sequence, all six metrics

A participant makes five fixations: A (200 ms), A (300 ms), A (100 ms), B (250 ms), A (400 ms). **Count mode** decides what a step is. With *Fixation pairs* there are four steps: A to A twice, A to B, B to A. With *Visit changes* the first three fixations are one visit of 600 ms, and there are two steps: A to B and B to A.

| Metric | A to A, fixation pairs | A to B, fixation pairs | B to A, fixation pairs | A to B, visit changes | B to A, visit changes |
| --- | --- | --- | --- | --- | --- |
| Transitions | 2 | 1 | 1 | 1 | 1 |
| Transition probability | 66.7% | 33.3% | 100% | 100% | 100% |
| Transition relative frequency | 50% | 25% | 25% | 50% | 50% |
| Mean transition dwell time | 250 ms | 100 ms | 250 ms | 600 ms | 250 ms |
| Transition dwell sum | 500 ms | 100 ms | 250 ms | 600 ms | 250 ms |
| Returns | 0 | 1 | 0 | 1 | 0 |

The last fixation has no step after it, so its 400 ms are in neither dwell metric.

## Count mode

**Count mode** decides whether staying in an AOI counts as a step.

- *Fixation pairs* (default): every two consecutive fixations are a step, also two on the same AOI. A step from an AOI to itself is a self-transition.
- *Visit changes*: consecutive fixations on one AOI are first joined into a visit. There are no self-transitions.

To ask where gaze goes next, take *Visit changes*. Take *Fixation pairs* when staying in an AOI matters too. With *Fixation pairs*, self-transitions are often a large part of all steps: in the demo study, on *Yarbus Remember clothes*, they are 156 of the 375 transitions of all 13 participants.

Saccades, blinks and lost gaze between two fixations do not break the sequence, however long they last: the two fixations still form a step, and a visit goes on. When a time range takes every occurrence of an event (each time the event happened), no step goes from one occurrence to the next. The steps of all occurrences are added up, and the shares are computed from these sums.

## Fixations in no AOI

**Fixations in no AOI** decides whether fixations on No AOI and Outside the stimulus are in the sequence.

- *Keep* (default): these fixations stay in the sequence. No AOI and Outside the stimulus are two different places, so a step from one to the other is a transition.
- *Skip Outside the stimulus*: fixations off the picture or video are taken out. This option is offered only if the study has a picture or video of known size.
- *Skip*: all fixations on No AOI and Outside the stimulus are taken out. A, No AOI, B becomes one step from A to B. With *Visit changes*, A, No AOI, A becomes one visit.

Take *Skip* when the AOIs are small objects on a background that gaze must cross, such as labels on a map, and the question is the order of the objects.

An [AOI selection](/docs/workspace/aoi-library/#aoi-selections) counts fixations on the AOIs it leaves out as No AOI. With *Skip*, these fixations are taken out too, and gaze that crossed them makes a direct step.

What is taken out has no row and no column in the matrix: its cells are empty, not 0. **AOIs only** in a plot works differently. It hides the rows and columns of No AOI and Outside the stimulus and changes no value. The defaults of the other sequence metrics are under [Metrics](/docs/metrics/#fixations-in-no-aoi).

## One AOI per fixation

In the transition metrics, each fixation counts on one AOI only: the one it was on longest. The full rule, with ties and No AOI, is under [Which AOI a fixation counts on](/docs/methods/counting/#which-aoi-a-fixation-counts-on).

The transition metrics are not computed on a stimulus where two shown AOIs share a fixation, that is, both hold it at the same time. This happens, for example, when two outlines overlap. A fixation that passes from one AOI to the next is not shared. GazePlotter checks all participants and the whole recording, whatever the plot shows.

The plot then names the pair that shares the most fixations, for example "Legend and Visualization share 6 fixations. This plot needs one AOI per fixation." Pick an AOI selection without one of the two. [Metrics that are not computed](/docs/metrics/#metrics-that-are-not-computed) says how to find the fixations.

A fixation without a gaze position cannot be judged by an outline. On a stimulus where an AOI counts by outlines, such a fixation is left out of the sequence, unless your file marks it on an AOI that counts by marks. The fixations before and after the left-out one then form a step.

## Transitions

Transitions is the number of steps from one AOI to another.

- Unit: count.
- At the edge of a time range or bin: in the sequence if any part is inside. A step counts only if both of its fixations are in the sequence. When the edge falls between the two fixations, the step is in neither bin, so the bins can add up to less than the total.
- Overlapping AOIs: [not computed](#one-aoi-per-fixation) where two shown AOIs share a fixation.
- No value when: the row or column is [taken out](#fixations-in-no-aoi), or the AOI [cannot be known for the participant](/docs/methods/counting/#empty-and-0). A pair that never occurred is 0.
- Across participants: Transition Matrix and AOI Timeline show the total over all participants by default. A total grows with the number of participants, so do not compare totals of groups of different size. For the mean per participant, zeros included, set **Across participants** to *Mean (average)* in the metric's settings. Other plots and the export use one value per participant.
- Parameters: [Count mode](#count-mode), [Fixations in no AOI](#fixations-in-no-aoi).

In the demo study, on *Yarbus Remember clothes*, the 13 participants together made 27 visit changes from *Women faces* to *Women bodies* and 23 back.

## Transition probability

Transition probability is the share of the steps out of one AOI that went to a given AOI. Each row of the matrix is divided by its own sum.

> Transition probability from A to B = 100 × n(A, B) / n(A)

n(A, B) is the number of steps from A to B. n(A) is the number of all steps out of A: to any AOI, to No AOI, to Outside the stimulus, and to A itself. With **Step** 1, every row that has values adds up to 100%. With **AOIs only**, the visible cells of a row can add up to less, because the hidden columns keep their share.

- Unit: %.
- At the edge of a time range or bin: in the sequence if any part is inside.
- Overlapping AOIs: [not computed](#one-aoi-per-fixation) where two shown AOIs share a fixation.
- No value when: the participant made no step out of A. The whole row A is then empty. The row is also empty where the AOI [cannot be known for the participant](/docs/methods/counting/#empty-and-0). A participant who left A, but never for B, has 0.
- Across participants: the mean of the participants' percentages. Each participant weighs the same, however many steps they made. Participants who never left A are not in the mean of row A, so the rows of one matrix can rest on different people.
- Parameters: [Count mode](#count-mode), **Step** (1 to 10, default 1), [Fixations in no AOI](#fixations-in-no-aoi).

In the demo study, on *Yarbus Remember clothes*, with *Fixation pairs*, the mean probability of a step from *Women faces* to *Women bodies* is 56.5%. All 13 participants are in this mean. Only 7 of them are in the mean of the row *Visitor face*.

### Transition probability at step 2 and more

Keep **Step** at 1 unless your question is about a Markov model. In a paper, call the values of a higher step predicted.

With **Step** k, the value is the probability of being on B after k steps, predicted from the one-step probabilities: the matrix P of one-step probabilities is raised to the power k (P × P for step 2). This is a first-order Markov chain, which assumes that the next AOI depends only on the current one.

- The value is a prediction. GazePlotter does not count what was observed k steps later.
- A row can add up to less than 100%. The rest is the probability that the sequence ended before k steps.
- Over a group, the matrix of each participant is raised to the power k first, and the results are averaged.

> A participant looks at A, B, A, C and stops. From A, half of the steps go to B and half to C. From B, all go to A. There is no step out of C. At step 2, the row of A reads 50% for A and 0% for B and C. The missing 50% are the paths that went to C and ended.

## Transition relative frequency

Transition relative frequency is the share of all the participant's steps that went from one AOI to another. The whole matrix adds up to 100% per participant.

> Transition relative frequency from A to B = 100 × n(A, B) / N

n(A, B) is the number of steps from A to B. N is the number of all the participant's steps.

- Unit: %.
- At the edge of a time range or bin: in the sequence if any part is inside.
- Overlapping AOIs: [not computed](#one-aoi-per-fixation) where two shown AOIs share a fixation.
- No value when: the participant made no step at all, for example with a single fixation. Also where the AOI [cannot be known for the participant](/docs/methods/counting/#empty-and-0). A pair that never occurred is 0.
- Across participants: the mean of the participants' percentages, zeros included.
- Parameters: [Count mode](#count-mode), [Fixations in no AOI](#fixations-in-no-aoi).

Relative frequency tells how common a pair is among all steps of the participant. Probability tells what follows once gaze is on A. If gaze left A once in 100 steps, the step it took has a probability of 100% and a relative frequency of 1%.

## Mean transition dwell time

Mean transition dwell time is the mean time gaze spent on A just before each step from A to B. With *Fixation pairs*, the time is the duration of the one fixation before the step. With *Visit changes*, it is the summed duration of the fixations of the visit before the step. The saccades, blinks and lost gaze between these fixations are not added.

Each fixation counts with its full length, also one that a moving outline covers only in part.

- Unit: ms.
- At the edge of a time range or bin: in the sequence if any part is inside, with its full length. A visit keeps only the fixations that are at least partly inside.
- Overlapping AOIs: [not computed](#one-aoi-per-fixation) where two shown AOIs share a fixation.
- No value when: the participant never went from A to B, or the AOI [cannot be known for the participant](/docs/methods/counting/#empty-and-0).
- Across participants: the mean of one value per participant. Those who never went from A to B are left out, so each cell can rest on different people. For a total over participants, use [Transition dwell sum](#transition-dwell-sum).
- Parameters: [Count mode](#count-mode), [Fixations in no AOI](#fixations-in-no-aoi).

It is not [Visit duration](/docs/metrics/durations/#visit-duration). The visits on A are split by where gaze went next. The last visit of a recording is in no cell, because no step follows it.

## Transition dwell sum

Transition dwell sum is the total time gaze spent on A just before the steps from A to B. It adds up the times that [Mean transition dwell time](#mean-transition-dwell-time) averages. A new study does not list it: add it in the [metric library](/docs/metrics/#add-or-change-a-metric).

- Unit: ms.
- At the edge of a time range or bin: in the sequence if any part is inside, with its full length. A visit keeps only the fixations that are at least partly inside.
- Overlapping AOIs: [not computed](#one-aoi-per-fixation) where two shown AOIs share a fixation.
- No value when: the row or column is [taken out](#fixations-in-no-aoi), or the AOI [cannot be known for the participant](/docs/methods/counting/#empty-and-0). A pair that never occurred is 0.
- Across participants: Transition Matrix and AOI Timeline show the total by default, as for [Transitions](#transitions).
- Parameters: [Count mode](#count-mode), [Fixations in no AOI](#fixations-in-no-aoi).

## Returns

Returns is the number of times gaze went from A to B and straight back to A. It is counted in the cell A to B.

- Unit: count.
- At the edge of a time range or bin: in the sequence if any part is inside. A return counts only if all its fixations are in the sequence.
- Overlapping AOIs: [not computed](#one-aoi-per-fixation) where two shown AOIs share a fixation.
- No value when: the row or column is [taken out](#fixations-in-no-aoi), or the AOI [cannot be known for the participant](/docs/methods/counting/#empty-and-0). A pair without a return is 0.
- Across participants: Transition Matrix and AOI Timeline show the total by default, as for [Transitions](#transitions).
- Parameters: [Count mode](#count-mode), [Fixations in no AOI](#fixations-in-no-aoi).

**Count mode** changes what a return is:

- With *Visit changes*, the stay on B can have any number of fixations. A, B, B, A is a return.
- With *Fixation pairs*, the stay on B must be a single fixation. A, B, B, A is not a return.

The usual choice is *Visit changes*, which the ready-made *Returns* of a new study uses. A Returns metric that you add yourself starts with *Fixation pairs*.

Returns can overlap: A, B, A, B is one return for A to B and one for B to A. Coming back by another way, as in A, B, C, A, is not a return. Two fixations in a row on one AOI are never a return.

In the demo study, on *Yarbus Remember clothes*, the 13 participants together went from *Women bodies* to *Women faces* and straight back 14 times, counted with *Visit changes*. The demo study does not list Returns, so [add the metric](/docs/metrics/#add-or-change-a-metric) to see it there.

## One value per AOI or one number

A transition metric can also give one value per AOI, or one number per participant. [Add the metric](/docs/metrics/#add-or-change-a-metric) from a plot that draws the form you need, and choose the form under **What this produces**.

| Form | What it gives | Plots of the whole range | Plot in time bins |
| --- | --- | --- | --- |
| **AOI matrix** | every pair of AOIs | Transition Matrix | none |
| **Self-transitions** | for each AOI, the value from the AOI to itself | AOI Comparison | AOI Timeline |
| **From an AOI** | the values from one chosen AOI to each AOI | AOI Comparison | AOI Timeline |
| **To an AOI** | the values from each AOI to one chosen AOI | AOI Comparison | AOI Timeline |
| **One transition** | the value of one pair | Stimulus Comparison, Metric Matrix, Metric Correlation | Metric Timeline |
| **Matrix summary** | one number from all pairs | Stimulus Comparison, Metric Matrix, Metric Correlation | Metric Timeline |

**Matrix summary** has two settings:

- **Summarize by**: *Sum*, *Mean*, *Max* or *Min* for Transitions, Transition dwell sum and Returns. The other three metrics offer only *Max* and *Min*, because their values cannot be added up.
- **Exclude self-transitions**: off by default. With *Visit changes*, every self-transition cell is 0 or empty. Turning the setting on then leaves *Sum* and *Max* as they are, but can raise *Mean* and *Min*.

A summary leaves out empty cells, such as the row and column that *Skip* takes out. Cells with 0 stay in, so *Mean* falls with every pair of AOIs that never occurred.

A new study lists two such numbers, *Transitions* and *Returns*: the number of switches and the number of returns per participant. Both use *Visit changes* and **Summarize by** *Sum*, with **Exclude self-transitions** on. With the default *Keep*, switches to and from No AOI and Outside the stimulus count too. To count only switches between AOIs, set **Fixations in no AOI** to *Skip*.

Participants with longer recordings make more transitions. For a rate, divide by [Trial duration](/docs/metrics/durations/#trial-duration) in the exported table, or use Transition relative frequency.

## What GazePlotter does not compute

GazePlotter does not compute transition entropy, and does not test whether two transition matrices differ. For both, [export](/docs/export/metric-data/) the values and compute them in R or Python. Transition entropy of AOI sequences is defined in Krejtz et al. (2015).

Varjo and time-series CSV files hold no fixations: each run of samples on one AOI is read as one fixation. With these files, use *Visit changes* and report visits, not fixations. OGAMA files hold no times, so the two dwell metrics have no meaning for them.

## References

Krejtz, K., Duchowski, A., Szmidt, T., Krejtz, I., González Perilli, F., Pires, A., Vilaro, A., & Villalobos, N. (2015). Gaze transition entropy. *ACM Transactions on Applied Perception*, 13(1), 1-20. [https://doi.org/10.1145/2834121](https://doi.org/10.1145/2834121). It models AOI transitions as a Markov chain.
