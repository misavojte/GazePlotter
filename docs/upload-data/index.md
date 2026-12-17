# Supported Eye-Tracker File Formats

GazePlotter visualizes gaze data uploaded from all major eye-tracking software: Tobii Pro Lab, SMI BeGaze, Gazepoint, Pupil Cloud, Varjo, OGAMA, and custom CSV files. Visualizations are built automatically from your eye-tracking data without any manual configuration or data transformation.

The workspace is designed to be easy to use and to provide a quick overview of the data and is available at [gazeplotter.com](https://gazeplotter.com).

On loading the workspace, you will see a demo data visualization. The demo data is a sample from the [Tobii Pro Lab](/docs/upload-data/tobii-pro-lab/) software, with _fixations_ (and AOI hits), _saccades_, and _EyesNotFound_ segments.

## Import button

Click **Import** in the workspace (or press `Ctrl+O`, `Cmd+O` on Mac), or drop the files anywhere on the canvas, to upload your own files. GazePlotter detects the file type automatically and builds the visualizations.

### Supported file types

The workspace supports the following file types:

- [Tobii Pro Lab](/docs/upload-data/tobii-pro-lab/)
- [OGAMA](/docs/upload-data/ogama/)
- [GazePoint](/docs/upload-data/gazepoint/)
- [SMI BeGaze](/docs/upload-data/smi-begaze/)
- [Varjo XR](/docs/upload-data/varjo/)
- [Pupil Cloud](/docs/upload-data/pupil-cloud/)
- [Custom CSV](/docs/upload-data/custom-csv/)

### Folders

Two programs' own folders are read whole, with no export: a [Tobii Pro Lab project](/docs/upload-data/tobii-pro-lab#load-the-project-folder) and an [SMI BeGaze experiment](/docs/upload-data/smi-begaze#load-the-experiment-folder). Drop the folder, or click **Import** and **Choose folder**. Any other folder is read as the files in it.

### Workspace import

You can also select a GazePlotter workspace file to restore a saved session, which is useful for sharing analyses. Workspaces are `.gazeplotter` files (see [Workspace Export](/docs/export/workspace/)). Files saved by earlier versions open the same way: a single `.json` file is always treated as a workspace import, and `.gazeplotter.zip` archives carry stimulus reference media.

### Event files

Include Custom CSV event files (`.csv`) in the same selection. They name their own stimuli and participants. See [Event Data](/docs/upload-data/events/) for details.

### A table about the participants

With a study loaded, import or drop a `.csv`, `.txt` or `.tsv` table with one row per participant, such as their group, age and scores. It opens in the Participant Library, which shows which row goes to which participant before anything is added. The loaded study stays. See [Add a table](/docs/workspace/participant-library#add-a-table).

### Pictures, videos and AOI files

Include pictures, videos and AOI files ([SMI BeGaze](/docs/upload-data/smi-begaze#aoi-files) `.xml`, [Tobii Pro Lab](/docs/upload-data/tobii-pro-lab#aoi-files) `.aois` or `.json`) in the same selection, or import them once eye-tracking data is loaded. A file is matched to a stimulus by its name, ignoring case and extension, so `scene.png` attaches to a stimulus named `scene`. A file whose name also holds a participant's name, such as `scene P05.mp4`, is that participant's own; see [Each participant's own video](/docs/workspace/stimuli-library#each-participants-own-video). Files that come with the eye-tracking data and are each named after a stimulus attach as part of the load. When a file cannot be placed, is close to a participant's name, or goes to a participant's own screen, the [Stimuli Library](/docs/workspace/stimuli-library/#pictures-and-videos) opens on **Attach pictures and videos** once the data is in: it shows where each file goes and asks about the rest. Files imported once eye-tracking data is loaded always open it. Its **Attach** is one undoable step, and **Undo** restores the previous files. Pictures and videos can also be attached per stimulus in the [Stimuli Library](/docs/workspace/stimuli-library/#pictures-and-videos).

## Starting over

There is no demo-reload button. To return to the demo data, reload the page; to replace the current data, import new files.
