<script lang="ts">
  import { Toaster } from '$lib/toaster'
  import { Modal } from '$lib/modals'
  import DesignTokens from '$lib/DesignTokens.svelte'
  import Workspace from '$lib/workspace/Workspace.svelte'
  import { Tooltip } from '$lib/tooltip'
  import { ContextMenu } from '$lib/context-menu'
  import { onDestroy, onMount, untrack, type Snippet } from 'svelte'
  import {
    createGazePlotterSession,
    setGazePlotterSessionContext,
    type GazePlotterOptions,
  } from '$lib/session'

  import type { WorkspaceCommandChain } from '$lib/workspace/commands'
  import { createWorkspaceCamera } from '$lib/workspace/camera'
  import {
    createWorkspaceActions,
    type WorkspaceActions,
  } from '$lib/workspace/actions.svelte'
  import type { DataLoader } from '$lib/data/ingest/types'
  import { useMediaCache } from '$lib/plots/shared/mediaCache.svelte'
  import { isTextField, resolveWorkspaceShortcut } from '$lib/workspace/keys'
  import { allowFileDrag, unclaimedDrop } from '$lib/workspace/fileDrop.svelte'

  interface Props {
    /**
     * Prepares the initial files for this session. Same pipeline as drag-drop
     * / upload button — see {@link DataLoader} for the contract (return
     * `File[]`, throw `Error` with a user-facing message, honour the signal).
     *
     * Called once when the component mounts. The library does **not** track
     * this prop reactively; passing a different function later has no effect.
     * To re-run the load, call `resetLayout()` on the bound instance, or wrap
     * `<GazePlotter>` in `{#key value}` to remount.
     */
    load: DataLoader
    /** Read once on mount; see {@link GazePlotterOptions}. */
    options?: GazePlotterOptions
    onWorkspaceCommandChain?: (command: WorkspaceCommandChain) => void
    /**
     * How the wheel and one finger behave over the workspace.
     * - `'cooperative'` (default, for a workspace embedded in a scrolling
     *   page): the wheel scrolls the page and one finger scrolls it too;
     *   Ctrl/Cmd+wheel zooms and two fingers pan and pinch.
     * - `'canvas'` (for a host that gives GazePlotter the whole screen): the
     *   wheel and one finger pan the workspace; Ctrl/Cmd+wheel zooms.
     */
    gestures?: 'cooperative' | 'canvas'
    /**
     * Show the built-in controls in the workspace's panel (add plot,
     * undo/redo, zoom). Turn off to drive everything from your
     * own UI through `getActions()`.
     */
    controls?: boolean
    /**
     * The host's identity of the study (the app's mark and the study's
     * name), at the top of the workspace's panel; on a phone it starts the
     * bar over the field.
     */
    lead?: Snippet<[boolean]>
    /** The host's last control (the app's help menu), at the panel's foot;
     *  on a phone it ends the bar. Given the side it opens to: above the
     *  foot, right of the rail, below the phone's bar. */
    trail?: Snippet<['top' | 'right' | 'bottom']>
  }

  const {
    load,
    options,
    onWorkspaceCommandChain = () => {},
    gestures = 'cooperative',
    controls = true,
    lead,
    trail,
  }: Props = $props()

  // svelte-ignore state_referenced_locally -- read once by design (see prop doc)
  const session = setGazePlotterSessionContext(createGazePlotterSession(options))
  const { ingest, modalState, prepare } = session
  const camera = createWorkspaceCamera()
  const actions = createWorkspaceActions(session, camera)

  // Ctrl+S is always ours (never the browser's "Save page"); it runs when no
  // dialog is in front, text fields included.
  // Ctrl+O likewise: the browser's "Open file" would show the CSV as a page.
  function handleSaveKey(event: KeyboardEvent): void {
    const shortcut = resolveWorkspaceShortcut(event)
    if (shortcut !== 'save' && shortcut !== 'save-as' && shortcut !== 'open') return
    event.preventDefault()
    if (modalState.blocksShortcuts) return
    if (shortcut === 'open') actions.openFiles()
    else if (shortcut === 'save') actions.save()
    else actions.saveAs()
  }

  // A table copied from a spreadsheet, pasted anywhere but into a field.
  function handlePaste(event: ClipboardEvent): void {
    if (event.defaultPrevented || isTextField(event.target)) return
    if (actions.pasteText(event.clipboardData?.getData('text/plain') ?? '')) event.preventDefault()
  }

  $effect(() => {
    document.addEventListener('keydown', handleSaveKey)
    document.addEventListener('paste', handlePaste)
    return () => {
      document.removeEventListener('keydown', handleSaveKey)
      document.removeEventListener('paste', handlePaste)
    }
  })
  // The libraries edit the loaded data: a load (or a failed one) closes them
  // and what sits over them, and the load shows its progress on the workspace.
  $effect(() => {
    if (!prepare.isOpen || actions.canPrepare) return
    untrack(() => {
      modalState.closeAbove(0)
      prepare.close({ force: true })
    })
  })

  // Media the store dropped (removed, or a new dataset) frees its pictures and
  // frame sources now, not when a media plot next draws.
  const mediaCache = useMediaCache(session)
  $effect(() => {
    void session.engine.files.version
    untrack(() => mediaCache.sweep())
  })
  onDestroy(() => {
    camera.destroy()
    // Releases the decoded pictures, the frame sources and the blobs (recordings can be GBs).
    mediaCache.clear()
    session.engine.files.clear()
  })

  onMount(() => {
    // Plots measure and draw their text on canvas: the typeface (both of its
    // ranges) is in before the first study draws. A failed font never holds the load.
    void document.fonts.load('12px Figtree', 'a\u011b').finally(() => ingest.loadFrom(load, 'initial'))
    return () => ingest.cancelDownload()
  })

  export function resetLayout() {
    void ingest.loadFrom(load, 'initial')
  }

  export function getSession() {
    return session
  }

  /**
   * Import, Prepare, export, saving, history and zoom, for the host's own buttons:
   * GazePlotter renders no top bar. See {@link WorkspaceActions}.
   */
  export function getActions(): WorkspaceActions {
    return actions
  }
</script>

<DesignTokens colors={options?.colors} />

<!-- Every file drop lands here unless a drop zone claimed it (the Stimuli
     overview attaches media): a file dropped on a dialog, the pane or the
     controls loads, or is refused with the reason, and the browser never
     opens it in place of the app. -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  id="GP-gazeplotter"
  role="none"
  ondragover={allowFileDrag}
  ondrop={event => {
    void unclaimedDrop(event)?.then(files => actions.loadFiles(files))
  }}
>
  <!-- The libraries open in the workspace's own panel, their data over the board. -->
  <Workspace {onWorkspaceCommandChain} {camera} {gestures} {controls} {lead} {trail} {actions} />

  <Modal />
  <Toaster />
  <Tooltip />
  <ContextMenu />
</div>

<style>
  #GP-gazeplotter {
    position: relative;
    font-family: var(--font-sans);
    font-size: 16px;
    line-height: var(--leading-relaxed);
    color: var(--c-black);
    /* Equal-width digits: counts, times and percentages line up. */
    font-variant-numeric: tabular-nums;
    /* Real faces only, never a browser-faked bold or italic. */
    font-synthesis: none;
    -webkit-font-smoothing: antialiased;
    -moz-osx-font-smoothing: grayscale;
  }

</style>
