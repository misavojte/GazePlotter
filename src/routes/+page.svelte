<script lang="ts">
  import {
    GazePlotter,
    fromUrl,
    hostContextMenuAttachment,
    hostTooltipAttachment,
    withShortcut,
    allowFileDrag,
    unclaimedDrop,
    type GazePlotterSession,
    type WorkspaceActions,
  } from '$lib'
  import { base } from '$app/paths'
  import { beforeNavigate, pushState } from '$app/navigation'
  import { page } from '$app/state'
  import { browser } from '$app/environment'
  import { onMount, untrack } from 'svelte'
  import { HelpMenu, StudyMenu } from './components'
  import { announceVersionOnce } from './versionNotice'
  import { cachedLoader } from './cachedLoader'
  import { registerServiceWorker } from './serviceWorker'
  import { useSplash } from '$lib/workspace/splash.svelte'

  // Versioned by content (vite.config.ts), so the stored copy never goes stale.
  const demoUrl = `${base}/data/demo.gazeplotter?v=${__DEMO_HASH__}`

  // Read `?dataUrl=` once at mount. Switching sources mid-session needs a
  // page reload — matches GazePlotter's "load is one-shot" contract.
  const dataUrl = browser
    ? new URL(window.location.href).searchParams.get('dataUrl')
    : null
  const demo = cachedLoader(demoUrl, 'demo.gazeplotter')
  const load = dataUrl ? fromUrl(dataUrl) : demo
  // Import offers the demo again once other data has replaced it.
  const examples = [{ name: 'Demo study', load: demo }]

  let gazePlotterRef = $state<{
    getSession: () => GazePlotterSession
    getActions: () => WorkspaceActions
  }>()
  const workspaceActions = $derived(gazePlotterRef?.getActions())
  const contextMenu = hostContextMenuAttachment(() => gazePlotterRef?.getSession())
  const tooltip = hostTooltipAttachment(() => gazePlotterRef?.getSession())
  const saveStatus = {
    unsaved: 'Unsaved changes',
    saved: 'All changes saved',
    new: 'Not saved to a file yet',
  }
  const saveIndicator = $derived(workspaceActions?.saveIndicator ?? null)

  // The study menu names what is open: the user's file, or the demo.
  const studyName = $derived.by(() => {
    const session = gazePlotterRef?.getSession()
    if (!session?.ingest.isUserDataset) return 'Demo study'
    return session.workspaceFile.suggestedName
  })

  // Browser history follows the layers over the workspace (the library
  // panel, dialogs): opening one adds an entry, so Back (the button, the
  // phone gesture) closes the frontmost layer instead of leaving the app.
  // Closing one in the app takes its entry back off.
  let shownLayers = 0
  $effect(() => {
    const layers = workspaceActions?.openLayers ?? 0
    untrack(() => {
      const entry = page.state.layers ?? 0
      if (layers > shownLayers && layers > entry) pushState('', { layers })
      else if (layers < shownLayers && entry > layers) history.go(-(entry - layers))
      shownLayers = layers
    })
  })
  $effect(() => {
    const entry = page.state.layers ?? 0
    untrack(() => {
      const actions = workspaceActions
      if (!actions) return
      // Back went below what is open: close layers down to the entry. A
      // layer that refuses (unsaved edits that cannot be saved) gets its
      // entry back.
      while (actions.openLayers > entry) {
        const before = actions.openLayers
        actions.closeLayer()
        if (actions.openLayers === before) {
          pushState('', { layers: before })
          break
        }
      }
      shownLayers = actions.openLayers
    })
  })

  // The user's own dataset names the tab, marked while it has unsaved work;
  // the demo and the server render keep the site title.
  const SITE_TITLE =
    'GazePlotter | Free Eye-Tracking Visualization: Scarf Plots, Scanpaths, AOI Metrics'
  const pageTitle = $derived.by(() => {
    const session = gazePlotterRef?.getSession()
    if (!session?.ingest.isUserDataset) return SITE_TITLE
    const unsaved = workspaceActions?.hasUnsavedWork ? '• ' : ''
    return `${unsaved}${session.workspaceFile.suggestedName} | GazePlotter`
  })

  // Once the bundled demo is on screen, say so and how to swap in real data:
  // nothing else marks these plots as sample data. On screen means classified
  // too, and the splash gone: the note follows the plots, never lies over the splash.
  let demoAnnounced = false
  $effect(() => {
    const session = gazePlotterRef?.getSession()
    if (dataUrl || demoAnnounced || !session) return
    if (session.ingest.status !== 'ready' || session.ingest.isUserDataset) return
    if (session.engine.classifyProgress !== null || useSplash(session).up) return
    demoAnnounced = true
    session.toastState.addInfo(
      `This is demo data. Drop your own files anywhere, or ${withShortcut('choose them', 'open')}.`
    )
  })

  // After the first load settles, so the precache never competes with it.
  $effect(() => {
    const status = gazePlotterRef?.getSession().ingest.status
    if (status && status !== 'loading') registerServiceWorker()
  })

  // "?" opens the shortcut list in a new tab, so the workspace stays as it is.
  function handleHelpKey(event: KeyboardEvent): void {
    if (event.key !== '?' || event.ctrlKey || event.metaKey || event.altKey) return
    if (gazePlotterRef?.getSession().modalState.activeModal) return
    const target = event.target as HTMLElement | null
    if (target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable)) return
    event.preventDefault()
    window.open(`${base}/docs/workspace/#keyboard-shortcuts`, '_blank', 'noopener')
  }

  // The browser's own prompt, only when closing would lose edits.
  function handleBeforeUnload(event: BeforeUnloadEvent): void {
    if (workspaceActions?.hasUnsavedWork) event.preventDefault()
  }

  // A link to the guide stays in the page and unmounts the workspace, which
  // beforeunload never sees: ask the same question here.
  beforeNavigate(navigation => {
    if (navigation.willUnload || !workspaceActions?.hasUnsavedWork) return
    if (!window.confirm('You have unsaved changes. Leave the app and discard them?')) {
      navigation.cancel()
    }
  })

  onMount(() => {
    const session = gazePlotterRef?.getSession()
    if (session) announceVersionOnce(session.toastState)
  })
</script>

<svelte:head>
  <title>{pageTitle}</title>
  <meta
    name="description"
    content="Free, open-source eye-tracking visualization in the browser: scarf plots, scanpaths, transition matrices and AOI metrics from Tobii, SMI, GazePoint, Varjo and Pupil Labs data. No registration, no data sent to a server."
  />
  <link rel="canonical" href="https://gazeplotter.com/" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="https://gazeplotter.com/" />
  <meta
    property="og:title"
    content="GazePlotter | Free Eye-Tracking Visualization"
  />
  <meta
    property="og:description"
    content="Scarf plots, scanpaths, transition matrices and AOI metrics from Tobii, SMI, GazePoint, Varjo and Pupil Labs data. Free, open source, runs in your browser."
  />
</svelte:head>

<!-- The homepage is the app: the workspace fills the screen; the study
     menu starts its bar and the help menu ends it. The menu
     drives it through getActions(). With nothing around it to scroll, the
     wheel pans. -->
<!-- A file dropped anywhere loads like one dropped on the workspace; the
     browser never opens it in place of the app. -->
<svelte:window
  onbeforeunload={handleBeforeUnload}
  onkeydown={handleHelpKey}
  ondragover={allowFileDrag}
  ondrop={event => {
    void unclaimedDrop(event)?.then(files => workspaceActions?.loadFiles(files))
  }}
/>

<main class="app">
  <h1 class="sr-only">GazePlotter</h1>
  <!-- Without JavaScript the loading card would spin forever; the guide works without it. -->
  <noscript>
    <p class="noscript">
      GazePlotter runs in your browser and needs JavaScript to open the workspace. Turn
      it on and reload, or <a href="{base}/docs/">read the guide</a>.
    </p>
  </noscript>
  <!-- The demo toast already says it loaded; a shared link keeps the success toast. -->
  <GazePlotter
    {load}
    options={{ quietInitialLoad: !dataUrl, examples }}
    bind:this={gazePlotterRef}
    gestures="canvas"
  >
    {#snippet lead(back: boolean)}
      <StudyMenu
        {back}
        name={studyName}
        actions={workspaceActions}
        {contextMenu}
        saveLabel={saveIndicator ? saveStatus[saveIndicator] : ''}
      />
    {/snippet}
    {#snippet trail(side: 'top' | 'right' | 'bottom')}
      <HelpMenu {contextMenu} {tooltip} {side} />
    {/snippet}
  </GazePlotter>
</main>

<style>
  /* A length, not 100%: the component's root has no height of its own
     for a percentage to resolve against. */
  .app {
    height: 100dvh;
    overflow: hidden;
    --gp-workspace-height: 100dvh;
  }

  .noscript {
    margin: 0;
    padding: 12px 16px;
    text-align: center;
    background: var(--c-white);
    border-bottom: 1px solid var(--c-border);
    color: var(--c-black);
  }

  .noscript a {
    color: inherit;
    text-decoration: underline;
  }
</style>
