# Metrics Library Overview

The **Metrics Library** is GazePlotter's central engine for configuring, calculating, and managing eye-tracking metrics. Rather than hardcoding metric logic into specific visualizers, GazePlotter uses a unified Domain-Specific Language (DSL) that decouples mathematical calculations from the UI's display formats. 

This architecture allows you to instantiate, parameterize, and project quantitative eye-tracking metrics globally, making the same underlying data available to any compatible visualization or data export pipeline.

## Core Architecture

Every metric instance in GazePlotter is constructed from three distinct configuration layers:

1. **Base Recipe**: The core mathematical calculation performed on raw fixation data (e.g., summing fixation durations, counting transitions, or aligning scanpaths).
2. **Parameters**: Recipe-specific inputs that tune the calculation (e.g., transition mode, Markov step counts, or collapse consecutive AOIs).
3. **Data Projection**: Rules that reshape the raw outputs of a recipe into structures compatible with specific visualizations, including time-based windowing and binning.

## Output Shapes and Projections

Different plots require different dimensional formats. For example, a bar chart needs a list of values per Area of Interest (AOI), while a correlation plot needs single scalar values per participant. 

The projection layer defines how raw values computed by a recipe translate to these target shapes.

### Raw vs. Projected Shapes

Recipes calculate values into six canonical **Raw Shapes**:
- `scalar`: A single numerical value per participant (e.g., Recurrence Rate).
- `aoi-vector`: An array of values mapping to each active AOI slot (e.g., Dwell Time per AOI).
- `category-vector`: An array of values mapping to each eye-movement type (e.g., Eye-movement Count per type).
- `event-vector`: An array of values mapping to each event channel of the stimulus (e.g., Event Time per channel).
- `aoi-pair-matrix`: A 2D grid of values mapping transitions between AOI pairs (e.g., Transition Probability).
- `participant-pair-matrix`: A 2D grid representing pairwise comparisons between participants (e.g., Scanpath Similarity).

Projections act as a transformation tree, using **Leaf Projections** to reshape raw outputs into other shapes. The system supports the following leaf kinds:

| Leaf Projection Kind | Source Raw Shape | Output Shape | Description |
| --- | --- | --- | --- |
| `identity-scalar` | `scalar` | `scalar` | Passes the scalar value through directly. |
| `identity-aoi-vector` | `aoi-vector` | `aoi-vector` | Passes the AOI vector through directly. |
| `identity-category-vector` | `category-vector` | `category-vector` | Passes the eye-movement type vector through directly. |
| `identity-event-vector` | `event-vector` | `event-vector` | Passes the event channel vector through directly. |
| `identity-aoi-pair-matrix` | `aoi-pair-matrix` | `aoi-pair-matrix` | Passes the N×N transition matrix through directly. |
| `identity-participant-pair-matrix` | `participant-pair-matrix` | `participant-pair-matrix` | Passes the M×M similarity matrix through directly. |
| `pick-aoi` | `aoi-vector` | `scalar` | Extracts a single target AOI value from the vector. |
| `pick-any-fixation` | `aoi-vector` | `scalar` | Extracts the total stimulus-level value (any fixation). |
| `pick-category` | `category-vector` | `scalar` | Extracts a single eye-movement type value by displayed name. |
| `pick-event` | `event-vector` | `scalar` | Extracts a single event channel value by name. |
| `aggregate-aoi` | `aoi-vector` | `scalar` | Reduces the vector using `max` or `min` across AOIs. |
| `matrix-diagonal` | `aoi-pair-matrix` | `aoi-vector` | Extracts the diagonal cells (self-transitions) as a vector. |
| `matrix-row` | `aoi-pair-matrix` | `aoi-vector` | Extracts a row (outgoing transitions from a source AOI) as a vector. |
| `matrix-col` | `aoi-pair-matrix` | `aoi-vector` | Extracts a column (incoming transitions to a target AOI) as a vector. |
| `matrix-cell` | `aoi-pair-matrix` | `scalar` | Extracts a single transition cell (`fromAoi` &gt; `toAoi`) as a scalar. |
| `matrix-aggregate` | `aoi-pair-matrix` | `scalar` | Reduces all cells to a scalar using a reducer (`sum`, `mean`, `max`, `min`). |

> **Where the summary statistic lives**: For metrics built on a per-event sample (fixation duration, visit duration, eye-movement duration, event duration), the mean/median/max/min choice belongs to the projection that produces a **summary**. `pick-aoi`, `pick-any-fixation`, `pick-category` and `pick-event` each carry it, and it appears as a **Summary** control next to that projection's own settings. A vector projection carries no such choice: one value per AOI (or per eye-movement type) is always the mean of that slot's sample. If you need a median per AOI, project to **One AOI**; if you need the whole distribution, use AOI Comparison, whose beeswarm and overlay show it directly.

## Windowing and Binning Rules

A projection can also wrap a leaf projection in a temporal or ordinal window to compute time-series data. The window is defined by:
- **Bin**: The length of each time bin (e.g., 500 ms or 50 fixations).
- **Step**: The distance between the starts of consecutive bins. If the step equals the bin, the timeline is divided into adjacent, non-overlapping bins. If the step is smaller, the bins overlap and smooth the time series.

### Svelte-Side Frame Mathematics

GazePlotter projects fixations onto moving time windows with two independent signals: how much a fixation contributes, and which windows it belongs to.

1. **Sub-bin Overlap Duration (`frame.duration`)**:
   Computed as `min(fixation.end, window.end) - max(fixation.start, window.start)`. 
   This matches the legacy overlap math exactly. It is used for duration metrics (like `absoluteTime` and `relativeTime`) so a fixation crossing a window boundary contributes only its in-window portion, ensuring the sum of windowed values equals the total unwindowed dwell time.
   
2. **Membership (`windowMembership`)**:
   Which windows a fixation belongs to. Each metric declares its rule once, and a plain time range counts as a single window.
   - `'all'` (default): every window the fixation overlaps. Use it when a fixation can be split across windows, as clipped durations are, and for yes/no questions like "was this AOI looked at here".
   - `'own'`: only the window holding the fixation's midpoint. Use it when counting things that cannot be split (`fixationCount`, `movementCount`), so the per-window numbers still add up to the total when the windows do not overlap. A window that owns nothing reports 0, not missing data. Event Count deliberately uses `'all'` instead: it counts the occurrences ACTIVE in each window, a concurrency reading whose per-window values do not tile to a total.
   Metrics reporting additive totals must state their rule explicitly, and a contradictory choice is rejected when the metric is registered. An average must never use `'own'`: it would report no data for a window a fixation plainly covers.

3. **Zero-length segments**:
   A segment whose start equals its end (for example a one-sample AOI run in a time-series CSV) belongs to the window it lies in. On a cut between two windows it belongs to the window that starts there, so it is counted exactly once. At the recording's end it belongs to the range that reaches the end, so a range with **End** set to the recording's end counts what the same range with End on Auto counts. Event instants follow the same rule.

## Aggregating Across Participants

When a plot summarizes a whole group, it must combine each participant's value into a single result. Whether a given combination is meaningful is decided by the metric's **measurement class**. This is a scientific property of the quantity itself, not a setting you have to reason about:

- **Extensive (additive total)**: counts and durations (fixation count, dwell time, transition counts). These are physical totals, so across participants they can be shown as a **per-participant mean** or as a **cohort total** (a sum that grows with the group and tapers honestly as participants drop out of late time windows).
- **Intensive (normalized)**: rates, shares, probabilities, and averages (relative dwell time, mean fixation duration, transition probability, RQA measures). Each value is already normalized per participant, so across participants it is shown as a **mean**; a cohort total is not meaningful, because adding percentages or averages together has no physical interpretation.
- **Proportion**: a per-participant yes/no outcome (e.g. whether an AOI was fixated). Across participants this becomes the fraction of the group that met the condition (a rate), drawn as a proportional bar.
- **Group-level**: a quantity defined by a *pair* of participants (scanpath similarity). There is no per-participant value to combine; the comparison matrix is itself the across-participant result.

The measurement class determines which options a plot exposes. In a plot that reduces the group to one value per cell (AOI Timeline, Transition Matrix), an additive metric lets you pick a per-participant mean or a cohort total, while a normalized metric simply averages. You never have to choose an unsound combination, because only the meaningful options are offered.

## Fixations in no AOI

Every metric that reads fixations as a sequence has one setting, **Fixations in no AOI**, for the fixations in no AOI ([No AOI and Outside the stimulus](/docs/workspace/aoi-library#no-aoi-outside-the-stimulus-and-no-gaze-position)):

- *Keep*: each stays in the sequence as a step of its own. No AOI and Outside the stimulus are separate steps.
- *Skip Outside the stimulus*: fixations off the picture or video are taken out; No AOI stays a step.
- *Skip*: both are taken out.

Taking out comes before anything else the metric does with the sequence (visits, collapsing, recurrence, letters), so A, a fixation in no AOI, B reads as A, B. The default follows what the metric is for:

| Metrics | Default | Reason |
| --- | --- | --- |
| [Transitions](/docs/metrics/transitions), Returns, [Transition similarity](/docs/metrics/scanpath-similarity#transition-similarity) | Keep | They show where the gaze went, and looking away from the material is part of that. |
| [Levenshtein and Needleman-Wunsch similarity](/docs/metrics/scanpath-similarity), the [ScanGraph export](/docs/export/scangraph) | Skip Outside the stimulus | They compare the order of attention on the material. A glance off it is noise; the background of a picture is attention. |
| [RQA](/docs/metrics/rqa), also windowed in the Metric Timeline, and the [Recurrence Plot](/docs/visualizations/recurrence-plot) by AOI | Skip | One no-AOI state that recurs with itself inflates Recurrence Rate and Determinism. |

Skip Outside the stimulus is offered only where Outside the stimulus can occur: for a metric, on some stimulus of the study; for a Recurrence Plot, on its recording; for the ScanGraph export, on its stimulus. Elsewhere the choice is Keep or Skip, and Skip Outside the stimulus works as Keep. On a stimulus where Outside the stimulus cannot occur, every metric therefore gives the values of 1.11 at its default. A metric or plot saved with Skip Outside the stimulus still lists it where it works as Keep, and a sentence under the control says so.

A metric at its default stores no value for the setting. An unchanged scanpath similarity metric therefore shows Keep on a study without a picture or video of known size and acts as Skip Outside the stimulus once one is attached. A value other than the default shows on the metric's **Parameters** line: *Fixations in no AOI kept*, *Fixations in no AOI skipped* or *Outside the stimulus skipped*.

## Metrics That Are Not Computed

Two kinds of metric are not computed on a stimulus whose AOIs cannot give them what they need:

- **One AOI per fixation**: transition metrics, scanpath metrics (strings and similarity) and AOI recurrence metrics. Where two shown AOIs share fixations on a stimulus, a fixation would count for both, so these metrics stop there.
- **Known visibility of each AOI**: [Visible Time](/docs/metrics/durations#7-visible-time) and [Time to First Fixation](/docs/metrics/counts-latency#3-time-to-first-fixation-timetofirstfixation--ttff) with **From when the AOI is visible**. On a video stimulus where an AOI is counted by the marks in your file, the file does not say when that AOI was on screen; only outlines do, drawn in the [AOI Library](/docs/workspace/aoi-library) or read from an AOI file ([SMI BeGaze](/docs/upload-data/smi-begaze#aoi-files), [Tobii Pro Lab](/docs/upload-data/tobii-pro-lab#aoi-files)).

In place of the figure, the plot shows a message that names the AOIs concerned and suggests a fix. Plots and exports over several stimuli leave out only the stimuli concerned and say which. Other metrics, such as dwell time and fixation count, are computed as usual on the same stimulus.

What to do when you see the message:

- **AOIs share fixations**: to see where, open **Import** and unfold **Current data**, which lists them under **AOIs that share fixations**, or read **Shares** on an AOI's page in the [AOI Library](/docs/workspace/aoi-library#an-aois-page). Then make an [AOI selection](/docs/workspace/aoi-library#aoi-selections) that keeps only one AOI of each pair and pick it in the plot's **Areas of Interest** section. Fixations on the AOIs left out count as No AOI in that plot.
- **AOI visibility is not known**: either pick an AOI selection without that AOI, or draw the AOI's outlines on the video in the [AOI Library](/docs/workspace/aoi-library#video-stimuli) and, under **Counted by** on [its page](/docs/workspace/aoi-library#an-aois-page), choose **Inside the outlines drawn here**. Outlines say when the AOI is on screen, whether drawn or read from an AOI file; marks from your gaze file do not. An AOI counted by the marks in your file takes when it is shown from its own outlines on the video where it has them.

## Customizing the Metric Library

To manage the Metric Library, click **Edit metric library** in any collapsible Pane or the data export panel. Each metric card has **Edit**, **Duplicate** and **Delete** buttons; right-click a card for the same three at the pointer.

### Editing Metric Instances
1. **Select or Duplicate**: Select an existing metric in the left sidebar, or click **Duplicate** to use it as a template for a new custom metric.
2. **Set Parameters**: Configure recipe-specific fields (e.g., pick a transition mode, edit Markov step limits, or change the RQA minimum line length). Yes/no parameters, such as **Exclude self-transitions** and **Over time**, are checkboxes, and every parameter has its help text underneath. Once chosen, the metric picker in a pane lists the settings on a **Parameters** line, separated by semicolons.
3. **Choose Projection**: Select the target projection and determine whether it is non-windowed (Aggregate) or windowed (Binned). If windowed, configure the window and step sizes.
4. **Label and Save**: Provide a unique, descriptive label for the instance (e.g., "Absolute Dwell (1000ms bins / 200ms step)") and click **Save changes**. The new metric will instantly appear in all compatible dropdown selections in the workspace.
