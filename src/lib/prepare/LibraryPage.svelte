<script lang="ts">
  import { useTooltipAction } from '$lib/tooltip'
  import { onDestroy, untrack } from 'svelte'
  import type { Snippet } from 'svelte'
  import Select from '$lib/shared/components/Select.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { getStimuliOptions } from '$lib/plots/shared'
  import { stimulusItemOf } from '$lib/data/engine'
  import { onMount } from 'svelte'
  import { useContextMenu } from '$lib/context-menu'
  import { isTextEntryTarget } from '$lib/workspace/keys'
  import { comesBack, drill } from '$lib/shared/motion'
  import { setLibraryHost } from './kit/host'
  import { LIBRARY_LABELS, type Library, type LibraryStimulus, type OpenLibrary } from './panelState.svelte'
  import AxisLibrary from './AxisLibrary.svelte'
  import EventLibrary from './EventLibrary.svelte'
  import EyeMovementLibrary from './EyeMovementLibrary.svelte'
  import AoiLibrary from './aoi-library/AoiLibrary.svelte'

  /**
   * The library page: one data library at a time in the workspace's own
   * panel, as a plot's settings are, with its data on the grey surface over
   * the board; opened from the Prepare menu or a plot pane's Edit link. The
   * way back, Esc or Back, returns focus to where it was opened from. The
   * plots under it follow every edit, so going back shows the result. The
   * panel's first line holds the way back, then the title, with the
   * stimulus picker under it; Undo and Redo stand in the panel's foot. Every library applies each edit at once, one
   * undo step named on Undo; Undo and Redo go through the history router,
   * which acts on the open library while this page is in front; Esc goes
   * through it. Each page keeps its own stimulus, so a library opened over
   * another (Stimuli from an AOI's page) leaves the one below as it was.
   */
  interface Props {
    /** The library, the stimulus it opens on (null: the first), and its layer id. */
    open: OpenLibrary
    /** The library under this one, when this was opened from it: Back names it. */
    below: Library | null
    /** The front page, with no dialog over it: the one that takes keys. */
    isActive: boolean
    /** Not the front library: kept as it is, out of sight. */
    covered: boolean
    /** The host's identity of the study, the panel's first line (as over a plot's settings). */
    lead: Snippet<[boolean]> | undefined
    /** The grey surface over the board, where the library's data shows. */
    stage: HTMLElement | null
  }

  let { open, below, isActive, covered, lead, stage }: Props = $props()
  // A page is made for one library: a library opened in its place is another page. Its stimulus may be asked for again.
  const { library, id } = untrack(() => open)
  const tooltipAction = useTooltipAction()

  const { engine, prepare, workspace } = getGazePlotterSession()
  const contextMenuState = useContextMenu()

  // ── Stimulus scope (AOIs, Events, Eye movements: a stimulus, or all of them)
  const stimulusOptions = $derived(engine.metadata ? getStimuliOptions(engine) : [])
  const firstStimulus = $derived(Number(stimulusOptions[0]?.value ?? 0))
  const isStimulus = (value: LibraryStimulus | null): value is number =>
    typeof value === 'number' && stimulusOptions.some(o => o.value === String(value))
  let at = $derived<LibraryStimulus | null>(open.stimulus)
  /** The stimulus asked for: a plot's link names a row, shown as the item it counts for. */
  const asked = $derived<LibraryStimulus | null>(typeof at === 'number' && engine.metadata ? stimulusItemOf(engine, at) : at)
  /** What the AOIs, Events and Eye movements libraries show: a stimulus, or all of them. */
  const scope = $derived<LibraryStimulus>(asked === 'all' || isStimulus(asked) ? asked : firstStimulus)
  const scopeOptions = $derived([{ value: 'all', label: 'All stimuli' }, ...stimulusOptions])
  const scopeValue = $derived(String(scope))
  /** Shows another stimulus here. */
  function go(to: LibraryStimulus) {
    at = to
    prepare.stimulus = to
  }
  const pickScope = (value: string) => go(value === 'all' ? 'all' : Number(value))

  /** Alt + Up and Alt + Down step through the stimuli, like the picker; neither while an outline is being drawn on this one. */
  function stepScope(by: 1 | -1) {
    if (drawing) return
    const index = scopeOptions.findIndex(o => o.value === scopeValue)
    const next = scopeOptions[index + by]
    if (next) pickScope(next.value)
  }

  // ── The open library: what it shows (Prepare keeps it across closes), its Undo
  const opened = untrack(() => library)
  /** AOIs: what the library shows, kept across its own edits and across stimuli (one scope: the picker). */
  const aoiUi = opened === 'aois' ? prepare.uis.aois : null
  aoiUi?.follow(untrack(() => (scope === 'all' ? null : scope)))
  // Closed, the AOIs free their video decoder and media addresses; a reopen makes them again.
  onDestroy(() => aoiUi?.dispose())
  const stimuliUi = opened === 'stimuli' ? prepare.uis.stimuli : null
  const participantsUi = opened === 'participants' ? prepare.uis.participants : null
  const eventUi = opened === 'events' ? prepare.uis.events : null
  const eyeUi = opened === 'eyeMovements' ? prepare.uis.eyeMovements : null
  const openUi = prepare.uis[opened]
  // While this page is in front, Undo and Redo (header, keys, toasts) act on its library. Closing it ends its task as Done does.
  const router = workspace.router
  onDestroy(router.place(id, openUi.history))
  const scoped = $derived(library === 'aois' || library === 'events' || library === 'eyeMovements')
  /** A drawing task draws on one stimulus: the picker stays on it until Done or Cancel. */
  const drawing = $derived((aoiUi?.sketchTask ?? null) !== null)

  // The stimulus shown in Stimuli is the one the other libraries open on.
  if (stimuliUi) stimuliUi.onopen = id => (prepare.stimulus = id)

  // ── The page frame: Esc climbs one level of the open library first ────────
  setLibraryHost({
    get isActive() {
      return isActive
    },
    get covered() {
      return covered
    },
    get stage() {
      return stage
    },
    library,
    name: LIBRARY_LABELS[library],
    get lead() {
      return lead
    },
    get from() {
      return from
    },
    close: () => prepare.close(),
    scope: scopeRow,
  })

  function onEscape(event: KeyboardEvent) {
    // A dropdown in front owns this Escape; a control that used it has claimed it.
    if (event.key !== 'Escape' || event.defaultPrevented || !isActive || contextMenuState.current) return
    event.preventDefault()
    // A focused field is the nearer layer: the first Escape leaves it (its value is applied), the next one climbs.
    if (isTextEntryTarget(event)) {
      if (event.target instanceof HTMLElement) event.target.blur()
      return
    }
    if (!openUi.escape(home)) prepare.close()
  }

  // Focus goes in with the page and returns to what had it when the page goes.
  const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
  let page = $state<HTMLElement | null>(null)
  const pageBack = comesBack(() => covered)
  onMount(() => {
    if (isActive && page && !page.contains(document.activeElement)) page.focus({ preventScroll: true })
    // After the panel's view under the page is shown and in reach again.
    return () =>
      requestAnimationFrame(() => {
        if (returnFocus?.isConnected && !document.activeElement?.closest('[data-library-page]')) returnFocus.focus({ preventScroll: true })
      })
  })

  function onPageKey(event: KeyboardEvent) {
    // A control that uses Alt + arrows itself (moving a row) has claimed the key.
    if (event.defaultPrevented || !scoped || !isActive || !event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    stepScope(event.key === 'ArrowDown' ? 1 : -1)
  }

  // ── The way back: from the place another library opened this one on, straight to that library ──
  /** That place; null when the study opened this one, or a task waited here (its Cancel comes first). */
  const home = untrack(() => (below && !openUi.busy ? openUi.place.key : null))
  const from = $derived.by(() => {
    if (!below) return null
    const { key } = openUi.place
    return key === home || key === 'list' ? { label: LIBRARY_LABELS[below], onselect: () => prepare.close() } : null
  })
</script>

<svelte:window onkeydown={event => { onPageKey(event); onEscape(event) }} />

<!-- The panel's head is the library's own (`LibraryHead`, on every screen): the study's identity or the page's parent as the way back, the name or the page's own as the title. Here the stimulus picker, which holds at every level. -->
{#snippet scopeRow()}
  {#if scoped}
    <div class="scope" use:tooltipAction={{ content: drawing ? 'Finish or cancel the drawing to switch stimulus.' : 'Stimulus (Alt + Up and Alt + Down step through)', position: 'bottom' }}>
      <Select label="" ariaLabel="Stimulus" compact disabled={drawing} options={scopeOptions} value={scopeValue} onchange={e => pickScope(String(e.detail))} />
    </div>
  {/if}
{/snippet}

<div class="prepare" data-library-page role="region" aria-label={LIBRARY_LABELS[library]} tabindex="-1" bind:this={page} hidden={covered} in:drill|global={{ way: 'forward' }} {@attach pageBack}>
  {#if aoiUi}
    <AoiLibrary
      ui={aoiUi}
      scope={scope === 'all' ? null : scope}
      onattach={stimulus => prepare.push('stimuli', stimulus)}
      onstimulus={stimulus => go(stimulus === null ? 'all' : stimulus)}
    />
  {:else if stimuliUi}
    <AxisLibrary ui={stimuliUi} axis="stimulus" onaois={stimulus => prepare.push('aois', stimulus)} />
  {:else if participantsUi}
    <AxisLibrary ui={participantsUi} axis="participant" onaois={stimulus => prepare.push('aois', stimulus)} />
  {:else if eventUi}
    <EventLibrary ui={eventUi} scope={scope === 'all' ? null : scope} onscope={go} />
  {:else if eyeUi}
    <EyeMovementLibrary
      ui={eyeUi}
      scope={scope === 'all' ? null : scope}
      onscreen={() => {
        prepare.push('stimuli', prepare.stimulus ?? 'all')
        prepare.uis.stimuli.showScreen({ view: 'surface', at: null })
      }}
    />
  {/if}
</div>

<style>
  .prepare {
    display: flex;
    flex: 1;
    min-height: 0;
    min-width: 0;
  }

  .prepare[hidden] {
    display: none;
  }

  .prepare:focus {
    outline: none;
  }

  .scope {
    flex: none;
    padding: 0 16px 12px;
  }
</style>
