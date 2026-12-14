# AOI Transitions & Markov Metrics

AOI transition metrics describe the dynamics of eye movement, mapping how visual attention shifts from one Area of Interest (AOI) to another. In GazePlotter, these metrics are formulated as a 2D matrix representing transitions from a source AOI (row) to a target AOI (column).

## Output Shape and Projections Translation

All transition metrics output an `aoi-pair-matrix`: an N×N grid where N is the number of active AOIs plus two, the rows and columns after the AOIs being [No AOI and Outside the stimulus](/docs/workspace/aoi-library#no-aoi-outside-the-stimulus-and-no-gaze-position). Outside the stimulus has values only where it can occur, and an entry that **Fixations in no AOI** takes out has none either; its row and column hold no value, not zero, and plots leave them out. With GazePlotter's projection algebra you can translate this raw matrix into vectors or scalars, making transition metrics consumable by almost any visualization in the workspace.

### 1. Translating Matrix to Vector (`aoi-vector`)
You can project the N×N matrix into an array of values per AOI:
- **Self-Transitions (`matrix-diagonal`)**: Extracts the diagonal elements, representing the rate or probability of remaining within the same AOI on consecutive steps.
- **Outgoing Transitions (`matrix-row`)**: Extracts a single row for a specific source AOI. This outputs the transitions *from* that AOI to all other active AOIs.
- **Incoming Transitions (`matrix-col`)**: Extracts a single column for a specific target AOI. This outputs the transitions from all active AOIs *to* that target AOI.

> **Visualizer Compatibility**: Projecting a transition matrix into a vector allows you to select it in the [AOI Comparison](/docs/visualizations/aoi-comparison) plot (non-windowed) or the [AOI Timeline](/docs/visualizations/aoi-timeline) (windowed).

### 2. Translating Matrix to Scalar (`scalar`)
You can reduce the N×N matrix into a single numerical value:
- **Specific Transition Cell (`matrix-cell`)**: Extracts the value of a specific directional link (e.g., AOI A &gt; AOI B).
- **Matrix Aggregate (`matrix-aggregate`)**: Reduces the entire grid using a reducer (`sum`, `mean`, `max`, or `min`), optionally excluding diagonal self-transitions.

> **Visualizer Compatibility**: Projecting a transition matrix into a scalar allows you to select it in the [Metric Correlation](/docs/visualizations/metric-correlation) plot (non-windowed) or the [Metric Timeline](/docs/visualizations/metric-timeline) plot (windowed).

## Metric Recipes

GazePlotter provides six transition-based recipes:

### 1. Transitions (`transitionCount`)
The raw count of gaze shifts from a source AOI to a target AOI.

- **Raw Shape**: `aoi-pair-matrix`
- **Unit**: `count`
- **Measurement class**: Extensive (additive total). Across participants, counts default to a cohort total (the group's combined transitions) but can also be shown as a per-participant mean. Because counts are summable, reducing across matrix cells also allows a total or an average (not just `max`/`min`).

### 2. Transition Probability (`transitionProbability`)
The conditional probability of transitioning to a target AOI given that the gaze is currently on a source AOI.

- **Raw Shape**: `aoi-pair-matrix`
- **Unit**: `%`
- **Measurement class**: Intensive (normalized). The average probability matrix is computed across participants; a cohort total is not meaningful. Because a probability matrix is not additive, reducing across matrix cells offers only `max` and `min`.
- **Empty rows**: When a participant has no transitions out of a source AOI, that row has no value, and the participant drops out of the group mean for that row.
- **Step Parameter (`step`)**: k-step Markov transition probability.
  - `step = 1`: Direct probability matrix `P`.
  - `step = k > 1`: Computes the matrix power `P^k`, representing the probability of arriving at target AOI after exactly `k` transitions.

### 3. Mean Transition Dwell (`transitionDwellMean`)
The average duration (in milliseconds) spent in a source AOI before transitioning to a target AOI.

- **Raw Shape**: `aoi-pair-matrix`
- **Unit**: `ms`
- **Measurement class**: Intensive (normalized). A per-participant mean dwell, averaged across participants. For a group total, use Transition Dwell Sum instead.

### 4. Transition Relative Frequency (`transitionRelativeFrequency`)
The percentage share of all transitions occurring between specific AOI pairs, normalized against the total number of transitions across the entire stimulus.

- **Raw Shape**: `aoi-pair-matrix`
- **Unit**: `%`
- **Measurement class**: Intensive (normalized). Each cell is a per-participant share, averaged across participants; summing shares across participants or cells is not meaningful.

### 5. Transition Dwell Sum (`transitionDwellSum`)
The total time (in milliseconds) spent in a source AOI before each transition to a target AOI, summed over those transitions. In Fixation pairs mode each transition adds the duration of the fixation before it; in Visit changes mode, the duration of the visit before it.

- **Raw Shape**: `aoi-pair-matrix`
- **Unit**: `ms`
- **Measurement class**: Extensive (additive total). Across participants it defaults to a cohort total but can also be shown as a per-participant mean.

### 6. Returns (`returnCount`)
The count of looks there and back: gaze went from AOI A to AOI B and straight back to A. It is counted in the cell A → B, the row being where gaze set out from and came back to. This is the look-back that comparing two things makes; a plain transition count cannot tell it from passing through.

- **Raw Shape**: `aoi-pair-matrix`
- **Unit**: `count`
- **Measurement class**: Extensive (additive total). Across participants it defaults to a cohort total but can also be shown as a per-participant mean. Reduced across cells with `matrix-aggregate` and `sum`, it is the number of returns in the recording.
- **Count mode**: In *Visit changes* mode a stay on B of several fixations is one step, so A, B, B, A is a return; in *Fixation pairs* mode B must be a single fixation. A transition from an AOI to itself is never a return. The starter library has the visit reading, both per AOI pair (`returnCount-visit`) and as one number per trial (`returnCount-visit-total`: the sum over all pairs). The same total exists for visit transitions (`transitionCount-visit-total`, without the diagonal), the number of switches between AOIs.

## One AOI per fixation

A transition is a change of AOI between two consecutive fixations, so every fixation counts in exactly one AOI: the one it stayed in longest. A fixation that passes from A to B counts as A when it stayed longer in A, and on an exact tie as the AOI it entered first. It is a fixation in no AOI only when its time in no AOI is strictly longer than its time in any one AOI; it is then No AOI, or Outside the stimulus when it lies off the picture or video. The two are separate states.

When two shown AOIs share a fixation on a stimulus (their outlines overlap, or an AOI is shown together with another AOI it also counts, which its page in the [AOI Library](/docs/workspace/aoi-library#an-aois-page) lists under **Also counted in**), a fixation has no single AOI. Transition plots then stop on that stimulus and name the two AOIs and how many fixations they share. The message says what to do: pick a saved AOI selection where no two AOIs share fixations, or show the two AOIs in separate plots with a selection.

## Parameters

All transition recipes support a common **Count mode** parameter:

- **Fixation pairs** (default, `mode: 'fixation'`): Counts every consecutive fixation pair. If a participant makes three fixations in AOI A and then one in AOI B, the system registers two self-transitions (A &gt; A) and one outgoing transition (A &gt; B).
- **Visit changes** (`mode: 'visit'`): Collapses consecutive same-AOI fixations first. In the example above, the three fixations in AOI A are collapsed into a single visit. The system only registers one transition: Visit A &gt; Visit B. Self-transitions (A &gt; A) are eliminated.

All transition recipes also have **Fixations in no AOI** (default *Keep*; see [Fixations in no AOI](/docs/metrics#fixations-in-no-aoi)):

- *Keep*: a fixation in no AOI is a step like any other, counted in the row and column of No AOI or Outside the stimulus.
- *Skip Outside the stimulus*: fixations off the picture or video are left out before transitions are read, and Outside the stimulus has no row or column. Offered only where it can occur.
- *Skip*: every fixation in no AOI is left out, and neither entry has a row or column. A, a fixation in no AOI, B is a transition from A to B, and in *Visit changes* mode A, a fixation in no AOI, A is one visit to A. Use it when the AOIs are small objects on a background the gaze must cross, such as labels on a map, and the question is the order in which the objects were looked at.

A cell without a value is left out of matrix summaries (`matrix-aggregate`), so the mean or min of a metric set to *Skip* is taken over the AOI cells only. In 1.11 the skipped row and column held zeros for counts and entered the mean.

Where Outside the stimulus can occur, *Keep* counts No AOI and Outside the stimulus as different states. Counts between AOIs and one-step probabilities are as in 1.11. Transition probability with a step above 1 can differ, and so can returns in *Visit changes* mode that pass through both, since a move from No AOI to Outside the stimulus is now a transition.
