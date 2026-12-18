# Open Pupil Cloud exports (Pupil Labs)

Open Pupil Labs eye-tracking data in the browser from the ZIP files of Pupil Cloud, one ZIP file for each surface or reference image that gaze was mapped onto.

Map the fixations and draw the AOIs (areas of interest) in Pupil Cloud before the export. GazePlotter reads no fixation positions from the ZIP file, so AOIs that you draw in GazePlotter count no fixation.

## Load the ZIP files

1. In Pupil Cloud, map the gaze onto a surface with the [Marker Mapper](https://docs.pupil-labs.com/neon/pupil-cloud/enrichments/marker-mapper), or onto a picture with the [Reference Image Mapper](https://docs.pupil-labs.com/neon/pupil-cloud/enrichments/reference-image-mapper).
2. Draw the AOIs on it and name them, without commas. An AOI with the same name on two surfaces is one AOI in GazePlotter.
3. Download the result as a ZIP file. It must hold `sections.csv`, `fixations.csv` and `aoi_fixations.csv`. Do not unzip it.
4. Name each ZIP file after its stimulus: `Shelf A.zip` becomes the stimulus *Shelf A*.
5. In GazePlotter, click **Import**, then **Choose files**, and pick all ZIP files of the study at once. A recording with the same name in several ZIP files is one participant.
6. Check under **Data** in the panel: **Stimuli** has one per ZIP file, and **Participants** lists the names of your recordings.
7. Go on: [add groups](/docs/workspace/participant-library/#add-a-table) or [add a plot](/docs/workspace/#add-a-plot).

## Participants

Each recording is one participant, named after the recording in Pupil Cloud, not after the wearer. GazePlotter cuts a date and time off the end of the name: `T4a_2025-04-17_11:16:45` becomes *T4a*.

If two recordings in one ZIP file would get the same name this way, all names in that ZIP file keep their date and time. One recording can then be *T4a* in one ZIP file and *T4a_2025-04-17_11:16:45* in another: two participants. Join them in the [participant library](/docs/workspace/participant-library/).

## What is read

| File | Columns read | Unit |
| --- | --- | --- |
| `sections.csv` | recording id, recording name | none |
| `fixations.csv` | recording id, fixation id, start and end of the fixation | nanoseconds, turned into ms |
| `aoi_fixations.csv` | AOI name, recording id, fixation id | none |

GazePlotter finds these columns by their position, as Pupil Cloud writes them, not by their names. Do not reorder them.

- Every fixation in `fixations.csv` comes in, including those that Pupil Cloud marks as not on the surface or picture. A fixation that no AOI names counts as No AOI, not as Outside the stimulus. So values for the whole stimulus, and Relative dwell time, include looks away from the surface or picture.
- A fixation on two overlapping AOIs counts on both.
- Several sections of one recording on one surface are read as one recording. The time between the sections is part of it.

## What comes in

| Data | From the ZIP files |
| --- | --- |
| Pictures and videos | no, also not the reference image in the ZIP file. [Attach the pictures](/docs/workspace/stimuli-library/#pictures-and-videos) |
| Fixations | yes, as Pupil Cloud detected them |
| Saccades | no |
| Blinks | no |
| Positions | no, so Scanpath and Fixation Heatmap cannot be drawn |
| AOIs | names per fixation. An AOI that nobody fixated is missing |
| Events | no, use an [event file](/docs/upload-data/events/#event-files) |
| Gaze samples | no |
| Time 0 | the participant's first fixation in the ZIP file, not the start of the stimulus |
| Checked against | nothing: the import was not compared with Pupil Cloud's own metrics |

Time to first fixation therefore counts from the participant's first fixation. For the whole stimulus it is [always 0](/docs/methods/counting/#time-0-and-the-end-of-a-recording).

### Positions from a CSV file

To get positions, build a [CSV file with start and end](/docs/upload-data/custom-csv/#start-and-end) from `fixations.csv`, and leave out the rows marked as not on the surface or picture.

- The timestamps are in nanoseconds. Subtract the time when the stimulus appeared, and divide by 1000000 to get ms.
- Positions on a reference image are in pixels.
- Positions on a [Marker Mapper surface](https://docs.pupil-labs.com/neon/pupil-cloud/enrichments/marker-mapper) run from 0 to 1, from the top left corner. Multiply them by the width and height of your picture in pixels.

## Messages

| Message | What to do |
| --- | --- |
| *Missing sections.csv in ZIP* | This is not the ZIP file of a mapping, for example it is the raw recording. Download the Marker Mapper or Reference Image Mapper result. |
| *Missing aoi_fixations.csv in ZIP* | Draw at least one AOI in Pupil Cloud and download again. |
| *Unknown file type*, or *No recording format reads ...* when a study is open | You picked a file from inside the ZIP file. Pick the ZIP file. |
