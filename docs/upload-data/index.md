# Load eye-tracking data

GazePlotter opens eye-tracking data from Tobii Pro Lab, SMI BeGaze, Gazepoint, Pupil Cloud, Varjo, OGAMA and CSV files. The files are read in your browser and are not uploaded.

1. Find your software in the table. Its page says how to prepare the file or folder.
2. Click **Import**, then **Choose files** or **Choose folder**. You can also drop the files anywhere on the page.
3. If GazePlotter asks a question about the file, answer it. If you close the question, nothing is loaded.

| Your data | What to load |
| --- | --- |
| [Tobii Pro Lab](/docs/upload-data/tobii-pro-lab/) | a `.tsv` export. With Pro Lab 26.18, the project folder works too |
| [SMI BeGaze](/docs/upload-data/smi-begaze/) | the experiment folder, or a `.txt` export |
| [Gazepoint Analysis](/docs/upload-data/gazepoint/) | the `.csv` file with all gaze rows, one per participant |
| [Pupil Cloud](/docs/upload-data/pupil-cloud/) | the `.zip` export of each surface or reference image |
| [Varjo](/docs/upload-data/varjo/) | a `.csv` file written by your application, where each row names the object looked at |
| [OGAMA](/docs/upload-data/ogama/) | the `.txt` file of its similarity measurements |
| Another eye tracker | a [CSV file](/docs/upload-data/custom-csv/) with one row per fixation |

Load all files of a study at once. Recordings that you load later replace the study that is open.

On this page: [check the result](#check-after-loading), [what each format brings](#what-each-format-brings), [what else you can load](#what-else-you-can-load), [formats that are not read](#formats-that-are-not-read), [open a study from a link](#open-a-study-from-a-link), [messages](#messages).

## Check after loading

1. Read the message: *Read study.tsv: 13 participants, 4 stimuli*. The two numbers should match your study.
2. Open **Participants** and **Stimuli** under **Data** in the panel. They list the names from your files. A name such as *P01 (2)* or *Map (2)* means that one participant or stimulus was split in two. The [import record](/docs/advanced/source-metadata/#current-data) says why.
3. If a message says that something was left out, the [import record](/docs/advanced/source-metadata/) explains what and why.

The first plots are already there: a Transition Matrix, a Scarf Plot, an AOI Comparison and an AOI Timeline. If the data has gaze positions, there is also a Scanpath. Next, [draw AOIs](/docs/workspace/aoi-library/#draw-aois), [add groups](/docs/workspace/participant-library/#add-a-table) or [add a plot](/docs/workspace/#add-a-plot).

To try GazePlotter without your own data, use the demo study. It is open when you arrive, and **Import**, **Demo study** brings it back. It has 13 participants and 4 stimuli, recorded with Tobii Pro Lab. Sample files of several formats are on [OSF](https://osf.io/j58v3).

## What each format brings

An AOI is an area of interest. In the column AOIs, *names* means that the file says which AOI each fixation is on, but not where the AOI lies. *Outlines* means that the shape of the AOI comes in too. Gaze samples are the raw points that the tracker measured, many per fixation.

| Format | Fixations | Saccades | Positions | AOIs | Events | Gaze samples |
| --- | --- | --- | --- | --- | --- | --- |
| Tobii Pro Lab export | yes | yes | if exported | names; outlines from AOI files | yes | if exported |
| Tobii Pro Lab project folder | computed by GazePlotter | computed by GazePlotter | yes | outlines | no | yes |
| SMI BeGaze experiment folder | yes | yes | yes | outlines | mouse clicks | no |
| SMI BeGaze export | yes | yes | if exported | names; outlines from AOI files | yes | no |
| Gazepoint file | yes, but first [multiply the times by 1000](/docs/upload-data/gazepoint/) | no | no | names | no | no |
| Pupil Cloud `.zip` | yes | no | no | names | no | no |
| Varjo file | no. Rows that follow each other on one object become one fixation | no | no | names | no | no |
| OGAMA file | only their order, without times | no | no | letters | no | no |
| CSV with `From` and `To` | yes | no | optional | names | from a separate file | no |
| CSV with a start and a duration | yes | yes | optional | names | from a separate file | no |
| CSV with one row per gaze sample | no. Rows that follow each other on one AOI become one fixation | no | optional | names | from a separate file | no |

- **Pictures and videos** come only with a Tobii project or a BeGaze experiment. For other formats, [attach the files](/docs/workspace/stimuli-library/#pictures-and-videos).
- **Positions** are where on the screen a fixation was. The Scanpath and the Fixation Heatmap need them, and so do AOIs that you draw.
- **Gaze samples** are needed to [classify eye movements](/docs/workspace/classification/) in GazePlotter, with I-VT or I2MC.

Formats also differ in what counts as time 0, the moment from which latencies such as Time to first fixation count. In some formats it is the start of the stimulus. In others it is the first fixation, the first row of the file or the start of the file's clock. Do not compare latencies between formats whose time 0 differs: see [time 0 by format](/docs/methods/counting/#time-0-and-the-end-of-a-recording).

## What else you can load

| File | What happens |
| --- | --- |
| A saved study: `.gazeplotter`, or `.json` and `.gazeplotter.zip` from older versions | It replaces the open study. If you load several, they are [combined](/docs/export/workspace/#combining-workspaces). |
| A saved study together with new recordings | The recordings are added to the study. Pictures and AOIs from a project or experiment folder are not added. |
| [Event files](/docs/upload-data/events/#event-files) (`.csv`) | Load them with the recordings or later. Later, GazePlotter asks what to do: choose **Add to loaded data**. |
| A [table about participants](/docs/workspace/participant-library/#add-a-table) (`.csv`, `.tsv`, `.txt`), such as groups or scores | Load it on its own, with the study open. |
| [Pictures and videos](/docs/workspace/stimuli-library/#pictures-and-videos) | Load them with the recordings or later. Each goes to the stimulus named in its file name. WMV, FLV and MPG are not read: convert them to MP4. |
| AOI files from [Tobii Pro Lab](/docs/upload-data/tobii-pro-lab/#aoi-files) (`.aois`, `.json`) or [SMI BeGaze](/docs/upload-data/smi-begaze/#aoi-files) (`.xml`) | They add AOI outlines. Load them in the same way as pictures. |

You can also choose an ordinary folder of data files. GazePlotter reads every file in it, and one unknown file stops the whole load, so remove other files first. On phones and tablets, choose the files instead of the folder.

## Formats that are not read

- EyeLink `.edf` and `.asc`
- SMI `.idf`, and text files converted from it
- the log that Varjo Base writes itself
- files of any software that is not in the tables above

For these, detect the fixations in the tracker's own software or in another program. Save them as a [CSV file](/docs/upload-data/custom-csv/) with one row per fixation: participant, stimulus, start and end.

GazePlotter detects fixations in gaze samples only in Tobii Pro Lab data. It does not detect them in a CSV file of gaze samples.

## Open a study from a link

To open a file that is on the web, click **Import**, paste its address under **From a link** and click **Open**.

To share a study as a link, put the address of the file after `?dataUrl=`. Whoever opens the link sees that study in place of the demo:

```text
https://gazeplotter.com/?dataUrl=https://raw.githubusercontent.com/my-lab/my-study/main/study.gazeplotter
```

- The website that holds the file must allow other sites to load it (a setting called CORS). A public GitHub repository does, with an address that starts with `raw.githubusercontent.com`. Share links of Dropbox and Google Drive do not work.
- The address must end with the file's name and its ending, such as `study.gazeplotter`.
- If the address contains `&`, `#`, `%` or `+`, encode it first. In a browser's console, `encodeURIComponent("address")` does this.
- Everyone who has the link can open the study. If the data must stay private, send the [saved file](/docs/export/workspace/) instead.

## Messages

If a load fails, the study that was open stays as it was. **Copy details** gives the text for a [problem report](/docs/#report-a-problem).

| Message | What to do |
| --- | --- |
| *Unknown file type* | Check that the file is in the tables above and was exported as its page says. If you loaded several files, leave out the unknown one and load the rest. |
| *No recording format reads ...* | Check that the file is in the tables above and was exported as its page says. If the file is a table about participants, open **Participants** and choose **Add a table**. |
| *Load gaze data first.* | Load the recordings before the pictures, videos and AOI files, or together with them. |
| *Close ... to load files.* | Close the open dialog or library, then load the files. |
| *Could not download ...* | The site is down or does not allow the download. Download the file yourself and load it from your computer. |
