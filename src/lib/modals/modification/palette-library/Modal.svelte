<script lang="ts">
  import { useTooltipAction } from '$lib/tooltip'
  /**
   * The Color Palette Library: the built-in palettes and the workspace's own,
   * and an editor for making new ones, after QGIS's gradient ramp editor.
   * Built from the app's standard modal parts (Section, labelled inputs,
   * Button, HelpText, ModalButtons), like every other library.
   *
   * A palette is a name, a list of stops (position + colour) and how many
   * classes it is read in (steps). On the bar: click empty space to add a
   * stop, drag a marker to move it, drag it well off the bar or press Delete
   * to remove it. "Reverse colours" flips the stops. The colour-vision strips
   * show the palette as read with deuteranopia, protanopia and in greyscale;
   * a warning appears only when something is actually wrong. Built-ins never
   * change: saving one makes a copy.
   */
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { isTextEntryTarget } from '$lib/workspace/keys'
  import { Button, InputColor, InputNumber, InputText, Select } from '$lib/shared/components'
  import { HelpText, ModalButtons, Section } from '$lib/modals/shared/components'
  import {
    BUILTIN_PALETTES,
    COLOR_SCALE_STEPS,
    cssGradient,
    lowEndVanishes,
    reversedStops,
    sampleStops,
    scaleRamp,
    scaleFromPalette,
    simulateVision,
    sortedStops,
    type ColorRamp,
    type ColorScale,
    type ColorStop,
    type Palette,
    type VisionMode,
  } from '$lib/color'

  export interface Props {
    /** The plot's current scale: the editor opens on it. */
    initial: ColorScale
    /** Open on a fresh palette (a copy of `initial`) instead of `initial`'s own. */
    startNew?: boolean
    /** "Use in plot": the plot takes a copy of the palette's stops and steps. */
    onUse: (scale: ColorScale) => void
  }

  let { initial, startNew = false, onUse }: Props = $props()
  const tooltipAction = useTooltipAction()

  const { engine, workspace, modalState } = getGazePlotterSession()

  const own = $derived(engine.metadata?.palettes ?? [])
  const all = $derived<Palette[]>([...BUILTIN_PALETTES, ...own])
  const isBuiltin = (id: string) => BUILTIN_PALETTES.some(p => p.id === id)

  type Draft = { id: string | null; name: string; stops: ColorStop[]; steps: number }
  const copyStops = (stops: readonly ColorStop[]) => stops.map(s => ({ ...s }))

  function draftOf(palette: Palette): Draft {
    return { id: palette.id, name: palette.name, stops: copyStops(palette.stops), steps: palette.steps ?? 0 }
  }

  let draft = $state<Draft>(
    untrack(() => {
      const named = initial.palette ? all.find(p => p.id === initial.palette) : undefined
      if (named && !startNew) return draftOf(named)
      return {
        id: null,
        name: startNew ? 'New palette' : 'Custom',
        stops: copyStops(initial.stops),
        steps: initial.steps ?? 0,
      }
    })
  )
  let selected = $state(0)

  const stops = $derived(draft.stops)
  const current = $derived(stops[selected] ?? stops[0])
  const preview = $derived(scaleRamp(draft))
  const simulated = (ramp: ColorRamp, mode: VisionMode): ColorRamp => ({ ...ramp, colors: ramp.colors.map(c => simulateVision(c, mode)) })
  const editingBuiltin = $derived(draft.id !== null && isBuiltin(draft.id))

  const stepOptions = COLOR_SCALE_STEPS.map(n => ({
    label: n === 0 ? 'Continuous' : `${n} steps`,
    value: String(n),
  }))

  function open(palette: Palette) {
    draft = draftOf(palette)
    selected = 0
  }

  function newPalette() {
    draft = { id: null, name: 'New palette', stops: copyStops(draft.stops), steps: draft.steps }
    selected = 0
  }

  function reverse() {
    const sel = draft.stops[selected]
    draft.stops = reversedStops(draft.stops)
    // Follow the selected stop to its mirrored place.
    selected = Math.max(0, draft.stops.findIndex(s => s.c === sel?.c && Math.abs(s.p - (1 - (sel?.p ?? 0))) < 1e-9))
  }

  // --- Stops ------------------------------------------------------------
  let bar = $state<HTMLDivElement | null>(null)
  let drag = $state<{ pointer: number; startY: number; out: boolean } | null>(null)

  const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
  const positionAt = (clientX: number) => {
    const r = bar!.getBoundingClientRect()
    return clamp01((clientX - r.left) / r.width)
  }

  /** Keep stops ordered by position, following the selected one. */
  function resort() {
    const sel = draft.stops[selected]
    draft.stops = sortedStops(draft.stops)
    selected = Math.max(0, draft.stops.indexOf(sel))
  }

  function addAt(event: PointerEvent) {
    if (event.target !== bar) return
    const p = positionAt(event.clientX)
    draft.stops = [...draft.stops, { p, c: sampleStops(draft.stops, p) }]
    selected = draft.stops.length - 1
    resort()
  }

  function startDrag(event: PointerEvent, index: number) {
    selected = index
    ;(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId)
    drag = { pointer: event.pointerId, startY: event.clientY, out: false }
  }

  function moveDrag(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return
    draft.stops[selected].p = positionAt(event.clientX)
    // Dragged well below the bar: let go to remove (never below two stops).
    drag.out = draft.stops.length > 2 && Math.abs(event.clientY - drag.startY) > 40
  }

  function endDrag(event: PointerEvent) {
    if (!drag || event.pointerId !== drag.pointer) return
    if (drag.out) removeSelected()
    else resort()
    drag = null
  }

  function removeSelected() {
    if (draft.stops.length <= 2) return
    draft.stops = draft.stops.filter((_, i) => i !== selected)
    selected = Math.max(0, selected - 1)
  }

  function markerKey(event: KeyboardEvent, index: number) {
    selected = index
    const step = event.shiftKey ? 0.1 : 0.01
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      draft.stops[index].p = clamp01(draft.stops[index].p + (event.key === 'ArrowRight' ? step : -step))
      resort()
    } else if (event.key === 'Delete' || event.key === 'Backspace') {
      removeSelected()
    } else return
    event.preventDefault()
  }

  /** Delete or Backspace removes the selected stop from anywhere in the
   *  library, unless the key is editing text (Name, Position, a hex code).
   *  The grid ignores keys while a modal is open, so no plot is at risk. */
  function onWindowKey(event: KeyboardEvent) {
    if (event.key !== 'Delete' && event.key !== 'Backspace') return
    if (event.defaultPrevented || isTextEntryTarget(event)) return
    if (event.metaKey || event.ctrlKey || event.altKey) return
    event.preventDefault()
    removeSelected()
  }

  // --- Save / use ---------------------------------------------------------
  /** `name`, or "name 2", "name 3"… while another palette has it: two
   *  palettes of one name could not be told apart in the menu. */
  function uniqueName(name: string, id: string): string {
    const taken = new Set(all.filter(p => p.id !== id).map(p => p.name))
    if (!taken.has(name)) return name
    let n = 2
    while (taken.has(`${name} ${n}`)) n++
    return `${name} ${n}`
  }

  function save(): Palette {
    // A built-in or an unsaved draft becomes a new palette of the workspace's own.
    const id = draft.id && !isBuiltin(draft.id) ? draft.id : crypto.randomUUID()
    const name = uniqueName(draft.name.trim() || 'Untitled palette', id)
    const palette: Palette = {
      id,
      name,
      stops: sortedStops(draft.stops),
      ...(draft.steps ? { steps: draft.steps } : {}),
    }
    const next = own.some(p => p.id === id) ? own.map(p => (p.id === id ? palette : p)) : [...own, palette]
    workspace.apply({ type: 'updatePalettes', palettes: next, source: 'paletteLibrary.save' })
    draft = draftOf(palette)
    return palette
  }

  function remove() {
    if (!draft.id || isBuiltin(draft.id)) return
    const id = draft.id
    workspace.apply({ type: 'updatePalettes', palettes: own.filter(p => p.id !== id), source: 'paletteLibrary.delete' })
    open(BUILTIN_PALETTES[0])
  }

  /** The draft as its palette stands: unchanged if it matches the saved one. */
  function unchanged(): Palette | undefined {
    const named = draft.id ? all.find(p => p.id === draft.id) : undefined
    if (!named) return undefined
    const same =
      (named.steps ?? 0) === draft.steps &&
      JSON.stringify(sortedStops(named.stops)) === JSON.stringify(sortedStops(draft.stops))
    return same ? named : undefined
  }

  function use() {
    onUse(scaleFromPalette(unchanged() ?? save()))
    modalState.close()
  }
</script>

<svelte:window onkeydown={onWindowKey} />

<div class="library">
  <nav class="list" aria-label="Palettes">
    {#each BUILTIN_PALETTES as p (p.id)}
      <button type="button" class="item" aria-current={draft.id === p.id} onclick={() => open(p)}>
        <span class="swatch" style:background={cssGradient(scaleRamp(p))}></span>{p.name}
      </button>
    {/each}
    {#if own.length}
      <hr />
      {#each own as p (p.id)}
        <button type="button" class="item" aria-current={draft.id === p.id} onclick={() => open(p)}>
          <span class="swatch" style:background={cssGradient(scaleRamp(p))}></span>{p.name}
        </button>
      {/each}
    {/if}
    <hr />
    <button type="button" class="item" onclick={newPalette}>New palette</button>
  </nav>

  <div class="editor">
    <Section>
      <InputText label="Name" fill bind:value={draft.name} />
    </Section>

    <Section title="Colours">
      <div class="stack">
      <div>
      <div class="ramp">
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div
          class="bar"
          bind:this={bar}
          style:background={cssGradient(preview)}
          use:tooltipAction={{ content: 'Click to add a colour. Drag a marker off the bar to remove it.' }}
          onpointerdown={addAt}
        ></div>
        {#each stops as stop, i (i)}
          <button
            type="button"
            class="marker"
            class:out={drag?.out && i === selected}
            style:left="{stop.p * 100}%"
            aria-pressed={i === selected}
            aria-label="Stop {i + 1} at {Math.round(stop.p * 100)} %"
            onpointerdown={e => startDrag(e, i)}
            onpointermove={moveDrag}
            onpointerup={endDrag}
            onpointercancel={endDrag}
            onkeydown={e => markerKey(e, i)}
          ><i style:background={stop.c}></i></button>
        {/each}
      </div>
      <HelpText>Click the bar to add a colour and drag a marker to move it. Delete removes the selected one.</HelpText>
      </div>

      {#if current}
        <div class="fields">
          <InputColor
            label="Stop colour"
            width={140}
            value={current.c}
            oninput={e => (draft.stops[selected].c = e.detail)}
          />
          <InputNumber
            label="Position (%)"
            min={0}
            max={100}
            value={Math.round(current.p * 100)}
            onValueChange={v => {
              if (v === undefined) return
              draft.stops[selected].p = clamp01(v / 100)
              resort()
            }}
          />
          <div class="act">
            <Button size="sm" isDisabled={stops.length <= 2} onclick={removeSelected}>Remove stop</Button>
          </div>
        </div>
      {/if}

      <div class="fields">
        <Select
          label="Steps"
          options={stepOptions}
          value={String(draft.steps)}
          onchange={e => (draft.steps = Number(e.detail))}
        />
        <div class="act">
          <Button size="sm" onclick={reverse}>Reverse colours</Button>
        </div>
      </div>
      </div>
    </Section>

    <Section title="Colour-vision check">
      <div class="vision">
        <span>Deutan</span><div style:background={cssGradient(simulated(preview, 'deutan'))}></div>
        <span>Protan</span><div style:background={cssGradient(simulated(preview, 'protan'))}></div>
        <span>Grey</span><div style:background={cssGradient(simulated(preview, 'grey'))}></div>
      </div>
      {#if lowEndVanishes(stops)}
        <HelpText tone="alert">The lowest colour is almost white, so low values vanish on white.</HelpText>
      {/if}
    </Section>
  </div>
</div>

<ModalButtons
  buttons={[
    { label: 'Use in plot', onclick: use, variant: 'primary' },
    { label: editingBuiltin || draft.id === null ? 'Save as new' : 'Save', onclick: save },
    ...(draft.id && !editingBuiltin ? [{ label: 'Delete', onclick: remove }] : []),
    { label: 'Cancel', onclick: () => modalState.close() },
  ]}
/>

<style>
  .library {
    display: grid;
    grid-template-columns: 200px minmax(0, 1fr);
    gap: 24px;
    width: min(720px, 90vw);
  }

  /* The palettes as a menu-like list: the menu's row height, radius and
     state layer; the open one in the menu's chosen tint. */
  .list {
    display: flex;
    flex-direction: column;
    gap: 1px;
    padding-right: 16px;
    border-right: 1px solid var(--c-border);
  }

  hr {
    width: 100%;
    margin: 4px 0;
    border: 0;
    border-top: 1px solid var(--c-border);
  }

  .item {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 32px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--rounded-md);
    background: none;
    color: var(--c-black);
    font: inherit;
    font-size: var(--text-md);
    text-align: left;
    cursor: pointer;
    transition: background var(--transition-fast) ease;
  }

  .item:hover {
    background: var(--c-lightgrey);
  }

  .item[aria-current='true'] {
    background: color-mix(in srgb, var(--c-brand) 6%, var(--c-white));
    font-weight: 500;
  }

  .item:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }

  .swatch {
    flex: 0 0 48px;
    height: 12px;
    border-radius: 3px;
    box-shadow: inset 0 0 0 1px var(--c-border);
  }

  .editor {
    min-width: 0;
  }

  /* The Colours section's groups: the bar with its hint, the stop's fields,
     steps and direction, 16px apart. */
  .stack {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  /* Labelled fields side by side; a button sits right after the field it
     acts on, centred on the field's 34px box. */
  .fields {
    display: flex;
    align-items: flex-end;
    gap: 8px;
    flex-wrap: wrap;
  }

  .fields > :global(*) {
    min-width: 0;
  }

  .act {
    display: flex;
    align-items: center;
    height: 34px;
  }

  /* The bar, and under it a marker per stop whose stem reaches the bar's centre line. */
  .ramp {
    position: relative;
    height: 56px;
    user-select: none;
    touch-action: none;
  }

  .bar {
    position: absolute;
    inset: 0 0 auto;
    height: 32px;
    border-radius: var(--rounded-md);
    box-shadow: inset 0 0 0 1px var(--c-border);
    cursor: copy;
  }

  .marker {
    position: absolute;
    top: 16px;
    width: 16px;
    height: 36px;
    margin-left: -8px;
    padding: 0;
    border: 0;
    background: none;
    cursor: ew-resize;
  }

  .marker::before {
    content: '';
    position: absolute;
    left: 7px;
    top: 0;
    width: 2px;
    height: 22px;
    border-radius: 1px;
    background: var(--c-darkgrey);
    box-shadow: 0 0 0 1px color-mix(in srgb, #ffffff 85%, transparent);
  }

  .marker i {
    position: absolute;
    left: 2px;
    top: 22px;
    width: 12px;
    height: 12px;
    border-radius: 4px;
    box-shadow:
      0 0 0 2px var(--c-white),
      0 0 0 3px var(--c-well-edge-hover);
  }

  .marker[aria-pressed='true']::before {
    background: var(--c-black);
  }

  .marker[aria-pressed='true'] i {
    box-shadow:
      0 0 0 2px var(--c-white),
      0 0 0 3.5px var(--c-black);
  }

  .marker:focus-visible {
    outline: none;
  }

  .marker:focus-visible i {
    box-shadow:
      0 0 0 2px var(--c-white),
      0 0 0 4px var(--c-info);
  }

  .marker.out {
    opacity: 0.3;
  }

  .vision {
    display: grid;
    grid-template-columns: 56px minmax(0, 1fr);
    gap: 6px 8px;
    align-items: center;
  }

  .vision span {
    color: var(--c-darkgrey);
    font-size: var(--text-sm);
    font-family: var(--font-small);
    line-height: 16px;
  }

  .vision div {
    height: 14px;
    border-radius: 3px;
  }

  @media (max-width: 640px) {
    .library {
      grid-template-columns: 1fr;
    }

    .list {
      border-right: 0;
      border-bottom: 1px solid var(--c-border);
      padding: 0 0 8px;
    }
  }
</style>
