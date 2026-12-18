# Scanpath similarity metrics

A scanpath similarity metric gives one number for every pair of participants: how alike their gaze was on one stimulus. GazePlotter computes four. Two compare the order of Areas of Interest (AOIs) as strings of letters, one compares the transitions between AOIs, and one compares heatmaps.

| Metric | Compares | Does order count? | Needs | Command-line id |
| --- | --- | --- | --- | --- |
| [Levenshtein similarity](#levenshtein-similarity) | the strings, by the number of edits that turn one into the other (string edit distance) | yes, the whole order | AOIs | `scanpathLevenshteinSimilarity` |
| [Needleman-Wunsch similarity](#needleman-wunsch-similarity) | the strings, by the AOIs they have in common in the same order, as in ScanGraph | yes, the whole order | AOIs | `scanpathNeedlemanWunschSimilarity` |
| [Transition similarity](#transition-similarity) | how often gaze went from which AOI to which | only from one step to the next | AOIs | `transitionSimilarity` |
| [Heatmap overlap](#heatmap-overlap) | where the fixation time lies on the stimulus | no | gaze positions | `heatmapOverlap` |

All four go from 0 to 1, where 1 means no difference in what the metric compares. The metrics do not share a scale: 0.5 in one does not mean the same as 0.5 in another.

On this page: [which metric to use](#which-similarity-metric-to-use), [rules for all four](#rules-for-all-similarity-metrics), [how a scanpath becomes a string](#scanpath-string-encoding), the four metrics in the table above, [participants without a fixation](#participants-without-a-fixation-on-the-stimulus), [matrix or network](#similarity-as-a-matrix-or-a-network).

## Which similarity metric to use

The usual choice is Levenshtein similarity. String edit distance is one of the most frequently used ways to compare scanpaths (Doležalová & Popelka, 2016), and a new [Scanpath Similarity](/docs/visualizations/scanpath-similarity/) plot starts with it.

- If only the order of the AOIs matters, turn **Collapse consecutive AOIs** on.
- If the number of fixations in a row on an AOI should count too, leave it off. This is the default.

For other questions, take another metric:

- To get the values of the ScanGraph tool, take Needleman-Wunsch similarity.
- To compare the steps between AOIs, whenever they came, take Transition similarity.
- Without AOIs, or if only the places matter, take Heatmap overlap.

Choose before you look at the results, because the metrics can disagree. In the demo study, on *Yarbus Remember clothes*, with the ready-made metrics:

| Metric | Most alike pair | Least alike pair |
| --- | --- | --- |
| Levenshtein similarity, not collapsed | Luca and Jonas, 0.545 | Margot and Aoife, 0.194 |
| Needleman-Wunsch similarity, not collapsed | Luca and Jonas, 0.636 | Margot and Aoife, 0.222 |
| Transition similarity | Luca and Bence, 0.837 | Joost and Bence, 0.122 |
| Heatmap overlap | Luca and Aoife, 0.621 | Mateusz and Inês, 0.263 |

## Rules for all similarity metrics

- Each pair has one value, whichever participant is named first. Nobody is compared with themselves: the plot leaves the diagonal empty, and the long format of the export has no row for it.
- Values are rounded to three decimals. Thresholds, the order by similarity and the export use the rounded values.
- There is no value per participant, no mean over pairs, and no value over time. The metrics cover the whole time range and are drawn only in [Scanpath Similarity](/docs/visualizations/scanpath-similarity/).
- When a time range takes every occurrence of an event, Levenshtein, Needleman-Wunsch and Transition similarity are not computed. Choose one occurrence. Heatmap overlap makes one map from all occurrences.
- The three AOI metrics are not computed on a stimulus where two shown AOIs hold the same fixation at the same time. The plot names the two AOIs and how many fixations they share. Pick an [AOI selection](/docs/workspace/aoi-library/#aoi-selections) without one of the two, or see [Metrics that are not computed](/docs/metrics/#metrics-that-are-not-computed). Heatmap overlap reads no AOIs.

Two unrelated scanpaths rarely have a similarity of 0, because they share AOIs or places by chance. GazePlotter does not compute a chance level, and does not test whether one group is more alike than another. Compare pairs of one stimulus and one metric with each other, not with 0.

## Scanpath string encoding

Levenshtein and Needleman-Wunsch similarity first write each participant's fixations as a string, one letter per fixation.

- Each AOI has its own letter: A for the first AOI of the stimulus, B for the second, and so on. After Z come other characters, so more than 26 AOIs can be told apart too.
- A fixation takes the letter of [the AOI it was on longest](/docs/methods/counting/#which-aoi-a-fixation-counts-on).
- A fixation on No AOI is `-`. A fixation Outside the stimulus is `+`. AOIs that an AOI selection leaves out count as No AOI.
- On a stimulus where an AOI counts by outlines, a fixation without a gaze position is left out, unless your file marks it on an AOI that counts by marks.
- The duration of a fixation is not in the string. A long fixation and a short one are one letter each.

Two settings change the strings:

- **Fixations in no AOI**: applied first.
  - *Skip Outside the stimulus* (default): `-` stays, `+` is taken out. Where Outside the stimulus cannot occur, this works as *Keep*.
  - *Keep*: both stay.
  - *Skip*: both are taken out.
- **Collapse consecutive AOIs**: off by default. When on, equal letters in a row become one, so AAAB becomes AB. With *Skip*, A, No AOI, A then becomes A.

At the edge of a time range, a fixation is in the string if it starts inside. It then counts as a whole, including its part after the range.

To see the strings, use the [ScanGraph export](/docs/export/scangraph/). It writes the same strings as these metrics when its **Fixations in no AOI** and **String form** match the metric's settings. The export always covers all AOIs, all participants and whole recordings.

## Levenshtein similarity

Levenshtein similarity compares two scanpath strings by their edit distance: the smallest number of letters to insert, delete or replace to turn one string into the other. The distance is divided by the length of the longer string and subtracted from 1.

> Levenshtein similarity = 1 − d / max(n₁, n₂)

d is the edit distance, n₁ and n₂ are the lengths of the two strings.

> ABAC and ABC differ by one deletion, so d = 1. The longer string has 4 letters. The similarity is 1 − 1 / 4 = 0.75.

- Unit: none, from 0 to 1.
- At the edge of a time range: in the sequence if it starts inside.
- Overlapping AOIs: [not computed](#rules-for-all-similarity-metrics) where two shown AOIs share a fixation.
- No value when: both strings are empty. Also when AOIs count by outlines and, for one of the two participants, it is [not known where on the screen the picture was shown](/docs/methods/counting/#empty-and-0). If only one string is empty, the value is 0.
- Across participants: one value per pair, never averaged.
- Parameters: **Collapse consecutive AOIs**, **Fixations in no AOI**, both under [Scanpath string encoding](#scanpath-string-encoding).

All replacements cost the same, so two neighboring AOIs are as different as two distant ones. ScanMatch (Cristino et al., 2010) can weigh AOIs by how alike they are, and MultiMatch (Dewhurst et al., 2012) compares shape, length, direction, position and duration. GazePlotter computes neither.

## Needleman-Wunsch similarity

Needleman-Wunsch similarity is the score of the best alignment of two scanpath strings, divided by the length of the longer one. It uses the weights of ScanGraph (Doležalová & Popelka, 2016): 1 for a match, −1 for a mismatch, 0 for a gap.

> Needleman-Wunsch similarity = s / max(n₁, n₂)

s is the score of the best alignment, n₁ and n₂ are the lengths of the two strings.

Because a gap costs nothing, the best alignment has no mismatch. The score is then the length of the longest common subsequence: the most letters that occur in both strings in the same order, with any others between them.

> ABCD and BCDA have B, C, D in common in the same order, so s = 3 and the similarity is 3 / 4 = 0.75. Their Levenshtein similarity is 0.5, because two edits are needed.

- Unit: none, from 0 to 1.
- At the edge of a time range: in the sequence if it starts inside.
- Overlapping AOIs: [not computed](#rules-for-all-similarity-metrics) where two shown AOIs share a fixation.
- No value when: both strings are empty. Also when AOIs count by outlines and, for one of the two participants, it is [not known where on the screen the picture was shown](/docs/methods/counting/#empty-and-0). If only one string is empty, the value is 0.
- Across participants: one value per pair, never averaged.
- Parameters: **Collapse consecutive AOIs**, **Fixations in no AOI**, both under [Scanpath string encoding](#scanpath-string-encoding).

The value is the parameter *p* of the ScanGraph article. A threshold chosen in GazePlotter therefore means the same in the ScanGraph tool, as long as the tool reads the same strings.

## Transition similarity

Transition similarity compares how often two participants went from each AOI to each other AOI. A transition is a step from one fixation or visit to the next. The similarity is the cosine of the two participants' matrices of [Transitions](/docs/metrics/transitions/#transitions).

> Transition similarity = Σ(a × b) / √(Σa² × Σb²)

a and b are the two participants' numbers of transitions for one pair of AOIs. Each sum runs over all pairs of AOIs.

> One participant looked at A, B, A, B: two transitions from A to B and one from B to A. The other looked at A, B, C: one from A to B and one from B to C. Only A to B is in both. The similarity is (2 × 1) / √((4 + 1) × (1 + 1)) = 2 / √10 = 0.632.

1 means the same mix of transitions, 0 means no transition in common. Only the proportions count, not how many transitions there were or when they came.

- Unit: none, from 0 to 1.
- At the edge of a time range: in the sequence if any part is inside.
- Overlapping AOIs: [not computed](#rules-for-all-similarity-metrics) where two shown AOIs share a fixation.
- No value when: one of the two participants has no transition. Also when AOIs count by outlines and, for one of the two, it is [not known where on the screen the picture was shown](/docs/methods/counting/#empty-and-0).
- Across participants: one value per pair, never averaged.
- Parameters:
  - **Count mode**: *Visit changes* (default) counts only moves between AOIs. *Fixation pairs* also counts staying in an AOI, so participants who stayed in the same AOIs look more alike. Transitions itself defaults to *Fixation pairs*.
  - **Fixations in no AOI**: *Keep* (default), *Skip Outside the stimulus* or *Skip*, as for [Transitions](/docs/metrics/transitions/#fixations-in-no-aoi).

A pair of AOIs without a value in one of the two matrices is left out of the sums. This happens for an AOI that is drawn only on one participant's video.

## Heatmap overlap

Heatmap overlap is the part of two participants' fixation time that lies in the same places, whatever the order. Each participant gets a [Fixation Heatmap](/docs/visualizations/fixation-heatmap/) of their own, divided by its sum so that it adds up to 1. The overlap adds up the smaller of the two values in every cell of the map. It is also called SIM or histogram intersection (Swain & Ballard, 1991; Bylinskii et al., 2019).

> Heatmap overlap = Σ min(a, b)

a and b are the two participants' shares of fixation time in one cell. The sum runs over all cells.

> One participant has 70% of the fixation time on the left and 30% on the right, the other 40% and 60%. The overlap is 0.4 + 0.3 = 0.7.

1 means identical maps, 0 means no common place.

- Unit: none, from 0 to 1.
- At the edge of a time range: only the part inside is added.
- Overlapping AOIs: no effect, AOIs are not read.
- No value when: one of the two participants has no fixation with a gaze position in the time range and on the map. Their whole row and column are empty.
- Across participants: one value per pair, never averaged.
- Parameters: **Radius R (0 = Auto)**, default 0: how far one fixation spreads on the map, in the units of the gaze positions, mostly pixels. *Auto* is the radius of the [Fixation Heatmap](/docs/visualizations/fixation-heatmap/).

A larger radius raises the values, so report it. In the demo study, on *Yarbus Remember clothes*, the mean over all 78 pairs is 0.27 with a radius of 40 pixels, 0.44 with Auto (75 pixels) and 0.61 with 150 pixels. With Auto, the [codebook](/docs/export/metric-data/#codebook) of a metric export gives the radius used on each stimulus where it differs.

The map covers the picture and one radius around it. Fixation time farther out is not counted. Without a picture, the map covers the area of everyone's fixations, without far outliers, and one radius around it.

The overlap compares positions, not content. If each participant has their own video, such as a screen recording, two people who looked at the same spot on the screen count as alike, even if the spot showed different things.

Many viewers look at the same central places, so values lie well above 0. To see groups, set **Order by** to *Similarity* in the matrix and raise **Scale min**.

## Participants without a fixation on the stimulus

A participant without any eye movement on the stimulus is not compared. A participant who has other eye movements there, but no fixation, stays in the matrix. So does a participant whose fixations were all taken out by **Fixations in no AOI** or by the time range. Their values are:

- Levenshtein and Needleman-Wunsch similarity: 0 with everyone whose string is not empty. This 0 does not mean a different scanpath.
- Transition similarity: empty.
- Heatmap overlap: empty if no fixation with a gaze position is left in the time range. **Fixations in no AOI** does not apply to Heatmap overlap.

Leave such participants out with a [participant selection](/docs/workspace/participant-library/#participant-selections).

## Similarity as a matrix or a network

[Scanpath Similarity](/docs/visualizations/scanpath-similarity/) draws the values as a matrix, or as a ScanGraph network in which two participants are joined if their similarity reaches a threshold. With **Threshold** on *Auto*, the network joins the most alike pairs, whatever the usual range of the metric is. For numbers outside GazePlotter, export the [metric data](/docs/export/metric-data/): one row per pair.

In a paper, report the metric, its settings, the AOIs, the time range and the number of participants. For Heatmap overlap, report the radius instead of the AOIs.

## References

Bylinskii, Z., Judd, T., Oliva, A., Torralba, A., & Durand, F. (2019). What do different evaluation metrics tell us about saliency models? *IEEE Transactions on Pattern Analysis and Machine Intelligence*, 41(3), 740-757. [https://doi.org/10.1109/TPAMI.2018.2815601](https://doi.org/10.1109/TPAMI.2018.2815601)

Chen, K.-T., Prouzeau, A., Langmead, J., Whitelock-Jones, R. T., Lawrence, L., Dwyer, T., Hurter, C., Weiskopf, D., & Goodwin, S. (2023). Gazealytics: A unified and flexible visual toolkit for exploratory and comparative gaze analysis. *2023 Symposium on Eye Tracking Research and Applications*, 1-7. [https://doi.org/10.1145/3588015.3589844](https://doi.org/10.1145/3588015.3589844). This tool also compares participants by their AOI transitions and by the overlap of their density maps.

Cristino, F., Mathôt, S., Theeuwes, J., & Gilchrist, I. D. (2010). ScanMatch: A novel method for comparing fixation sequences. *Behavior Research Methods*, 42(3), 692-700. [https://doi.org/10.3758/BRM.42.3.692](https://doi.org/10.3758/BRM.42.3.692)

Dewhurst, R., Nyström, M., Jarodzka, H., Foulsham, T., Johansson, R., & Holmqvist, K. (2012). It depends on how you look at it: Scanpath comparison in multiple dimensions with MultiMatch, a vector-based approach. *Behavior Research Methods*, 44(4), 1079-1100. [https://doi.org/10.3758/s13428-012-0212-2](https://doi.org/10.3758/s13428-012-0212-2)

Doležalová, J., & Popelka, S. (2016). ScanGraph: A novel scanpath comparison method using visualisation of graph cliques. *Journal of Eye Movement Research*, 9(4). [https://doi.org/10.16910/jemr.9.4.5](https://doi.org/10.16910/jemr.9.4.5)

Swain, M. J., & Ballard, D. H. (1991). Color indexing. *International Journal of Computer Vision*, 7(1), 11-32. [https://doi.org/10.1007/BF00130487](https://doi.org/10.1007/BF00130487)
