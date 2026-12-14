<script lang="ts">
  import { useTooltipAction } from '$lib/tooltip'
  import { onDestroy, untrack } from 'svelte'
  import Undo2 from 'lucide-svelte/icons/undo-2'
  import Redo2 from 'lucide-svelte/icons/redo-2'
  import Select from '$lib/shared/components/Select.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { getStimuliOptions } from '$lib/plots/shared'
  import { stimulusItemOf } from '$lib/data/engine'
  import { getModalEntry } from '$lib/modals/modalEntry'
  import type { Library, LibraryStimulus } from './panelState.svelte'
  import AxisLibrary from './AxisLibrary.svelte'
  import EventLibrary from './EventLibrary.svelte'
  import EyeMovementLibrary from './EyeMovementLibrary.svelte'
  import AoiLibrary from './aoi-library/AoiLibrary.svelte'

  /**
   * The library dialog: one data library at a time, nearly full screen over
   * the workspace (full screen on phones), opened from the Prepare menu or a
   * plot pane's Edit link. Close, Esc or Back is the way out and returns
   * focus to where it was opened from. The plots behind it follow every
   * edit, so closing shows the result. The frame is the app's dialog
   * (`size: 'fill'`); the stimulus picker and undo/redo sit in its header.
   * Every library applies each edit at once, one undo step named on Undo;
   * the header's Undo and Redo go through the history router, which acts
   * on the open library while this dialog is in front; Esc goes through it.
   * Each dialog keeps its own stimulus, so a library opened over another
   * (Stimuli from an AOI's page) leaves the one below as it was.
   */
  interface Props {
    library: Library
    /** The stimulus it opens on; null: the first. */
    stimulus: LibraryStimulus | null
  }

  let { library, stimulus }: Props = $props()
  const tooltipAction = useTooltipAction()

  const { engine, prepare, workspace } = getGazePlotterSession()
  const entry = getModalEntry()

  // ── Stimulus scope (AOIs, Events, Eye movements: a stimulus, or all of them)
  const stimulusOptions = $derived(engine.metadata ? getStimuliOptions(engine) : [])
  const firstStimulus = $derived(Number(stimulusOptions[0]?.value ?? 0))
  const isStimulus = (value: LibraryStimulus | null): value is number =>
    typeof value === 'number' && stimulusOptions.some(o => o.value === String(value))
  let at = $state<LibraryStimulus | null>(untrack(() => stimulus))
  /** The stimulus asked for: a plot's link names a row, shown as the item it counts for. */
  const asked = $derived<LibraryStimulus | null>(typeof at === 'number' && engine.metadata ? stimulusItemOf(engine, at) : at)
  /** What the AOIs, Events and Eye movements libraries show: a stimulus, or all of them. */
  const scope = $derived<LibraryStimulus>(asked === 'all' || isStimulus(asked) ? asked : firstStimulus)
  const scopeOptions = $derived([{ value: 'all', label: 'All stimuli' }, ...stimulusOptions])
  const scopeValue = $derived(String(scope))
  /** Shows another stimulus here, or opens another library in place of this one. */
  function go(next: Library, to: LibraryStimulus) {
    if (next !== library) return prepare.open(next, to)
    at = to
    prepare.stimulus = to
  }
  const pickScope = (value: string) => go(library, value === 'all' ? 'all' : Number(value))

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
  // While this dialog is in front, Undo and Redo (header, keys, toasts) act on its library. Closing it ends its task as Done does.
  const router = workspace.router
  if (entry) onDestroy(router.place(entry.id, openUi.history))
  const scoped = $derived(library === 'aois' || library === 'events' || library === 'eyeMovements')
  /** A drawing task draws on one stimulus: the picker stays on it until Done or Cancel. */
  const drawing = $derived((aoiUi?.sketchTask ?? null) !== null)

  // Stimuli opens on its stimulus's page, and the one shown is the one the other libraries open on.
  const openedOn = untrack(() => at)
  if (stimuliUi && typeof openedOn === 'number') stimuliUi.picked = openedOn
  if (stimuliUi) stimuliUi.onopen = id => (prepare.stimulus = id)

  // ── The dialog frame: Esc climbs one level of the open library first ──────
  entry?.setHeader(headerControls)
  const typing = (target: EventTarget | null) => target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
  entry?.setEscape(target => !typing(target) && openUi.escape())

  function onPageKey(event: KeyboardEvent) {
    // A control that uses Alt + arrows itself (moving a row) has claimed the key.
    if (event.defaultPrevented || !scoped || !(entry?.isActive ?? true) || !event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return
    event.preventDefault()
    stepScope(event.key === 'ArrowDown' ? 1 : -1)
  }

  /** Undo and Redo take the last edit back or again: their titles name the step ("Undo rename"), and the change shows on its object (no toast). */
  const undoTitle = $derived(router.undoLabel ?? 'Undo')
  const redoTitle = $derived(router.redoLabel ?? 'Redo')
</script>

<svelte:window onkeydown={onPageKey} />

{#snippet headerControls()}
  <div class="trow">
    {#if scoped}
      <div class="scope" use:tooltipAction={{ content: drawing ? 'Finish or cancel the drawing to switch stimulus.' : 'Stimulus (Alt + Up and Alt + Down step through)', position: 'bottom' }}>
        <Select label="" ariaLabel="Stimulus" compact disabled={drawing} options={scopeOptions} value={scopeValue} onchange={e => pickScope(String(e.detail))} />
      </div>
    {/if}
    <span class="sp"></span>
    <button type="button" class="ctl" aria-label={undoTitle} use:tooltipAction={{ content: `${undoTitle} (Cmd Z)`, position: 'bottom' }} disabled={!router.canUndo} onclick={() => router.undo()}>
      <Undo2 size={16} />
      <span class="ctl-label">{undoTitle}</span>
    </button>
    <button type="button" class="ctl" aria-label={redoTitle} use:tooltipAction={{ content: `${redoTitle} (Shift Cmd Z)`, position: 'bottom' }} disabled={!router.canRedo} onclick={() => router.redo()}>
      <Redo2 size={16} />
      <span class="ctl-label">{redoTitle}</span>
    </button>
    <span class="hdiv"></span>
  </div>
{/snippet}

<div class="prepare">
  {#if aoiUi}
    <AoiLibrary
      ui={aoiUi}
      scope={scope === 'all' ? null : scope}
      onattach={stimulus => prepare.push('stimuli', stimulus)}
      onstimulus={stimulus => go('aois', stimulus === null ? 'all' : stimulus)}
    />
  {:else if stimuliUi}
    <AxisLibrary ui={stimuliUi} axis="stimulus" onaois={stimulus => prepare.open('aois', stimulus)} />
  {:else if participantsUi}
    <AxisLibrary ui={participantsUi} axis="participant" onaois={stimulus => prepare.open('aois', stimulus)} />
  {:else if eventUi}
    <EventLibrary ui={eventUi} scope={scope === 'all' ? null : scope} onscope={stimulus => go('events', stimulus)} />
  {:else if eyeUi}
    <EyeMovementLibrary ui={eyeUi} scope={scope === 'all' ? null : scope} />
  {/if}
</div>

<style>
  .prepare {
    display: flex;
    flex: 1;
    min-height: 0;
  }

  /* ── In the dialog's header, after the title ──────────────────────────── */
  .trow {
    display: flex;
    align-items: center;
    flex: 1;
    min-width: 0;
    gap: 4px;
    white-space: nowrap;
  }

  .hdiv {
    width: 1px;
    height: 20px;
    margin: 0 4px;
    background: var(--c-border);
    flex: none;
  }

  .scope {
    flex: 0 1 240px;
    min-width: 120px;
    margin-left: 8px;
  }

  .sp {
    flex: 1;
  }

  /* Undo names the edit it takes back; a long name ends in an ellipsis. */
  .ctl-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ctl {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    min-width: 32px;
    max-width: 260px;
    height: 32px;
    padding: 0 8px;
    font: inherit;
    font-size: var(--text-md);
    font-weight: 500;
    border: 0;
    border-radius: var(--rounded-md);
    background: transparent;
    color: var(--c-darkgrey);
    cursor: pointer;
    flex: none;
  }

  .ctl:hover:not(:disabled) {
    background: var(--c-lightgrey);
    color: var(--c-black);
  }

  .ctl:disabled {
    opacity: 0.45;
    cursor: default;
  }

  .ctl:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }

  @media (pointer: coarse) {
    .ctl {
      min-width: 44px;
      height: 44px;
    }
  }

  /* On a phone Undo and Redo are icons, named for screen readers. */
  @container (max-width: 640px) {
    .ctl-label {
      display: none;
    }
    .ctl {
      padding: 0;
    }
  }

  /* A narrow dialog: the picker gives way, Undo, Redo and Close keep their size. */
  @container (max-width: 520px) {
    .trow {
      gap: 6px;
    }

    .scope {
      min-width: 0;
      margin-left: 0;
    }

    .hdiv {
      display: none;
    }
  }
</style>
