<script lang="ts">
  import Trash2 from 'lucide-svelte/icons/trash-2'
  import type { ShapeKind } from '$lib/data/hits/types'
  import { cornerCountAt, cornerRunKeys, isStill, shapeAt } from '$lib/data/aois/outlines'
  import { deleteCornerWords, REFUSE } from '$lib/data/library/words'
  import { clock } from '$lib/data/library/format'
  import SegmentedControl from '$lib/shared/components/SegmentedControl.svelte'
  import InputNumber from '$lib/shared/components/InputNumber.svelte'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import PaneEditRow from '$lib/workspace/pane/PaneEditRow.svelte'
  import { frameNumbers, withFrameNumber, type FrameNumbers } from './geometry'
  import { getLibraryUi } from './ui.svelte'

  /**
   * One outline's shape, next to it: its kind (Box, Oval, Polygon; each
   * change one undo step, at every keyframe), on a polygon whether a drag
   * takes its frame or its corners, the selected corner's delete control
   * (it says how many keyframes it changes), and its frame as exact numbers
   * at the playhead: centre, size and angle, typed and committed on Enter or
   * leaving the field (one undo step; between keyframes it makes one, like a
   * drag). Hidden at the playhead, nothing here takes an edit.
   */
  interface Props {
    aoi: string
    index: number
  }

  let { aoi, index }: Props = $props()
  const ui = getLibraryUi()

  const part = $derived.by(() => {
    void ui.version
    const s = ui.scope
    return s === null ? null : (ui.data.outlines(s, aoi)[index] ?? null)
  })
  const at = $derived(ui.editUs)
  const shape = $derived(part ? shapeAt(part, at) : null)
  const hidden = $derived(part !== null && ui.hiddenNow(aoi, index))
  const corners = $derived(part?.kind === 'polygon' && ui.cornersOn(aoi, index))
  const corner = $derived(corners ? ui.cornerOf(aoi, index) : null)
  const runTime = $derived(part && !isStill(part) ? at : null)
  const runKeys = $derived(part ? cornerRunKeys(part, runTime) : 1)
  const cornerCount = $derived(part ? cornerCountAt(part, runTime) : 0)
  const numbers = $derived(shape ? frameNumbers(shape) : null)

  const KINDS = [
    { value: 'box', label: 'Box' },
    { value: 'ellipse', label: 'Oval' },
    { value: 'polygon', label: 'Polygon' },
  ]
  const MODES = [
    { value: 'frame', label: 'Frame' },
    { value: 'corners', label: 'Corners' },
  ]

  const kindOf = (value: string): ShapeKind => (value === 'ellipse' ? 'ellipse' : value === 'polygon' ? 'polygon' : 'box')

  function setKind(value: string) {
    const to = kindOf(value)
    if (!part || part.kind === to || hidden) return
    // A polygon is made to move its corners: it opens on them.
    if (ui.editOutline(aoi, index, { kind: 'kind', to }) && to === 'polygon') ui.setCorners(aoi, index, true)
  }

  function deleteCorner() {
    if (corner === null || hidden) return
    if (cornerCount <= 3) {
      ui.refuse(REFUSE.fewCorners)
      return
    }
    if (ui.editOutline(aoi, index, { kind: 'remove-corner', timeUs: at, index: corner })) ui.selectCorner(aoi, index, null)
  }

  /** A typed number, held until Enter or leaving the field commits it. */
  let typed = $state<{ field: keyof FrameNumbers; value: number } | null>(null)

  function commit() {
    const t = typed
    typed = null
    if (!t || !shape || hidden) return
    const next = withFrameNumber(shape, t.field, t.value)
    if (next !== shape) ui.reshape(aoi, index, next)
  }

  /** Enter commits the typed number and leaves the field; Esc drops it and leaves. Out of the field, Cmd+Z reaches the history again. */
  function enter(event: KeyboardEvent) {
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    event.preventDefault()
    if (event.key === 'Escape') {
      event.stopPropagation()
      typed = null
    }
    if (event.target instanceof HTMLElement) event.target.blur()
  }

  const shown = (v: number) => Math.round(v * 10) / 10
</script>

{#snippet number(field: keyof FrameNumbers, label: string)}
  <InputNumber
    compact
    showLabel={false}
    {label}
    min={-1e9}
    step="any"
    disabled={hidden}
    value={numbers ? shown(numbers[field]) : undefined}
    onValueChange={v => (typed = v === undefined ? null : { field, value: v })}
    onBlur={commit}
  />
{/snippet}

{#if part && shape && numbers}
  <SegmentedControl label="Shape" options={KINDS.map(k => ({ ...k, disabled: hidden, disabledReason: REFUSE.hiddenHere(clock(at)) }))} value={part.kind} onchange={e => setKind(e.detail)} />
  {#if part.kind === 'polygon'}
    <SegmentedControl label="Drag moves" options={MODES} value={corners ? 'corners' : 'frame'} onchange={e => ui.setCorners(aoi, index, e.detail === 'corners')} />
  {/if}
  {#if corners && corner !== null}
    <PaneEditRow>
      <PaneEditLink icon={Trash2} keyshortcuts="Delete" disabled={hidden || cornerCount <= 3} title={cornerCount <= 3 ? REFUSE.fewCorners : undefined} onclick={deleteCorner}>
        {deleteCornerWords(runKeys)}
      </PaneEditLink>
    </PaneEditRow>
  {/if}
  <!-- Enter commits the typed number; so does leaving the field. Esc drops it. -->
  <div class="numbers" role="presentation" onkeydown={enter}>
    <div class="pair" role="group" aria-label="Centre in pixels">
      <span class="label" aria-hidden="true">Centre x, y / px</span>
      <span class="fields">{@render number('x', 'Centre x / px')}{@render number('y', 'Centre y / px')}</span>
    </div>
    <div class="pair" role="group" aria-label="Size in pixels">
      <span class="label" aria-hidden="true">Width, height / px</span>
      <span class="fields">{@render number('width', 'Width / px')}{@render number('height', 'Height / px')}</span>
    </div>
    <div class="pair" role="group" aria-label="Angle in degrees">
      <span class="label" aria-hidden="true">Angle / °</span>
      <span class="fields">{@render number('angle', 'Angle / °')}<span></span></span>
    </div>
  </div>
{/if}

<style>
  /* The pane row grid (120 px label column, then the control), two fields side by side. */
  .pair {
    display: grid;
    grid-template-columns: 120px minmax(0, 1fr);
    column-gap: 8px;
    align-items: start;
    min-height: 32px;
    padding-block: 2px;
    box-sizing: border-box;
  }
  .label {
    padding-block: 6px;
    font-size: var(--text-sm);
    font-family: var(--font-small);
    line-height: 16px;
    color: var(--c-darkgrey);
    white-space: nowrap;
  }
  .fields {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px;
    min-width: 0;
  }
</style>
