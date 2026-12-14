# Embedding GazePlotter

GazePlotter is also a Svelte component library. The workspace (the plot
canvas with its rail of controls, the settings pane and the dialogs) ships
as one `<GazePlotter>` component for use in your own application: Tauri or
Electron shells, web apps, other eye-tracking software.

The component has no top bar. Its actions (Import, Prepare, Export, saving,
undo, zoom) go behind your own buttons (see
[Your own controls](#your-own-controls)). The workspace is always the page:
Import and Export open dialogs, and each data library opens as a page over
the workspace, with its list in a panel on the left and the data on the grey
surface on the right.

The component is self-contained: it injects its own design tokens into the
document head and needs no server.

## Requirements

- Svelte 5 and a Vite-based build.
- `worker: { format: 'es' }` in your Vite config (parsing runs in a module
  web worker).
- Peer dependency: `svelte`. `jszip` and the icon library install with the
  package.

## License

GazePlotter is
[GPL-3.0](https://github.com/misavojte/GazePlotter/blob/main/LICENSE). The
GPL restricts distribution, not use:

- Pointing a webview, iframe, or browser at a hosted GazePlotter: no
  obligations on your application.
- Shipping the built app as a separate program (own webview, data exchanged
  via files, URLs, or messages): aggregation. Keep the license notices and
  link the source repository; your application keeps its own license.
- Distributing a modified GazePlotter: publish the modifications under
  GPL-3.0.
- Importing the library into your codebase, as shown on this page: the
  combined application must be GPL-3.0.

Summary, not legal advice; the license text governs.

## Minimal usage

```svelte
<script>
  import { GazePlotter } from 'gazeplotter'
</script>

<GazePlotter load={async () => []} />
```

`load` prepares the initial files: an async function returning `File[]`.
`[]` opens an empty workspace; returned files parse immediately. Bytes from
anywhere can be wrapped:

```ts
const load = async () => {
  const bytes = await fetchRecordingFromMyApp()
  return [new File([bytes], 'recording.csv')]
}
```

A ready-made loader for URLs:

```svelte
<script>
  import { GazePlotter, fromUrl } from 'gazeplotter'
  const load = fromUrl('https://example.com/recording.csv')
</script>

<GazePlotter {load} />
```

## The options prop

Everything else is one optional `options` object (`GazePlotterOptions`).
Every field is optional; every default is the plain web behavior.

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

- `defaultLayout: GridItemSnapshot[]`: layout used when loaded gaze data
  carries none (fresh parses, empty workspace). Without it, the layout is
  chosen by the data: spatial data opens with a Scanpath on top. Event-only
  data always opens with Event Comparison, and workspace files keep their
  saved layout. Omitted snapshot fields get per-plot defaults.
- `saveFile: (content, fileName, extension) => Promise<boolean>`: delivers
  one export file and resolves `true` once it is written, `false` when the
  user cancelled your save dialog (then nothing counts as saved or exported).
  Default: browser download. `fileName` arrives with the extension applied;
  `extension` is separate for native save-dialog filters.
- `pickSaveTarget: (suggestedName, extension) => Promise<SaveTarget | null>`:
  the save-as dialog for the workspace file. A target's `write(content)`
  resolves `true` once written, `false` when nothing was written. Default: the browser's file
  picker where it can write files. Elsewhere, or with `null`, workspaces are
  downloaded through `saveFile`.
- `openFiles: (pick: 'files' | 'folder') => Promise<Upload[]>`: what the
  Import buttons open, files or one folder. An `Upload` is a `File` or a
  folder `{ name, files: { path, file }[] }`, paths inside the folder with
  `/`. Default: the browser's picker. `[]` means cancelled. Drag-and-drop is
  unaffected.
- `colors: GazePlotterColors`: partial palette override; unset keys keep the
  builtin, borders and shadows follow `black`. Applies reactively, so themes
  switch without remounting.
- `quietInitialLoad: boolean`: no success notification when `load` finishes,
  for hosts that announce the result themselves. Failures and warnings still
  show. Default: `false`.
- `examples: { name: string; load: DataLoader }[]`: studies anyone may open
  from Import, listed by name. `fromUrl(url)` makes a loader for a file on
  the web. Opening one asks before it replaces unsaved work. Default: none.

The web defaults are exported for wrapping instead of replacing:
`triggerDownload`, `openFilesViaBrowser`, `INGEST_FILE_ACCEPT`.

## Size and gestures

The workspace is a fixed frame you navigate like a map: drag empty space to
pan, Ctrl/Cmd + scroll or pinch to zoom, two fingers on touch screens (one
finger as well when `gestures` is `'canvas'`). It is
one screen tall by default; set the CSS variable `--gp-workspace-height` on
any ancestor to size it. Give it a length (`100vh`, `calc(100vh - 60px)`,
`640px`): a percentage resolves against the component's own root, which has
no height. Notifications sit 8px above the bottom of the window; when your
page has a bar along the bottom edge, set `--gp-toaster-bottom` (for example
`calc(24px + 8px)`) to lift them above it.

- `gestures`: what the plain mouse wheel and a single finger do over the
  workspace. `'cooperative'` (default) leaves both to the page, as an embedded
  map does; Ctrl or Cmd + wheel still zooms. Use it when the workspace sits
  inside a scrolling page. `'canvas'` makes the wheel and one
  finger pan the workspace; use it when GazePlotter fills the screen.
- `controls`: `false` hides the built-in rail (add plot, undo/redo, zoom),
  for hosts that provide their own.

```svelte
<div style="--gp-workspace-height: 100vh">
  <GazePlotter {load} gestures="canvas" />
</div>
```

## Your own controls

`getActions()` on the bound instance returns everything a toolbar needs,
with reactive flags for whether each action may run right now:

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

- `openImport()`: the Import dialog: files, a link, the host's examples,
  and where the loaded data came from. `openFiles()` always opens the file
  picker, same pipeline as drag-and-drop.
- `loadFiles(files)`: loads files and folders as a drop on the workspace
  does. A file dropped anywhere on GazePlotter goes here; to take drops on
  your own page around it too, pass `allowFileDrag` to `dragover`, and on
  `drop` the files and folders `unclaimedDrop(event)` gives (a promise, or
  `null` when the drop is not yours) to `loadFiles` on the window. Over a dialog other
  than Import, a drop is refused with the reason.
- `libraries`, `openLibrary(library)`, `closeLibrary()`, `library`: the data
  libraries this dataset has (`'stimuli'`, `'aois'`, `'participants'`,
  `'events'` only with events, `'eyeMovements'`), opening one as a page
  (replacing the one open), closing it, and the one open or `null`.
  `LIBRARY_LABELS` names them as the app does.
- `openExport()`: the export dialog (figures, data, the workspace file).
- `openLayers`, `closeLayer()`: how many layers (library pages, dialogs)
  are open, and closing the frontmost one. gazeplotter.com maps them to
  browser history so Back closes a layer instead of leaving the app.
- `save()`, `saveAs()`: write the workspace file. `save()` asks where only the
  first time, `saveAs()` always asks. Where the browser can only download,
  both open the export dialog.
- `undo()`, `redo()`, `zoomIn()`, `zoomOut()`, `resetZoom()`, `zoomToFit()`.
- `canImport`, `canPrepare`, `canExport`, `canUndo`, `canRedo`, `zoom`: read
  them in markup or `$derived` and they stay current.
- `hasUnsavedWork`: true when closing or a new upload would lose edits.
- `saveIndicator`: `'unsaved'`, `'saved'`, or `'new'`, for a marker on your
  export control; `null` while export is unavailable.

## Instance and session

```svelte
<script>
  let plotter
</script>

<GazePlotter bind:this={plotter} {load} />
```

- `plotter.resetLayout()`: re-runs `load`.
- `plotter.getActions()`: see [Your own controls](#your-own-controls).
- `plotter.getSession()`: the session object. Useful entries:
  `ingest.loadFiles(files)` (same pipeline as drag-and-drop),
  `ingest.openAndLoadFiles(pick)` (what the Import buttons call, `'files'` or `'folder'`),
  `ingest.applyEmpty()` (clear all data).

## Desktop shells (Tauri, Electron)

Electron works with the defaults: Chromium handles anchor downloads and the
file input opens a native dialog.

In Tauri, anchor downloads do nothing on macOS, so wire `saveFile` to the
dialog and fs plugins (sketch):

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

Tauri configuration:

- Window `dragDropEnabled: false`, so HTML5 drag-and-drop reaches the
  webview.
- CSP must allow `blob:` URLs and workers.

The `__APP_VERSION__` build define is optional; without it, the citation
line and workspace metadata report `unknown`. To set it:

```ts
define: { __APP_VERSION__: JSON.stringify('your-app 1.0') }
```
