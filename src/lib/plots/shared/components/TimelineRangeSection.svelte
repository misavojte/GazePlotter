<script lang="ts" generics="TType extends string, TSettings extends TimelineRangeSettings">
  /**
   * Shared "range" section used by every plot pane that has start/end bounds.
   *
   * Each bound is a source and a number. Source `Time` keeps the classic
   * meaning: ms from time 0 (End 0 = Auto). An event source makes the number an
   * offset (ms, may be negative) from an occurrence of that event in each
   * trial, so every participant gets their own window (`resolveTimeWindow`).
   *
   * The source menus show only when there is a choice (`rangeSources`): without
   * events on the edited plots' stimuli the section is the two times, a note
   * saying why and what events add, and the action that imports them. The note
   * is text, never a disabled menu row.
   *
   * A plot with an index-based mode passes `ordinalMode` (data from its pane
   * entry's `props` — scarf): while the predicate holds on the representative
   * settings, the section edits the given ordinal keys and renders "Ordinal
   * range" with numbers only (indices have no events).
   */
  import { InputNumber, Select } from '$lib/shared/components'
  import { PaneSection, PaneEditLink, PaneEditRow } from '$lib/workspace/pane'
  import { getGazePlotterSession } from '$lib/session'
  import { createBulkContext } from './sections/common'
  import type { PlotItemContract } from '../../definePlot'
  import {
    POINT_OPTIONS,
    endOfEvent,
    endSourceOptions,
    endSourceValue,
    occurrenceOptions,
    rangeSources,
    timeRangeOf,
    type TimelineRangeSettings,
  } from '../timeRange'
  import { anchorTerm, isDuring } from '$lib/data/engine/timeWindow'

  interface Props {
    item: PlotItemContract<TType, TSettings>
    /** Ordinal-index editing mode (dual-mode plots; scarf). */
    ordinalMode?: {
      when: (settings: TSettings) => boolean
      startKey: keyof TSettings & string
      endKey: keyof TSettings & string
    }
  }

  let { item, ordinalMode }: Props = $props()

  const { engine, ingest } = getGazePlotterSession()
  const settings = $derived(item.settings)
  // Edits target this item, or every selected item in a bulk (multi-select)
  // pane. Same command either way (single = set of one).
  const bulk = createBulkContext<TSettings>(() => item)

  // Stable per-plot ids to keep label associations correct when multiple
  // panes mount simultaneously (e.g. side-by-side tab views).
  const idPrefix = $derived(`timeline-${item.type}-${item.id}`)

  const ordinal = $derived(ordinalMode ? ordinalMode.when(settings) : false)

  // The settings keys of each bound.
  const KEYS = {
    start: { event: 'timelineStartEvent', ms: 'timelineStart', occurrence: 'timelineStartOccurrence', point: 'timelineStartPoint' },
    end: { event: 'timelineEndEvent', ms: 'timelineEnd', occurrence: 'timelineEndOccurrence', point: 'timelineEndPoint' },
  } as const
  type Bound = keyof typeof KEYS

  // Bulk-aware display of one bound: the value common to the whole edit set,
  // or "Mixed". `kind` says what its number is: a time, an offset from an
  // event, or (bulk) both.
  const boundState = (b: Bound) => {
    const k = KEYS[b]
    const ordinalKey = b === 'start' ? ordinalMode?.startKey : ordinalMode?.endKey
    const onEvent = bulk.common(s => !!s[k.event])
    return {
      ms:
        ordinal && ordinalKey
          ? { value: settings[ordinalKey] as number | undefined, mixed: false }
          : bulk.common(s => s[k.ms]),
      event: bulk.common(s => s[k.event] || ''),
      // The source menu's value: the end reads "End of <event>" while the range is "during".
      source: bulk.common(s => (b === 'end' ? endSourceValue(timeRangeOf(s)) : s[k.event] || '')),
      during: bulk.common(s => isDuring(timeRangeOf(s))),
      occurrence: bulk.common(s => String(s[k.occurrence] ?? 1)),
      point: bulk.common(s => s[k.point] ?? 'onset'),
      kind: onEvent.mixed ? ('mixed' as const) : onEvent.value ? ('event' as const) : ('time' as const),
    }
  }
  const start = $derived(boundState('start'))
  const end = $derived(boundState('end'))

  // What the bounds can count from, over the edited plots' stimuli. The menus
  // show while there is a choice, or while a bound names an event (so it can
  // go back to Time).
  const stimulusIds = $derived(
    bulk.distinct(s => (s as { stimulusId?: number }).stimulusId).filter((id): id is number => typeof id === 'number')
  )
  const boundEvents = $derived([
    ...bulk.distinct(s => s.timelineStartEvent || ''),
    ...bulk.distinct(s => s.timelineEndEvent || ''),
  ])
  const sources = $derived(rangeSources(engine, stimulusIds, boundEvents))
  const showSources = $derived(sources.hasEvents || boundEvents.some(Boolean))

  // The End at menu leads with "End of <start event>" when that event lasts.
  const endOptions = $derived(
    endSourceOptions(engine, stimulusIds, sources.options, start.event.mixed ? undefined : start.event.value)
  )

  /** Switching a bound's source restarts it: a time is no offset, and another
   *  event starts again at its first onset. "End of <event>" is that event's
   *  first end after the start. */
  function setSource(b: Bound, value: string) {
    const k = KEYS[b]
    const endOf = endOfEvent(value)
    bulk.update({
      [k.event]: endOf ?? value,
      [k.ms]: 0,
      [k.occurrence]: undefined,
      [k.point]: endOf ? 'end' : undefined,
    } as Partial<TSettings>)
  }

  function setMs(b: Bound, v: number | undefined) {
    const ordinalKey = b === 'start' ? ordinalMode?.startKey : ordinalMode?.endKey
    bulk.update({ [ordinal && ordinalKey ? ordinalKey : KEYS[b].ms]: v } as Partial<TSettings>)
  }

  // The number's label names what it is; a bulk set of times and offsets says both.
  const msLabel = (b: Bound, kind: 'time' | 'event' | 'mixed') =>
    kind === 'event'
      ? 'Offset / ms'
      : kind === 'mixed'
        ? `${b === 'start' ? 'Start' : 'End'} or offset / ms`
        : b === 'start'
          ? 'Start / ms'
          : 'End / ms (0 = Auto)'

  // Short readout: Full, 500-Auto, 2nd Task start +200 → Response (end), During GIS visible.
  const boundText = (s: typeof start, open: string) => {
    const v = s.ms.value ?? 0
    if (!s.event.value) return v ? String(v) : open
    const name = anchorTerm(s.event.value, Number(s.occurrence.value), s.point.value)
    return v ? `${name} ${v > 0 ? '+' : '−'}${Math.abs(v)}` : name
  }
  const rangeSummary = $derived.by(() => {
    const parts = [start, end].flatMap(s => [s.ms, s.event, s.occurrence, s.point])
    if (parts.some(c => c.mixed)) return 'Mixed'
    if (end.during.value) {
      const r = timeRangeOf(settings)
      return `During ${anchorTerm(r.startEvent ?? '', r.startOccurrence)}`
    }
    if (!start.event.value && !end.event.value)
      return !start.ms.value && !end.ms.value ? 'Full' : `${start.ms.value ?? 0}-${end.ms.value || 'Auto'}`
    return `${boundText(start, '0')} → ${boundText(end, 'Auto')}`
  })
</script>

<!-- One bound with a source: [source ▾][number], and with an event, [occurrence ▾][point ▾]
     right under it (grouped tighter than the two bounds are apart). -->
{#snippet boundRows(b: Bound, s: typeof start)}
  {@const k = KEYS[b]}
  {@const name = b === 'start' ? 'Start' : 'End'}
  <div class="bound">
    <div class="row">
      <Select
        compact
        label="{name} at"
        options={b === 'end' ? endOptions : sources.options}
        value={s.source.value}
        mixed={s.source.mixed}
        onchange={e => setSource(b, e.detail as string)}
      />
      <InputNumber
        id="{idPrefix}-{b}"
        label={msLabel(b, s.kind)}
        value={s.ms.value}
        mixed={s.ms.mixed}
        min={s.kind === 'time' ? 0 : -Infinity}
        compact
        allowEmpty
        onValueChange={v => setMs(b, v)}
      />
    </div>
    <!-- "End of <event>" already says which occurrence and point. -->
    {#if s.kind === 'event' && !(b === 'end' && s.during.value && !s.during.mixed)}
      <div class="row">
        <Select
          compact
          ariaLabel="{name} occurrence"
          options={occurrenceOptions(engine, stimulusIds, s.event.value, b, Number(s.occurrence.value))}
          value={s.occurrence.value}
          mixed={s.occurrence.mixed}
          onchange={e => bulk.update({ [k.occurrence]: Number(e.detail) } as Partial<TSettings>)}
        />
        <Select
          compact
          ariaLabel="{name} point"
          options={POINT_OPTIONS}
          value={s.point.value}
          mixed={s.point.mixed}
          onchange={e => bulk.update({ [k.point]: e.detail } as Partial<TSettings>)}
        />
      </div>
    {/if}
  </div>
{/snippet}

<PaneSection title={ordinal ? 'Ordinal range' : 'Time range'} summary={rangeSummary}>
  {#if ordinal || !showSources}
    <!-- Numbers only: ordinal indices, or times while there is no event to count from. -->
    <div class="row">
      <InputNumber
        id="{idPrefix}-start"
        label={ordinal ? 'Start' : 'Start / ms'}
        value={start.ms.value}
        mixed={start.ms.mixed}
        min={0}
        compact
        allowEmpty
        onValueChange={v => setMs('start', v)}
      />
      <InputNumber
        id="{idPrefix}-end"
        label={ordinal ? 'End (0 = Auto)' : 'End / ms (0 = Auto)'}
        value={end.ms.value}
        mixed={end.ms.mixed}
        min={0}
        compact
        allowEmpty
        onValueChange={v => setMs('end', v)}
      />
    </div>
  {:else}
    {@render boundRows('start', start)}
    {@render boundRows('end', end)}
  {/if}
  {#if !ordinal && sources.note}
    <p class="note" id="{idPrefix}-events-note">{sources.note}</p>
    <PaneEditRow>
      <PaneEditLink
        onclick={() => void ingest.openAndLoadFiles()}
        describedby="{idPrefix}-events-note"
        title="Add event files to the loaded data (Ctrl+O)"
      >
        Import events…
      </PaneEditLink>
    </PaneEditRow>
  {/if}
</PaneSection>

<style>
  .bound {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .row {
    display: flex;
    gap: 8px;
  }
  .row > :global(*) {
    flex: 1 1 0;
    min-width: 0;
  }
  /* The pane's muted helper text (as ScaleRangePair's legend). */
  .note {
    margin: 0;
    font-size: var(--text-xs);
    font-family: var(--font-small);
    color: var(--c-darkgrey);
    line-height: var(--leading-tight);
    letter-spacing: 0.01em;
    text-wrap: pretty;
  }
</style>
