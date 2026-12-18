# Scanpath Similarity plot: compare scanpaths in a matrix or ScanGraph

Scanpath Similarity is a plot that compares the gaze of every two participants on one stimulus. Each pair gets a score from 0 to 1. By default, the score says how similar the order was in which the two looked at the Areas of Interest (AOIs). You can draw the scores as a matrix or as a ScanGraph, a network in which similar participants are joined by lines.

On this page: [Reading the matrix](#reading-the-matrix), [Reading the ScanGraph](#reading-the-scangraph), [Find groups](#find-groups-of-similar-participants), [Settings](#settings), [Who is compared](#who-is-compared), [How it is computed](#how-it-is-computed), [Report](#report), [Reference](#reference).

![Scanpath Similarity matrix of 13 participants on the Yarbus Remember clothes stimulus: each cell holds the Levenshtein similarity of two participants, and darker cells are more similar.](/docs/images/scanpath-similarity.webp)

| | |
| --- | --- |
| Answers | Whose scanpaths are alike? Are there groups of people who looked in the same order? |
| Shows | One stimulus; all participants, a selection or a group, each compared with each |
| Metric | A [similarity metric](/docs/metrics/scanpath-similarity/); *Levenshtein similarity* by default, based on the string edit distance |
| Left out | Participants with no fixation on the stimulus, and those who [lack the event](/docs/visualizations/#who-is-left-out-by-a-time-range) that the time range needs. See [Who is compared](#who-is-compared) |
| Not drawn when | No participant is left; no metric is picked; two of the shown AOIs share a fixation (*Heatmap overlap* is drawn anyway); the plot is too small |

GazePlotter does not test whether a score is higher than chance.

## Reading the matrix

| Mark | Meaning |
| --- | --- |
| Cell | The score of the participant in the row and the participant in the column, written without the zero: *.55* is 0.55. Each pair appears twice |
| Color | The darker, the more similar. The scale runs from 0 to 1 unless you change it |
| Empty diagonal | Nobody is compared with themselves |
| Other empty cell | There is [nothing to compare](#who-is-compared) |

Compare the scores with each other, not with 0 or 1. Each metric has its own usual range, so do not compare scores of two metrics.

> In the demo study, on *Yarbus Remember clothes*, *Levenshtein similarity* of the 78 pairs runs from 0.194 (Margot and Aoife) to 0.545 (Luca and Jonas). *Heatmap overlap* of the same pairs runs from 0.263 to 0.621.

## Reading the ScanGraph

| Mark | Meaning |
| --- | --- |
| Circle | One participant. A blue circle is joined to at least one other, a grey one to nobody |
| Line | The two participants score at least p, the threshold. A thicker line is a higher score |
| Yellow circle with a red edge | A participant you highlighted, or a member of the highlighted clique |
| Blue circle with a red edge | A participant joined to a highlighted one |
| Distance between circles | No scale. Joined participants are drawn near each other; read the lines, not the distance |

A clique is a group in which every two members are joined. If A is joined to B and B to C, but A is not joined to C, the three are not a clique.

The figure does not show the metric, p or the number of participants. Write them in the caption. A name that does not fit is left out; make the plot larger.

### Clicking and hovering

- Click a name in the matrix or a circle in the ScanGraph to [highlight](/docs/visualizations/#highlight-by-name) the participant, and click again to undo. The highlight is exported with the figure.
- Hover a cell or a line to read the pair and its score to three decimals. Other plots mark the two participants too, see [linked hovering](/docs/visualizations/#linked-hovering).
- Hover a circle to see whom the participant is joined to, the most similar first.

## Find groups of similar participants

1. Pick the **Metric**. To compare the order of AOIs, keep *Levenshtein similarity*. If it should not matter how many fixations in a row fall on one AOI, pick the version with *collapsed* under its name.
2. Set **Order by** to *Similarity*. Similar people now stand side by side, and groups show as dark blocks along the diagonal.
3. Set **View** to *ScanGraph*. It joins the most similar pairs, by default at most 5% of all pairs.
4. Open **Highlight clique** to see the cliques, the largest first.
5. Change **Edge share** and see which groups stay. The groups depend on this setting, so report it.

> In the demo study, 5% of 78 pairs is 3.9, so three pairs are joined: Luca and Jonas (0.545), Margot and Jonas (0.500), Joost and Inês (0.457). The threshold p is therefore 0.457, and 3.8% of the pairs are joined. Luca, Jonas and Margot are not a clique, because Luca and Margot score only 0.41.

The plot cannot color participants by a group you already know, such as experts and novices. For such groups, [add a table](/docs/workspace/participant-library/#add-a-table) and draw one plot for each group, as in [Compare two groups](/docs/guide/compare-groups/).

## Settings

- **Metric**: what makes two people alike. Formulas and parameters are in [Scanpath similarity metrics](/docs/metrics/scanpath-similarity/).
  - *Levenshtein similarity* (default): few changes turn one sequence of AOIs into the other.
  - *Needleman-Wunsch similarity*: the same AOIs come in the same order, even with others between them. The ScanGraph tool uses this score.
  - Both come also with *collapsed* under the name: several fixations in a row on one AOI count as one.
  - *Transition similarity*: the two moved between the same AOIs, no matter when.
  - *Heatmap overlap*: the two looked at the same places for a similar share of the time. It needs gaze positions but no AOIs.
- **View**:
  - *Matrix* (default):
    - **Order by**: *Participant order* (default), or *Similarity*, which puts similar people side by side.
    - **Scale min** (0) and **Scale max** (*Auto*, which is 1). If your scores lie close together, set both near them to see the differences.
      - With **Scale min** above 0: **Below min color** (grey) for lower scores, and **Below min text** (off) to print them.
      - With **Scale max** set: **Above max color** (grey) and **Above max text** (off) do the same for higher scores.
    - **Color scale** (*Yellow to red*).
  - *ScanGraph*:
    - **Edge share** (5%): the largest share of pairs that is joined. A pair without a score is never joined and is not counted among the pairs. The field shows the share really joined. It can be lower than the one you typed, because only whole pairs are joined, and pairs with equal scores are joined all or none.
    - **Threshold** (0 to 1): p, the lowest score that joins two people. Empty (*Auto*) by default: **Edge share** then sets p, and the field shows it. A **Threshold** you type holds until you change **Edge share**.
    - **Min clique size** (2): smaller cliques are not listed in **Highlight clique**.
    - **Highlight clique** (*None*): marks one clique and the lines inside it. If the list offers only *None* although many people are joined, there are too many lines to find the cliques. Raise the threshold.
- **Areas of Interest**: *All* (default) or a saved [selection](/docs/workspace/aoi-library/#aoi-selections). Fixations on AOIs left out count as *No AOI*. This changes every metric except *Heatmap overlap*.

**Stimulus**, [**Participants**](/docs/visualizations/#participants) and the [time range](/docs/visualizations/#time-range) work as in every plot. If the range uses an event that happens several times, pick one occurrence, such as *1st*. Only *Heatmap overlap* can use *Every* occurrence.

## Who is compared

| The participant | What you see |
| --- | --- |
| has no fixation on the stimulus | Not in the plot, as in every other plot: they [count as not recorded](/docs/methods/counting/#empty-and-0) |
| lacks the event of the time range, or their recording ended before it | Not in the plot. The title says, for example, *N = 12 of 13* |
| has fixations on the stimulus, but none in the time range | *Levenshtein* and *Needleman-Wunsch similarity*: a row of zeros, with an empty cell where the other participant has none either. The other metrics: an empty row |
| has fixations, but none with a gaze position | *Heatmap overlap*: an empty row |
| has fixations, but no transition | *Transition similarity*: an empty row |

A row of zeros can mean that a person made no fixation in the range, not that they looked differently. Leave such people out with a [participant selection](/docs/workspace/participant-library/#participant-selections).

*Levenshtein* and *Needleman-Wunsch similarity* use only fixations that begin within the time range. *Transition similarity* also uses a fixation that began before the range, and *Heatmap overlap* adds the part of it inside the range. See [fixations at the edge of a time range](/docs/methods/counting/#fixations-at-the-edge-of-a-time-range).

When two AOIs share a fixation, the plot names them instead of drawing. Pick an AOI selection without one of them.

Varjo files and [time-series CSV files](/docs/upload-data/custom-csv/) give one fixation for each run of samples on one AOI. Their sequences are therefore always collapsed, whichever metric you pick.

## How it is computed

1. Each participant's fixations become a [string of letters](/docs/metrics/scanpath-similarity/#scanpath-string-encoding), one letter per fixation, the same letter for the same AOI. *Transition similarity* counts moves between AOIs instead, and *Heatmap overlap* makes a map for each participant.
2. Every two participants get a score, rounded to three decimals.
3. **Order by** *Similarity* uses average linkage. The two groups with the highest mean score are joined, again and again, until all are in one. The groups are then turned so that the most similar people stand next to each other. Pairs without a score count as 0 here.
4. In the ScanGraph, two people are joined if their score ≥ p. With *Auto*, p follows from **Edge share**:

```txt
pairs that may be joined = Edge share × number of pairs with a score, rounded down
p = score of the last of these pairs, counted from the highest down
```

If the next pair has the same score as the last one, p moves up to the next higher score, and neither of the two is joined. If no pair is then left, *Auto* still joins the closest pair.

Cliques are maximal: nobody else can be added to them. One person can be in several.

## Report

Give the metric with its parameters, the AOIs, the number of participants and the time range. For a ScanGraph, give p and the share of joined pairs. Name participants who had no fixations. To adapt, with numbers from the demo study:

> Scanpaths of 13 participants on Yarbus Remember clothes were compared by Levenshtein similarity of their AOI sequences, one letter per fixation, without fixations outside the picture. The scores of the 78 pairs ranged from 0.19 to 0.55. In the ScanGraph, pairs with a similarity of at least p = 0.457 were joined (3 of 78 pairs, 3.8%).

See [what to report](/docs/guide/paper/#what-to-report) for the rest.

## Reference

The ScanGraph view, its threshold p, the 5% of joined pairs and the cliques come from:

> Doležalová, J., & Popelka, S. (2016). ScanGraph: A novel scanpath comparison method using visualisation of graph cliques. *Journal of Eye Movement Research*, 9(4). [https://doi.org/10.16910/jemr.9.4.5](https://doi.org/10.16910/jemr.9.4.5)

The authors' own tool is at [eyetracking.upol.cz/scangraph](http://eyetracking.upol.cz/scangraph). To use it, export the strings with the [ScanGraph export](/docs/export/scangraph/). With *Needleman-Wunsch similarity* and the same strings, a threshold means the same in both tools.
