<script lang="ts">
  /**
   * The rows that edit one `TimeRange`: Start and End, each a source and a
   * number. Source `Time` keeps the classic meaning: ms from time 0 (End 0 =
   * Auto). An event makes the number a shift (ms, may be negative) from an
   * occurrence of it in each recording (`resolveRange`). An AOI hidden for
   * part of some participant's video is a source too ("Menu shown").
   *
   * The Start menu is one list of events (`rangeSources`); a lasting one shows
   * its typical duration, and picking it sets End to "End of" it while End
   * follows (`sourcePatch`), so Down and Up on the closed Start step through
   * them with End following. Under a bound with an event, the follow row picks
   * which occurrence (when it repeats on the stimuli) and which point of it
   * (when it lasts and the range is not during it): `followRow`.
   *
   * Without events on the stimuli, the source menus hide and Start and End
   * are two times. `footer`
   * renders under the rows, told whether the stimuli have events.
   *
   * It edits a set: `ranges` are the distinct ranges of what is edited (one
   * plot, a multi-selection, the export), and each control shows their
   * common value or "Mixed", computed from them. `onchange` gets one patch for
   * all of them. The plot pane and the metric export use it.
   */
  import type { Snippet } from 'svelte'
  import { InputNumber, Select } from '$lib/shared/components'
  import InputScaffold from '$lib/shared/components/InputScaffold.svelte'
  import { inPaneRow } from '$lib/shared/components/paneRow'
  import { getGazePlotterSession } from '$lib/session'
  import { computeCommonValue } from './sections/common'
  import {
    POINT_OPTIONS,
    anchorLasts,
    anchorRepeats,
    boundSourceValue,
    endFollowsStart,
    endSourceOptions,
    followRow,
    occurrenceOptions,
    rangeSources,
    sourceOf,
    sourcePatch,
    sourceValue,
  } from '../timeRange'
  import type { EventPoint, TimeRange } from '$lib/data/engine/timeRange'

  interface Props {
    /** The distinct ranges edited; never empty. */
    ranges: readonly TimeRange[]
    stimulusIds: readonly number[]
    /** Whether a Start may take every occurrence (`offersEvery`). */
    every: boolean
    /** Unique per mount, for label associations. */
    idPrefix: string
    onchange: (patch: Partial<TimeRange>) => void
    footer?: Snippet<[boolean]>
  }

  let { ranges, stimulusIds, every, idPrefix, onchange, footer }: Props = $props()

  const { engine } = getGazePlotterSession()
  // In a pane the follow row sits in the control column; in a dialog the labels stand above, so it does not indent.
  const paneRow = inPaneRow()

  const common = <T,>(read: (r: TimeRange) => T) => computeCommonValue(ranges.map(read))

  type Bound = 'start' | 'end'

  // One bound as shown: the common value of each field, or "Mixed". `kind`
  // says what its number is: a time, a shift from an event, or (Mixed) both.
  const boundState = (b: Bound) => {
    const isStart = b === 'start'
    const event = common(r => (isStart ? r.startEvent : r.endEvent) ?? '')
    const onEvent = common(r => !!(isStart ? r.startEvent : r.endEvent))
    return {
      bound: b,
      label: isStart ? 'Start' : 'End',
      ms: common(r => (isStart ? r.start : r.end) ?? 0),
      event,
      shown: common(r => !!(isStart ? r.startShown : r.endShown)),
      source: common(r => boundSourceValue(r, b)),
      occurrence: common(r => String((isStart ? r.startOccurrence : r.endOccurrence) ?? 1)),
      point: common<EventPoint>(r => (isStart ? r.startPoint : r.endPoint) ?? 'onset'),
      // The follow row reads the range only when no field it reads is Mixed.
      follow: common(r => {
        const name = isStart ? r.startEvent : r.endEvent
        if (!name) return { occurrence: false, point: false }
        const shown = isStart ? r.startShown : r.endShown
        return followRow(r, b, {
          repeats: anchorRepeats(engine, stimulusIds, name, shown),
          lasts: anchorLasts(engine, stimulusIds, name, shown),
        })
      }),
      kind: onEvent.mixed ? ('mixed' as const) : onEvent.value ? ('event' as const) : ('time' as const),
    }
  }
  const start = $derived(boundState('start'))
  const end = $derived(boundState('end'))
  type BoundState = typeof start

  // The menus show while there is a choice, or while a bound names an event (so it can go back to Time).
  const boundSources = $derived(ranges.flatMap(r => [sourceValue(r.startEvent ?? '', r.startShown), sourceValue(r.endEvent ?? '', r.endShown)]))
  const sources = $derived(rangeSources(engine, stimulusIds, boundSources))
  const showSources = $derived(sources.hasAnchors || boundSources.some(Boolean))

  // The End menu leads with "End of <start event>" when that event lasts.
  const endOptions = $derived(
    endSourceOptions(engine, stimulusIds, sources.options, start.event.mixed ? undefined : start.event.value, start.shown.value)
  )

  function setSource(b: Bound, value: string) {
    const { name, shown } = sourceOf(value)
    onchange(
      sourcePatch(b, value, {
        lasts: !!name && anchorLasts(engine, stimulusIds, name, shown),
        every,
        follows: ranges.every(endFollowsStart),
      })
    )
  }

  const setMs = (b: Bound, v: number | undefined) => onchange(b === 'start' ? { start: v } : { end: v })
</script>

<!-- One bound = one labelled row: [source ▾][number + ms], the number alone
     while there is no event to count from. With an event, the follow row under
     it: [occurrence ▾][point ▾]. -->
{#snippet boundRows(s: BoundState)}
  {const id = $derived(`${idPrefix}-${s.bound}`)}
  {const isEnd = $derived(s.bound === 'end')}
  <InputScaffold label={s.label} {id} compact>
    <div class={['pair', !showSources && 'single']}>
      {#if showSources}
        <Select
          compact
          ariaLabel="{s.label} source"
          options={isEnd ? endOptions : sources.options}
          value={s.source.value}
          mixed={s.source.mixed}
          search={sources.search}
          onchange={e => setSource(s.bound, String(e.detail))}
        />
      {/if}
      <InputNumber
        {id}
        label="{s.label} {s.kind === 'time' ? 'time' : 'shift'}"
        showLabel={false}
        value={s.kind === 'time' && isEnd ? s.ms.value || undefined : (s.ms.value ?? 0)}
        placeholder={s.kind === 'time' && isEnd ? 'Auto' : undefined}
        mixed={s.ms.mixed || s.kind === 'mixed'}
        min={s.kind === 'time' ? 0 : -Infinity}
        unit="ms"
        compact
        allowEmpty
        onValueChange={v => setMs(s.bound, v)}
      />
    </div>
  </InputScaffold>
  {#if s.kind === 'event' && !s.event.mixed && !s.follow.mixed && (s.follow.value.occurrence || s.follow.value.point)}
    <div class={['follow', paneRow && 'indent', s.follow.value.occurrence && s.follow.value.point && 'pair']}>
      {#if s.follow.value.occurrence}
        <Select
          compact
          ariaLabel="{s.label} occurrence"
          options={occurrenceOptions(engine, stimulusIds, s.event.value, s.shown.value, s.bound, {
            current: Number(s.occurrence.value),
            every,
          })}
          value={s.occurrence.value}
          mixed={s.occurrence.mixed}
          onchange={e => onchange(isEnd ? { endOccurrence: Number(e.detail) } : { startOccurrence: Number(e.detail) })}
        />
      {/if}
      {#if s.follow.value.point}
        <Select
          compact
          ariaLabel="{s.label} point"
          options={POINT_OPTIONS}
          value={s.point.value}
          mixed={s.point.mixed}
          onchange={e => {
            const point = e.detail === 'end' ? 'end' : 'onset'
            onchange(isEnd ? { endPoint: point } : { startPoint: point })
          }}
        />
      {/if}
    </div>
  {/if}
{/snippet}

{@render boundRows(start)}
{@render boundRows(end)}
{@render footer?.(sources.hasAnchors)}

<style>
  /* Two controls share the control column 3 : 2, so the event name gets the
     larger part and the split scales with the pane. */
  .pair {
    display: grid;
    grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
    gap: 4px;
    min-width: 0;
  }

  .pair.single {
    grid-template-columns: minmax(0, 1fr);
  }

  /* The event's second row, in the control column, on a 32px band like every
     field row. */
  .follow {
    padding-block: 2px;
  }

  .follow.indent {
    margin-left: 128px;
  }
</style>
