<script lang="ts">
  // Direct file import (not the pane barrel): PaneSectionList renders this
  // component, so going through the barrel would create a module cycle.
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'
  import {
    Select,
    SegmentedControl,
    InputCheck,
    InputNumber,
    InputColor,
  } from '$lib/shared/components'
  import { getGazePlotterSession } from '$lib/session'
  import { paletteScale, type ColorScale } from '$lib/color/scale'
  import { createBulkContext } from './common'
  import { segmentable } from './segmentable'
  import { fieldDefault, sameValue, tracksDefault } from './defaults'
  import ColorScaleField from '../ColorScaleField.svelte'
  import ScaleRangePair from './ScaleRangePair.svelte'
  import { buildValueRangePatch } from '../../valueRange'
  import ContractMetricSelect from '../ContractMetricSelect.svelte'
  import { INCLUDED_LABEL, ONE_ITEM_LABEL } from './labels'
  import { resolvePlotDefinition } from '$lib/plots/registry'
  import { createCommandSourcePlotPattern } from '$lib/workspace/commands'
  import type {
    PaneSectionItem,
    SchemaPaneSectionEntry,
    SectionField,
    SectionFieldCtx,
  } from '$lib/plots/definePlot'

  /**
   * The one renderer behind every schema pane section (`fields`-shaped
   * `PaneSectionEntry`). Owns what the hand-written sections used to repeat:
   * bulk context + command provenance, Mixed display, `?? default` fallbacks,
   * the collapsed-header summary, visibility gating, and the layout: one row
   * per field (label | control), an "Edit…" beside a select. Nothing more by
   * design.
   */
  let { item, entry }: { item: PaneSectionItem; entry: SchemaPaneSectionEntry } =
    $props()

  const { engine, workspace, modalState } = getGazePlotterSession()
  const source = $derived(createCommandSourcePlotPattern(item, 'pane'))
  // The renderer is deliberately untyped over the concrete settings shape;
  // schema fields are validated against the plot's defaults at registration.
  const bulk = createBulkContext<any>(() => item)

  const ctx: SectionFieldCtx = {
    engine,
    workspace,
    modalState,
    get item() { return item },
    get source() { return source },
    get settings() {
      return item.settings as Record<string, unknown>
    },
    common: read => bulk.common(read),
    update: patch => bulk.update(patch),
  }

  function fieldVisible(f: SectionField): boolean {
    return f.showWhen?.(ctx) ?? true
  }

  function fieldState(f: SectionField): { value: unknown; mixed: boolean } {
    // Display-only: no settings key to read.
    if (f.kind === 'info') return { value: undefined, mixed: false }
    if ((f.kind === 'enum' || f.kind === 'number') && f.read) {
      return bulk.common(s => f.read!(s as Record<string, unknown>, engine))
    }
    const fallback = 'default' in f ? f.default : undefined
    return bulk.common(s => (s as Record<string, unknown>)[f.key] ?? fallback)
  }

  function optionsOf(
    f: Extract<SectionField, { kind: 'enum' }>
  ): readonly { value: string; label: string }[] {
    return typeof f.options === 'function' ? f.options(ctx) : f.options
  }

  function labelOf(f: SectionField): string | undefined {
    if ('label' in f && f.label) {
      return typeof f.label === 'function' ? f.label(ctx) : f.label
    }
    return undefined
  }

  // Changed-from-default: against the plot's own defaults for this stimulus.
  const defaults = $derived(
    resolvePlotDefinition(item.type).getDefaultSettings({
      stimulusId: item.settings.stimulusId as number | undefined,
    }) as Record<string, unknown>
  )

  function changedOf(f: SectionField): boolean {
    if (!tracksDefault(f) || !('key' in f)) return false
    const d = fieldDefault(f, defaults)
    const state = bulk.common(s => (s as Record<string, unknown>)[f.key] ?? d)
    return !state.mixed && !sameValue(state.value, d)
  }

  function rangeChanged(f: SectionField): boolean {
    if (f.kind === 'scaleRange') {
      const r = bulk.common(s => (s as Record<string, unknown>)[f.key] as number[] | undefined)
      return !r.mixed && !sameValue(r.value ?? [0, 0], fieldDefault(f, defaults) ?? [0, 0])
    }
    if (f.kind === 'stimulusColorRange') {
      const r = bulk.common(s => s.stimuliColorValueRanges?.[s.stimulusId] ?? [0, 0])
      return !r.mixed && !sameValue(r.value, [0, 0])
    }
    if (f.kind === 'colorScale') {
      // Changed: another palette (steps and direction come with the palette).
      const c = bulk.common(s => {
        const scale = s.colorScale as ColorScale | undefined
        return !!scale && (scale.palette !== f.palette || !!scale.steps)
      })
      return !c.mixed && !!c.value
    }
    return false
  }

  const sectionChanged = $derived(
    entry.fields.some(f => fieldVisible(f) && (changedOf(f) || rangeChanged(f)))
  )

  function resetSection() {
    // One command: every tracked setting back to its default, ranges to Auto.
    bulk.updateEach(s => {
      const patch: Record<string, unknown> = {}
      for (const f of entry.fields) {
        if (tracksDefault(f) && 'key' in f) patch[f.key] = fieldDefault(f, defaults)
        else if (f.kind === 'scaleRange') patch[f.key] = fieldDefault(f, defaults) ?? [0, 0]
        else if (f.kind === 'stimulusColorRange') {
          const ranges = [...(s.stimuliColorValueRanges ?? [])]
          ranges[s.stimulusId] = [0, 0]
          patch.stimuliColorValueRanges = ranges
        } else if (f.kind === 'colorScale') patch.colorScale = paletteScale(f.palette)
      }
      return patch
    })
  }

  const editOf = (f: SectionField) =>
    f.edit ? { label: f.edit.label, onclick: () => f.edit!.onclick(ctx) } : undefined

  const summary = $derived.by(() => {
    if (entry.summary) return entry.summary(ctx)
    const enums = entry.fields.filter(f => f.kind === 'enum')
    const sf = enums.find(f => f.summary) ?? enums[0]
    if (!sf) return undefined
    const { value, mixed } = fieldState(sf)
    if (mixed) return 'Mixed'
    // Option values are always strings; numeric settings compare via String().
    return optionsOf(sf).find(o => o.value === String(value))?.label ?? String(value ?? '')
  })

  function commitNumber(
    f: Extract<SectionField, { kind: 'number' }>,
    v: number | undefined
  ) {
    // An emptied input commits the field default, else recommits the current
    // value — the two fallback behaviors the hand-written sections used.
    bulk.update({ [f.key]: v ?? f.default ?? fieldState(f).value })
  }

  // Read-override number fields display a DERIVED value, but InputNumber
  // echoes the last typed number past blur. Remounting on blur re-reads the
  // authority; keyed per field, and focus is already gone when it fires.
  let readNumberEpoch = $state<Record<string, number>>({})

  function commitScaleRange(
    f: Extract<SectionField, { kind: 'scaleRange' }>,
    next: { min?: number; max?: number }
  ) {
    // Merge the untouched bound from each item's OWN pair so a bulk edit of
    // one bound never clobbers peers' other bound.
    bulk.updateEach(s => {
      const r = ((s as Record<string, unknown>)[f.key] as [number, number]) ?? [0, 0]
      return { [f.key]: [next.min ?? r[0], next.max ?? r[1]] }
    })
  }
</script>

{#snippet fieldControl(f: SectionField)}
  {@const visible = fieldVisible(f)}
  <!-- A hidden control keeps its mount but not its display state: read
       overrides, dynamic options, and dynamic labels can be expensive (the
       scangraph's derive a full similarity matrix), and an invisible control
       shows nothing. -->
  {@const state = visible ? fieldState(f) : { value: undefined, mixed: false }}
  {@const label = visible ? labelOf(f) : undefined}
  <!-- Keep-mounted visibility for every control: `display: none` instead
       of `{#if}` so bindable plumbing never tears down mid-edit. -->
  <div style:display={visible ? 'contents' : 'none'}>
    {#if f.kind === 'colorScale'}
      <ColorScaleField
        scale={state.mixed ? undefined : (state.value as ColorScale | undefined)}
        mixed={state.mixed}
        defaultPalette={f.palette}
        onCommit={next => bulk.update({ colorScale: next })}
      />
    {:else if f.kind === 'enum' && segmentable(f)}
      <SegmentedControl
        options={optionsOf(f)}
        label={label ?? ''}
        value={String(state.value ?? '')}
        mixed={state.mixed}
        onchange={e =>
          bulk.update({
            [f.key]: f.valueKind === 'number' ? Number(e.detail) : e.detail,
          })}
      />
    {:else if f.kind === 'enum'}
      <Select
        options={visible ? optionsOf(f) : []}
        label={label}
        compact
        value={String(state.value ?? '')}
        mixed={state.mixed}
        editAction={editOf(f)}
        onchange={e =>
          bulk.update({
            [f.key]: f.valueKind === 'number' ? Number(e.detail) : e.detail,
          })}
      />
    {:else if f.kind === 'boolean'}
      <InputCheck
        label={label ?? ''}
        compact
        checked={!!state.value}
        mixed={state.mixed}
        onchange={e => bulk.update({ [f.key]: (e as CustomEvent<boolean>).detail })}
      />
    {:else if f.kind === 'number'}
      {#key f.read ? (readNumberEpoch[f.key] ?? 0) : 0}
        <InputNumber
          id="{entry.key}-{f.key}"
          label={label ?? ''}
          compact
          value={f.emptyLabel !== undefined && state.value === f.default
            ? undefined
            : (state.value as number)}
          placeholder={f.emptyLabel}
          allowEmpty={f.emptyLabel !== undefined}
          mixed={state.mixed}
          min={f.min}
          max={f.max}
          step={typeof f.step === 'function' ? f.step(ctx) : f.step}
          unit={visible ? (typeof f.unit === 'function' ? f.unit(ctx) : f.unit) : undefined}
          autoValue={visible ? f.autoValue?.(ctx) : undefined}
          onValueChange={v => commitNumber(f, v)}
          onBlur={f.read
            ? () => (readNumberEpoch[f.key] = (readNumberEpoch[f.key] ?? 0) + 1)
            : undefined}
        />
      {/key}
    {:else if f.kind === 'color'}
      <InputColor
        label={label ?? ''}
        compact
        width={40}
        value={state.value as string}
        mixed={state.mixed}
        mixedColors={state.mixed ? bulk.distinct(s => (s as Record<string, unknown>)[f.key] as string) : undefined}
        oninput={e => bulk.update({ [f.key]: e.detail })}
      />
    {:else if f.kind === 'scaleRange'}
      <ScaleRangePair
        idPrefix="{entry.key}-{f.key}"
        min={bulk.common(s => ((s as Record<string, unknown>)[f.key] as [number, number])?.[0] ?? 0)}
        max={bulk.common(s => ((s as Record<string, unknown>)[f.key] as [number, number])?.[1] ?? 0)}
        inputMax={f.inputMax}
        step={f.step}
        onUpdate={next => commitScaleRange(f, next)}
      />
    {:else if f.kind === 'stimulusColorRange'}
      {@const rangeMin = bulk.common(s => s.stimuliColorValueRanges?.[s.stimulusId]?.[0] ?? 0)}
      {@const rangeMax = bulk.common(s => s.stimuliColorValueRanges?.[s.stimulusId]?.[1] ?? 0)}
      <ScaleRangePair
        idPrefix="{entry.key}-{f.key}"
        min={rangeMin}
        max={rangeMax}
        inputMax={f.inputMax}
        step={f.step}
        onUpdate={next => {
          // Patch PER ITEM from each plot's own per-stimulus ranges and its
          // own stimulusId — broadcasting the representative's full array
          // would clobber other selected plots' ranges for their other stimuli.
          bulk.updateEach(s => {
            const r = s.stimuliColorValueRanges?.[s.stimulusId] ?? [0, 0]
            const draft = { minValue: next.min ?? r[0], maxValue: next.max ?? r[1] }
            const committed = { minValue: r[0], maxValue: r[1] }
            const patch = buildValueRangePatch(
              draft,
              committed,
              s.stimuliColorValueRanges,
              s.stimulusId
            )
            return patch ? { stimuliColorValueRanges: patch } : null
          })
        }}
      />
    {:else if f.kind === 'info'}
      <p class="info-description">{f.description}</p>
    {:else if f.kind === 'metrics'}
      {@const contract = resolvePlotDefinition(item.type).consumesMetrics}
      {#if contract}
        <ContractMetricSelect
          {engine}
          {contract}
          mixed={state.mixed}
          metricInstanceIds={state.mixed ? [] : ((state.value as string[]) ?? [])}
          onMetricsChange={ids => {
            bulk.update({ [f.key]: ids })
          }}
          label={contract.multiSelect ? INCLUDED_LABEL : ONE_ITEM_LABEL}
          editAction={editOf(f)}
        />
      {/if}
    {/if}
  </div>
{/snippet}

<PaneSection
  title={entry.title}
  definition={entry.definition}
  {summary}
  onReset={sectionChanged ? resetSection : undefined}
>
  {#each entry.fields as f, i (i)}
    {@render fieldControl(f)}
  {/each}
</PaneSection>

<style>
  /* Help text sits in the control column, under the control it explains. */
  .info-description {
    margin: 2px 0 4px 128px;
    font-size: var(--text-xs);
    font-family: var(--font-small);
    line-height: 16px;
    color: var(--c-darkgrey);
    text-wrap: pretty;
  }
</style>
