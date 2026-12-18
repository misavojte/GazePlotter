# Open Gazepoint Analysis exports

Open Gazepoint data in the browser from the CSV export of Gazepoint Analysis, one file with all gaze rows per participant.

Before you load the files, multiply the columns `TIME`, `FPOGS`, `FPOGD` and `BKDUR` by 1000 in every file. Gazepoint writes these times in seconds, and GazePlotter reads them as milliseconds: without the change, a fixation of 0.3 s shows as 0.3 ms. Counts and percentages are correct either way, as long as they cover the whole recording.

GazePlotter finds the columns by their names and does not check the version of Gazepoint Analysis.

## Load the export

1. In Gazepoint Analysis, select **Analyze Data**, **Export**, **Select CSV Data**. Include the columns [below](#columns).
2. Click **Export CSV data**. Each participant gets two files: one with all gaze rows, named such as `User 1_all_gaze.csv` or `P05-user.csv`, and one with the fixations only, such as `User 1_fixations.csv` or `P05-user-fix.csv`.
3. Check the file names. The participant's name is the part before the first `_`: `User 1_all_gaze.csv` gives *User 1*. A file name without `_` is used whole: `P05-user.csv` gives *P05-user.csv*. Rename such a file, for example to `P05_user.csv` to get *P05*.
4. In GazePlotter, click **Import**, then **Choose files**. Pick the files with all gaze rows of all participants, and leave out the files with the fixations only. With both, fixations can count twice, or each person becomes two participants.
5. Check under **Data** in the panel: **Participants** has one name per file, and **Stimuli** lists the names from `MEDIA_NAME`.
6. Go on: [attach the pictures and videos](/docs/workspace/stimuli-library/#pictures-and-videos), [add groups](/docs/workspace/participant-library/#add-a-table) or [add a plot](/docs/workspace/#add-a-plot).

## Columns

| Column | Content | Unit in the file | Needed |
| --- | --- | --- | --- |
| `TIME`, followed by a date in brackets | Time of the row | s | yes |
| `MEDIA_NAME` | Stimulus | none | yes |
| `FPOGS` | Start of the fixation | s | yes |
| `FPOGD` | Length of the fixation so far | s | yes |
| `FPOGID` | Number of the fixation | none | yes |
| `AOI` | The AOI (area of interest) the gaze is on | none | for AOIs |
| `FPOGV` | 0 where tracking was lost | none | recommended: without it, lost gaze counts as valid |
| `BKID`, `BKDUR` | Number and length of a blink | none, s | for blinks |

- A fixation runs from `FPOGS` to the `TIME` of its last row.
- A fixation has one AOI: the last one named in its rows. GazePlotter takes the whole cell as one AOI name.
- A row without a readable `TIME` or `FPOGS` is left out without a message.
- A blink starts and ends at the times of rows, so its times are approximate.

## What comes in

| Data | From the export |
| --- | --- |
| Pictures and videos | no, [attach the files](/docs/workspace/stimuli-library/#pictures-and-videos) |
| Fixations | yes, as Gazepoint detected them |
| Saccades | no |
| Blinks | yes, as the eye-movement type *Blink*. Time with lost tracking is *Invalid* |
| Positions | no. `FPOGX` and `FPOGY` are not read |
| AOIs | names per fixation. An AOI that nobody fixated is missing |
| Events | no, use an [event file](/docs/upload-data/events/#event-files) |
| Gaze samples | no |
| Time 0 | 0 on the file's clock, not the start of the stimulus |
| Checked against | nothing: the import was not compared with Gazepoint's own numbers |

### Time 0 of later stimuli

The clock of the file does not start again for each stimulus. For a stimulus shown after one minute, Time to first fixation and Trial duration include that minute.

- Compare durations and counts, not latencies.
- To count from the start of each stimulus, add an [event](/docs/upload-data/events/#event-files) at the moment the stimulus appeared, in ms on the clock of the file. Then pick that event at **Start** in the [time range](/docs/visualizations/#time-range).

### What needs positions

The export brings no positions, so Scanpath and Fixation Heatmap cannot be drawn, and AOIs that you draw in GazePlotter count no fixation. Draw all AOIs in Gazepoint Analysis before the export.

### AOIs on a video

The export does not say when an AOI was on screen. To add that, draw the AOI's outline on the [video](/docs/workspace/aoi-library/#video-stimuli). Fixations still count by the [AOI names in the file](/docs/workspace/aoi-library/#count-by-marks-or-by-outlines); the outline only says when the AOI was visible.

## Messages

| Message | What to do |
| --- | --- |
| *Unknown file type*, or *No recording format reads ...* when a study is open | The column `FPOGS` or `FPOGD` is missing. Export again with the columns above. |
| *No stimuli found* | The column `MEDIA_NAME` or `TIME` is missing or empty. |
| *... cell held by ... and ... joined* | Two files gave the same participant. If one of them holds the fixations only, leave it out and load again. |

Sample files of this and other formats are on [OSF](https://osf.io/j58v3).
