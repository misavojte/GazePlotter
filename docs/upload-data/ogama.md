# Open OGAMA scanpaths

Open [OGAMA](https://ogama.net) data in the browser from the text file of its similarity measurements, which holds each participant's scanpath as a string of letters.

The file has no times, only the order in which each participant fixated the AOIs (areas of interest). GazePlotter makes each fixation one step long. Every value that GazePlotter shows in ms, in plots and in exports, is then a number of fixations.

| Metric or plot | What it gives for OGAMA data |
| --- | --- |
| Fixation count, Visit count, Was fixated, AOIs fixated | usable: these need only the order |
| Transitions, Transition probability, Transition relative frequency, Returns, recurrence metrics | usable |
| Levenshtein, Needleman-Wunsch and Transition similarity | usable |
| Scarf Plot | the correct order. Set **Timeline** to *Ordinal* |
| Fixation duration, First fixation duration | always 1: do not use them |
| Absolute dwell time, Visit duration, Trial duration, Mean transition dwell time, Transition dwell sum | numbers of fixations, not times |
| Relative dwell time | the share of fixations, not of time |
| Time to first fixation | the number of fixations before the first one on the AOI |

If you need durations, load the fixations with their start and end as a [CSV file](/docs/upload-data/custom-csv/#start-and-end).

## Load the file

1. In OGAMA, open the **Scanpath Module**.
2. Check **display Levenshtein Distance calculation tools**.
3. Select **Use Areas of Interest to divide the stimulus picture into subsequences**.
4. Click **Export similarity measurements to data sheet**, pick **Sequence Similarity** and click **OK**.
5. Name the file after the stimulus, such as `Map.txt`. The stimulus name is the file name up to its first dot.
6. In GazePlotter, click **Import**, then **Choose files**, and pick the files of all stimuli at once. Do not open and save them in a spreadsheet first.
7. Check under **Data** in the panel: **Participants** lists the names from OGAMA, **Stimuli** has one per file, and **Areas of Interest** lists the letters.
8. Go on: [rename the letters](/docs/workspace/aoi-library/) to the names of your AOIs, [add groups](/docs/workspace/participant-library/#add-a-table) or [add a plot](/docs/workspace/#add-a-plot).

A letter is one AOI on all stimuli. If `A` means a different AOI on one stimulus, give it an AOI of its own there: see [Split](/docs/workspace/aoi-library/#split-move-and-delete).

## How the strings are read

- The column `Sequence Similarity` holds the participants, and the column `Scanpath string` their strings.
- Each character is one fixation on the AOI of that letter. `#`, `-` and `+` are a fixation in No AOI.
- A participant without a string is left out without a message.
- The similarity values in the file are not read. GazePlotter [computes its own](/docs/metrics/scanpath-similarity/).

> `AB#C-A` gives 6 fixations: 2 on A, 1 on B, 1 on C and 2 in No AOI. Trial duration is 6.

A [ScanGraph export](/docs/export/scangraph/) of GazePlotter has the same form and can be loaded back. With *Keep*, that export writes fixations outside the stimulus as `+`, so they come back as No AOI.

## What comes in

| Data | From the file |
| --- | --- |
| Pictures and videos | no, [attach the pictures](/docs/workspace/stimuli-library/#pictures-and-videos) |
| Fixations | their order, without times |
| Saccades | no |
| Blinks | no |
| Positions | no. Scanpath and Fixation Heatmap cannot be drawn, and AOIs that you draw count no fixation |
| AOIs | one letter per fixation. An AOI that nobody fixated is missing |
| Events | no. The data have no times at which an event could stand |
| Gaze samples | no |
| Time 0 | the first fixation. Each fixation is one step |
| Checked against | nothing: the import was not compared with OGAMA's own values |

## Messages

| Message | What to do |
| --- | --- |
| *Unknown file type*, or *No recording format reads ...* when a study is open | The file is not the export of similarity measurements, or its first lines were deleted. Export it again. |
| *Column Scanpath string not found in header* | The file was changed, for example by a spreadsheet. Export it again and load it unopened. |

Sample files of this and other formats are on [OSF](https://osf.io/j58v3).
