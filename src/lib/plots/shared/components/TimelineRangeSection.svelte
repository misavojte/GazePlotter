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
  import InputScaffold from '$lib/shared/components/InputScaffold.svelte'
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

  // A Methods-sentence fragment with units: "Whole trial", "500–2000 ms",
  // "From 500 ms", "2nd Task start +200 ms → Response", "During GIS visible".
  // An offset is never called "Offset": that word names an event's end point.
  const unit = $derived(ordinal ? '' : ' ms')
  const signed = (v: number) => `${v > 0 ? '+' : '−'}${Math.abs(v)}${unit}`
  const boundText = (s: typeof start, open: string) => {
    const v = s.ms.value ?? 0
    if (!s.event.value) return v ? `${v}${unit}` : open
    const name = anchorTerm(s.event.value, Number(s.occurrence.value), s.point.value)
    return v ? `${name} ${signed(v)}` : name
  }
  const rangeSummary = $derived.by(() => {
    const parts = [start, end].flatMap(s => [s.ms, s.event, s.occurrence, s.point])
    if (parts.some(c => c.mixed)) return 'Mixed'
    if (end.during.value) {
      const r = timeRangeOf(settings)
      return `During ${anchorTerm(r.startEvent ?? '', r.startOccurrence)}`
    }
    if (!start.event.value && !end.event.value) {
      const a = start.ms.value ?? 0
      const b = end.ms.value ?? 0
      if (!a && !b) return ordinal ? 'All segments' : 'Whole trial'
      if (!b) return `From ${a}${unit}`
      return `${a}–${b}${unit}`
    }
    return `${boundText(start, 'Start')} → ${boundText(end, 'End')}`
  })

  /** Every occurrence × point of a bound's event: "1st onset", "1st offset",
   *  …, "Last offset" (value "<occurrence>:<point>"), each keeping its
   *  occurrence's warning, if any ("Missing in 2 of 13 trials"). */
  const anchorOptions = (b: Bound, s: typeof start) =>
    occurrenceOptions(engine, stimulusIds, s.event.value, b, Number(s.occurrence.value)).flatMap(o =>
      POINT_OPTIONS.map(p => ({
        ...o,
        value: `${o.value}:${p.value}`,
        label: `${o.label} ${p.label.toLowerCase()}`,
      }))
    )

  const changedBound = (s: typeof start) => !!s.event.value || !!s.ms.value

  /** Back to the whole trial (or every segment): both bounds at time 0 / Auto. */
  function resetRange() {
    if (ordinal && ordinalMode) {
      bulk.update({ [ordinalMode.startKey]: 0, [ordinalMode.endKey]: 0 } as Partial<TSettings>)
      return
    }
    const patch: Record<string, unknown> = {}
    for (const b of ['start', 'end'] as const) {
      const k = KEYS[b]
      Object.assign(patch, { [k.event]: '', [k.ms]: 0, [k.occurrence]: undefined, [k.point]: undefined })
    }
    bulk.update(patch as Partial<TSettings>)
  }
</script>

<!-- One bound = one labelled row: [source ▾][number + ms]. With an event a
     second row under it: [1st onset ▾]. -->
{#snippet boundRows(b: Bound, s: typeof start)}
  {@const k = KEYS[b]}
  {@const name = b === 'start' ? 'Start' : 'End'}
  {@const id = `${idPrefix}-${b}`}
  <InputScaffold label={name} {id} compact>
    <div class="pair">
      <Select
        compact
        ariaLabel="{name} source"
        options={b === 'end' ? endOptions : sources.options}
        value={s.source.value}
        mixed={s.source.mixed}
        onchange={e => setSource(b, e.detail as string)}
      />
      <InputNumber
        {id}
        label="{name} {s.kind === 'time' ? 'time' : 'shift'}"
        showLabel={false}
        value={s.kind === 'time' && b === 'end' ? s.ms.value || undefined : (s.ms.value ?? 0)}
        placeholder={s.kind === 'time' && b === 'end' ? 'Auto' : undefined}
        mixed={s.ms.mixed}
        min={s.kind === 'time' ? 0 : -Infinity}
        unit="ms"
        compact
        allowEmpty
        onValueChange={v => setMs(b, v)}
      />
    </div>
  </InputScaffold>
  <!-- Which occurrence, and which end of it, as one phrase ("1st onset",
       "Last offset"), the way the summary writes it. "End of <event>"
       already says both. -->
  {#if s.kind === 'event' && !(b === 'end' && s.during.value && !s.during.mixed)}
    <div class="follow">
      <Select
        compact
        ariaLabel="{name} occurrence"
        options={anchorOptions(b, s)}
        value="{s.occurrence.value}:{s.point.value}"
        mixed={s.occurrence.mixed || s.point.mixed}
        onchange={e => {
          const [occurrence, point] = String(e.detail).split(':')
          bulk.update({ [k.occurrence]: Number(occurrence), [k.point]: point } as Partial<TSettings>)
        }}
      />
    </div>
  {/if}
{/snippet}

<PaneSection
  title={ordinal ? 'Ordinal range' : 'Time range'}
  definition={ordinal
    ? 'Which segments of each recording, by their order, this plot uses.'
    : 'The part of each recording this plot uses, from Start to End.'}
  summary={rangeSummary}
  onReset={changedBound(start) || changedBound(end) ? resetRange : undefined}
>
  {#if ordinal || !showSources}
    <!-- Numbers only: ordinal indices, or times while there is no event to count from. -->
    <InputNumber
      id="{idPrefix}-start"
      label="Start"
      value={start.ms.value ?? 0}
      mixed={start.ms.mixed}
      min={0}
      unit={ordinal ? undefined : 'ms'}
      compact
      allowEmpty
      onValueChange={v => setMs('start', v)}
    />
    <InputNumber
      id="{idPrefix}-end"
      label="End"
      value={end.ms.value || undefined}
      placeholder="Auto"
      mixed={end.ms.mixed}
      min={0}
      unit={ordinal ? undefined : 'ms'}
      compact
      allowEmpty
      onValueChange={v => setMs('end', v ?? 0)}
    />
  {:else}
    {@render boundRows('start', start)}
    {@render boundRows('end', end)}
  {/if}
  {#if !ordinal && !sources.hasEvents}
    <!-- A labelled row like every field: the state as the label, one short
         static line on what events would add. -->
    <div class="no-events">
      <span class="no-events-label">No events</span>
      <p class="note" id="{idPrefix}-events-note">
        This stimulus has none. An event, such as a response or a GSR or HRV threshold, can start or end the range.
      </p>
    </div>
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
  /* Source and number share the control column 3 : 2, so the event name gets
     the larger part and the split scales with the pane. */
  .pair {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    gap: 4px;
    min-width: 0;
  }

  /* The event's second row: one select across the control column, on a 32px
     band like every field row. */
  .follow {
    margin-left: 128px;
    padding-block: 2px;
  }

  /* "No events": the pane row grid (120px label, 8px gap), the label in the
     field-label type, the explanation in the control column. */
  .no-events {
    display: grid;
    grid-template-columns: 120px minmax(0, 1fr);
    column-gap: 8px;
    align-items: start;
    padding-block: 2px;
  }

  .no-events-label {
    padding-block: 6px;
    font-size: var(--text-sm);
    font-family: var(--font-small);
    line-height: 16px;
    color: var(--c-darkgrey);
    white-space: nowrap;
  }

  .note {
    margin: 0;
    padding-top: 6px;
    font-size: var(--text-xs);
    font-family: var(--font-small);
    color: var(--c-darkgrey);
    line-height: 16px;
    text-wrap: pretty;
  }
</style>
