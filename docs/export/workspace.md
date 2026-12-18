# The .gazeplotter file: save and share an eye-tracking study

A `.gazeplotter` file holds a whole study: the eye-tracking data, the plots, and everything you changed. Open it later to go on, or send it to someone, who then sees the same study.

GazePlotter does not save by itself and keeps nothing of your study in the browser. To save, press `Ctrl+S` (`Cmd+S` on a Mac).

On this page: [What it includes](#what-it-includes), [Names in the file](#names-in-the-file), [Saving](#saving), [Opening](#opening), [Versions](#files-from-other-versions), [Combining workspaces](#combining-workspaces), [Messages](#messages).

## What it includes

- The eye movements: fixations, saccades and other types, with times and positions.
- The gaze samples, the single measured gaze positions, if the import had them. [Other programs can read them](/docs/advanced/sample-format/).
- The [classification setting](/docs/workspace/classification/), and the eye movements GazePlotter made with it.
- The events, and the pairs you made of start and end events.
- The Areas of Interest (AOIs): names and marks from your files, and outlines. On a video, also the keyframes of each outline (the moments for which you set it) and the times at which the AOI is hidden. For each AOI, also whether it counts by its outline or by the marks.
- The pictures and videos of the stimuli as the original files, with the place and time at which they were shown.
- The screen sizes and viewing distances you typed.
- The [variables of the participants](/docs/workspace/participant-library/#variables), such as group or age.
- The libraries: shown names, colors, order, joins and selections.
- The [metric library](/docs/metrics/) and your color palettes.
- The plots, each with its position, size and settings.
- The [import record](/docs/advanced/source-metadata/#current-data): which files the study was read from, and what was left out.

Your original recordings are not in the file. Keep them.

The file is a ZIP archive. Its size depends mostly on videos and gaze samples. A gaze sample with both eyes takes 56 bytes, and lossless compression brings it to about 40% of that:

> 13 recordings of about 4.5 minutes at 300 Hz, with both eyes, take 23.5 MB in the file. An SMI BeGaze folder of 25 participants with 11 screen recordings each makes a file of 9.7 GB, because the videos are in it.

## Names in the file

Renaming does not remove a name from the file. The file keeps the names from your recordings beside the new ones, so that every rename and join can be undone later. The names of the files and folders you imported are in it too.

If the recordings name participants by their real names, anyone with the file can read those names. To share a study without them:

1. Replace the names in the original files, or in the project in the eye tracker's software.
2. Import these files again and save a new `.gazeplotter` file.

[What a saved file holds](/docs/about/privacy/#what-a-saved-file-holds) lists everything about people in the file, including videos.

## Saving

| Action | Windows, Linux | Mac |
| --- | --- | --- |
| Save | `Ctrl+S` | `Cmd+S` |
| Save as a new file | `Ctrl+Shift+S` | `Cmd+Shift+S` |

- The first save asks where to put the file. Later saves write into the same file without asking. After **Save as…**, they write into the new file.
- After you open a file, the first save asks again, with the same name suggested.
- A dot beside the name of the study means unsaved changes.
- If you close or reload the page with unsaved changes, the browser asks first.

### Firefox and Safari

Firefox and Safari cannot write into a file you chose. There, `Ctrl+S` opens **Export**: type a name and click **Download**. Each download is a new copy in your Downloads folder. Keep the newest one.

## Opening

Click **Import** and choose the file, or drop it on the page. It replaces the study that is open. If the open study has unsaved changes, GazePlotter asks first. If the new file cannot be read, the open study stays as it was.

To add new recordings to a saved study, choose the `.gazeplotter` file and the recordings [together](/docs/upload-data/).

## Files from other versions

| File | Opened in GazePlotter 2.0 |
| --- | --- |
| Saved by any earlier version: `.gazeplotter`, `.gazeplotter.zip` or `.json` | Yes |
| Saved by a newer version in a newer format | No: "Made with a newer GazePlotter. Update to open it." |

- Files saved by 2.0 do not open in GazePlotter 1.x. If someone still uses 1.x, keep a copy saved there.
- A file saved by 1.11 or earlier is counted by the rules of 2.0, so some numbers can change. [What changes, and where GazePlotter says so](/docs/advanced/source-metadata/#studies-saved-by-111-or-earlier), is on its own page.
- Gaze samples are stored in a [fixed format](/docs/advanced/sample-format/) that later versions will read.

For an archive that does not depend on GazePlotter, keep the original recordings. Beside the `.gazeplotter` file, export the [eye movements](/docs/export/segmented-data/), [events](/docs/export/event-data/) and [metrics](/docs/export/metric-data/) as CSV.

## Combining workspaces

Choose or drop several `.gazeplotter` files at once to open them as one study, for example two rounds of data collection. Nothing is saved until you save the new study.

The base is the file whose data was imported first. Its plots, names, colors and layout stay. The order in which you choose the files does not matter.

- Participants, stimuli, AOIs, events and eye-movement types with the same name in the recordings become one. The base's shown name stays.
- One name from the recordings shown under two different names stays two items, and a note says so. For example, `map.png` shown as *Pre* in one file and as *Post* in the other stays two stimuli.
- Two names from the recordings shown under one name become one item, and a note says so. For example, `a.png` and `b.png`, both shown as *Map*, become one stimulus. To keep them apart, give them different names before you combine.
- Selections, metrics and color palettes of the other files are added. Exact copies are added only once. A selection whose name is taken gets a number, such as *Experts (2)*. Metrics and palettes keep their names, so two can have the same one.
- [Variables](/docs/workspace/participant-library/#variables) with the same name become one, and missing values are filled in. If two values differ, the base's value stays, and a note names the participant and both values.
- One [classification setting](/docs/workspace/classification/#changing-the-setting) applies to all files: that of the earliest file with gaze samples. Recordings that were classified differently are classified again, and a note says so.
- Exception: if that setting is **From files**, and another file has gaze samples without fixations, the earliest I-VT or I2MC setting applies.
- Each file keeps its own [import record](/docs/advanced/source-metadata/#current-data).

GazePlotter refuses to combine the files when:

- A participant would have two recordings of one stimulus. If they are two people with the same name, give them different names in the participant library of each file, save both files, and combine them again.
- Two files hold the same recording, also under different names.
- Some of the files have times and others do not. Files from OGAMA have none.
- An AOI outline was drawn on a picture or video whose size or start differs from the base. Attach the same picture or video in both files, then combine them.

## Messages

| Message | What to do |
| --- | --- |
| "… was changed since your last save (another tab or app). Overwrite it?" | Someone or another tab saved into the file. To keep both, cancel and save under a new name. |
| "Could not save: …" | The changes are still unsaved. Choose another place with **Save as…**. In Firefox and Safari, download again from **Export**. |
| "Saved without 2 pictures or videos" | The rest is saved. The picture or video files were moved or deleted, and **Copy details** names them. Attach them again under [Stimuli](/docs/workspace/stimuli-library/#pictures-and-videos) and save once more. |
| "Invalid workspace file: the archive is truncated or damaged" | The file was not copied or downloaded completely. Get it again from where it came. |
| "Made with a newer GazePlotter. Update to open it." | Open it at [gazeplotter.com](https://gazeplotter.com/), or update your copy. |
| "2 recordings not imported" | The file lists recordings that were left out when the data was read. **Show why** gives [the reasons](/docs/advanced/source-metadata/#not-imported). |
