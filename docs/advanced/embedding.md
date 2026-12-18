# Embed GazePlotter in your own application

GazePlotter is also a Svelte component, `<GazePlotter>`: the board with the plots, the panel and the dialogs. Use it in a web app, in a Tauri or Electron program, or in other eye-tracking software. It needs no server.

On this page: [Requirements](#requirements), [License](#license), [Minimal use](#minimal-use), [Options](#options), [Size and gestures](#size-and-gestures), [Your own controls](#your-own-controls), [Instance and session](#instance-and-session), [Desktop programs](#desktop-programs-tauri-and-electron).

The component has no bar at the top. You can put Import, Export, saving, the data libraries, undo and zoom behind [your own buttons](#your-own-controls). Import and Export open dialogs. A data library opens in the panel and takes the place of the board.

## Requirements

- Svelte 5.25 or later (a peer dependency), and a build with Vite.
- `worker: { format: 'es' }` in your Vite configuration, because files are read in module web workers.

The component sets its colors, sizes and font as CSS variables on the whole document.

## License

GazePlotter is
[GPL-3.0](https://github.com/misavojte/GazePlotter/blob/main/LICENSE). The GPL restricts distribution, not use:

| What you do | What the license asks |
| --- | --- |
| Open a hosted GazePlotter in a webview, an iframe or a browser | Nothing of your application |
| Ship the built app as a separate program, with its own webview, that exchanges data through files, URLs or messages | Keep the license notices and link the source repository. Your application keeps its own license |
| Distribute a changed GazePlotter | Publish the changes under GPL-3.0 |
| Import the library into your code, as shown on this page, and distribute the result | The whole application must be GPL-3.0 |

The table is a summary, not legal advice. The license text governs.

## Minimal use

```svelte
<script>
  import { GazePlotter } from 'gazeplotter'
</script>

<GazePlotter load={async () => []} />
```

`load` is an async function that returns the first files, as `File[]`. `[]` opens an empty workspace. To load bytes from any source, wrap them in a `File`. The file name decides the [format](/docs/upload-data/):

```ts
const load = async () => {
  const bytes = await fetchRecordingFromMyApp()
  return [new File([bytes], 'recording.csv')]
}
```

`load` is called once, when the component mounts. Passing a new function later has no effect. To load again, call `resetLayout()` on the [instance](#instance-and-session).

- If `load` throws an `Error`, the person sees its message word for word, with a button to try again.
- `load` gets two arguments, `signal` and `onProgress`. Pass `signal` on to `fetch`, so that the download stops when the person opens other files. Call `onProgress` to show how much has arrived.

For a file on the web, `fromUrl` makes the `load` function. It shows the progress, resumes a broken download and tries again after a failure:

```svelte
<script>
  import { GazePlotter, fromUrl } from 'gazeplotter'
  const load = fromUrl('https://example.com/recording.csv')
</script>

<GazePlotter {load} />
```

The file name is the last part of the address. If that part has no file ending, give a name: `fromUrl(url, 'recording.csv')`. A file on another site loads only if that site permits it (CORS).

## Options

All other settings are fields of the prop `options`. Each can be left out. They are read once, when the component mounts. Only `colors` can change later.

```svelte
<GazePlotter
  {load}
  options={{
    defaultLayout: [{ type: 'scarf', x: 0, y: 0 }],
    saveFile: async (content, fileName, extension) => mySave(content, fileName),
    openFiles: async pick => myFilePicker(pick),
    colors: { brand: '#0055ff' },
  }}
/>
```

| Field | Meaning | Default |
| --- | --- | --- |
| `defaultLayout: GridItemSnapshot[]` | The plots to show when loaded gaze data bring none. A saved study keeps its own plots. Data with only events always open with Event Comparison. Fields left out of a plot take that plot's defaults. | Chosen by the data. With gaze positions, a Scanpath is on top |
| `saveFile: (content, fileName, extension) => Promise<boolean>` | Saves one exported file. Return `true` when the file is written. Return `false` when the person cancelled; nothing then counts as saved. `fileName` already has its extension. | Browser download |
| `pickSaveTarget: (suggestedName, extension) => Promise<SaveTarget>` | The dialog for saving the study. Return null when the person cancelled. If you set the option itself to null, studies are saved through `saveFile`. | The browser's save dialog, in browsers that can write files. Elsewhere `saveFile` |
| `openFiles: pick => Promise<Upload[]>` | What the buttons of Import open. `pick` is `'files'` or `'folder'`. Return `[]` when the person cancelled. Dropped files do not go through it. | The browser's dialog |
| `colors: GazePlotterColors` | Colors to replace. Borders and shadows follow `black`. | Built-in colors |
| `quietInitialLoad: boolean` | No message when `load` succeeds, for an application that says so itself. Failures and warnings still show. | `false` |
| `examples: { name: string; load: DataLoader }[]` | Studies that Import offers by name. It asks before one replaces unsaved work. | None |

- A `SaveTarget` has a `name`; a `write(content)` that returns `true` when the file is written; and a `read()` that returns the file as it is now, or null if it cannot be read back.
- An `Upload` is a `File`, or a folder as `{ name, files: { path, file }[] }`. The paths are relative to the folder, with `/`.
- To wrap the defaults, import them: `triggerDownload`, `openFilesViaBrowser` and `INGEST_FILE_ACCEPT`.

## Size and gestures

- The component is as tall as the screen. To change this, set the CSS variable `--gp-workspace-height` on an element around it, to a length such as `640px` or `calc(100vh - 60px)`. A percentage does not work, because the component's root has no height of its own.
- Messages appear 8 px above the bottom of the window. If your page has a bar there, raise them with `--gp-toaster-bottom`, such as `calc(24px + 8px)`.

Four more props:

- `gestures`: what the plain mouse wheel and one finger do. `Ctrl` or `Cmd` + scroll, and a pinch, always zoom.
  - `'cooperative'` (default): they scroll the page, and two fingers on a touch screen move the board. Use it where the board is part of a page that scrolls.
  - `'canvas'`: they move the board. Use it where GazePlotter fills the screen.
- `controls`: `false` hides the built-in controls for adding a plot, undo, redo and zoom. Default: `true`.
- `lead`: a snippet at the top of the panel, such as your logo and the name of the study. On a phone it starts the bar. Its one argument is `true` while a library is open; the snippet then stands in the button that leads back to the study.
- `trail`: a snippet at the foot of the panel, such as a help menu. On a phone it ends the bar. Its one argument is the side to which a menu should open: `'top'`, `'right'` or `'bottom'`.

```svelte
<div style="--gp-workspace-height: 100vh">
  <GazePlotter {load} gestures="canvas" />
</div>
```

## Your own controls

`getActions()` on the bound instance returns the actions of a toolbar, and whether each can run right now:

```svelte
<script>
  import { GazePlotter, LIBRARY_LABELS } from 'gazeplotter'
  let plotter = $state()
  const actions = $derived(plotter?.getActions())
</script>

<nav>
  <button disabled={!actions?.canImport} onclick={() => actions?.openImport()}>Import</button>
  {#each actions?.libraries ?? [] as library}
    <button disabled={!actions?.canPrepare} onclick={() => actions?.openLibrary(library)}>
      {LIBRARY_LABELS[library]}
    </button>
  {/each}
  <button disabled={!actions?.canExport} onclick={() => actions?.openExport()}>Export</button>
</nav>
<GazePlotter bind:this={plotter} {load} />
```

| Action | What it does |
| --- | --- |
| `openImport()` | Opens the Import dialog: files, a link, your examples, and where the loaded data came from |
| `openFiles()` | Opens the dialog for picking files, and loads them |
| `loadFiles(files)` | Loads files and folders, as a drop on GazePlotter does. While a dialog other than Import is open, it refuses and gives the reason. While a data library is open, it reads only a table about the participants |
| `addTable(text, file)` | Opens the task that adds a [table about the participants](/docs/workspace/participant-library/#add-a-table). `file` is the name of its file, or null |
| `pasteText(text)` | Takes pasted text if it is a table about the participants, and returns whether it did |
| `openExport()` | Opens the export dialog |
| `openLibrary(library)`, `closeLibrary()` | Opens or closes a data library |
| `closeLayer()` | Closes the front dialog or library |
| `save()`, `saveAs()` | Save the study. `save()` asks where only the first time. In a browser that can only download, both open the export dialog |
| `undo()`, `redo()` | Undo and redo |
| `zoomIn()`, `zoomOut()`, `resetZoom()`, `zoomToFit()` | Zoom. `resetZoom()` goes to 100%, `zoomToFit()` shows every plot |

These values stay current when you read them in markup or in `$derived`:

| Value | Meaning |
| --- | --- |
| `canImport`, `canPrepare`, `canExport`, `canUndo`, `canRedo` | Whether the action can run. `canPrepare` is for the data libraries |
| `isLoading` | Files are being read |
| `zoom` | The zoom, from 0.25 to 1 (100%) |
| `hasUnsavedWork` | Closing the page or loading other files would lose changes |
| `saveIndicator` | `'new'`, `'unsaved'` or `'saved'`, for a mark on your button. Null while nothing can be exported |
| `libraries` | The data libraries of this study: `'stimuli'`, `'aois'`, `'participants'`, `'eyeMovements'`, and `'events'` if there are events. `LIBRARY_LABELS` has their names |
| `librarySummary(library)` | What a library holds, in a few words, such as "12 stimuli" |
| `library` | The open library, or null |
| `openLayers` | How many libraries and dialogs are open. gazeplotter.com uses it to let the browser's Back button close the front one instead of leaving the app |

A file dropped anywhere on GazePlotter loads. To load files dropped on the rest of your page too, listen on the window:

- On `dragover`, call `allowFileDrag(event)`.
- On `drop`, call `unclaimedDrop(event)`. It returns a promise of the files and folders, or null if the drop is not for you. Pass the files to `loadFiles`.

On the whole page, GazePlotter takes `Ctrl` or `Cmd` + S to save the study and `Ctrl` or `Cmd` + O to open files.

## Instance and session

```svelte
<script>
  let plotter
</script>

<GazePlotter bind:this={plotter} {load} />
```

- `plotter.resetLayout()` calls `load` again.
- `plotter.getActions()` returns the [actions](#your-own-controls).
- `plotter.getSession()` returns the session object. Useful entries are `ingest.loadFiles(files)`, `ingest.openAndLoadFiles(pick)` with `'files'` or `'folder'`, and `ingest.applyEmpty()`, which removes all data.

## Desktop programs: Tauri and Electron

Electron works with the defaults.

In Tauri on macOS, a browser download does nothing. Connect `saveFile` to Tauri's dialog and file plugins, for example:

```ts
import { save } from '@tauri-apps/plugin-dialog'
import { writeFile, writeTextFile } from '@tauri-apps/plugin-fs'

const saveFile = async (content, fileName, extension) => {
  const path = await save({
    defaultPath: fileName,
    filters: [{ name: extension.slice(1).toUpperCase(), extensions: [extension.slice(1)] }],
  })
  if (!path) return false
  if (typeof content === 'string') await writeTextFile(path, content)
  else await writeFile(path, new Uint8Array(await content.arrayBuffer()))
  return true
}
```

Tauri settings:

- Set `dragDropEnabled: false` on the window, or files cannot be dropped on GazePlotter.
- The content security policy must allow `blob:` URLs and workers. For videos in MPEG-4 Part 2 or TechSmith codecs, it must also allow WebAssembly.

The citation line and saved files name the version of the application. Set it with this line in the Vite configuration; without it, they say `unknown`:

```ts
define: { __APP_VERSION__: JSON.stringify('your-app 1.0') }
```
