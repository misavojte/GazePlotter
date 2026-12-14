<script lang="ts" generics="TType extends string, TSettings extends TimelineRangeSettings">
  /**
   * The Time range section of every plot pane that has one: the part of each
   * recording the plot uses, from Start to End (`TimeRangeRows`). Time axes
   * count from Start. Under the rows, one Events row: "Edit…" opens the
   * event library on the plot's stimulus, or, without events there, "None"
   * and "Import…" loads them. A range other than the whole recording offers
   * the stage's reset.
   *
   * A plot with an index-based mode passes `ordinalMode` (data from its pane
   * entry's `props`, Scarf): while the predicate holds on the representative
   * settings, the section edits the given ordinal keys and renders "Ordinal
   * range" with numbers only (indices have no events).
   *
   * `shownWhen` (pane entry `props`) hides the section while no edited plot
   * has a range of its own to set: the comparison plots whose columns are
   * events, each column during its event.
   *
   * The plot's stimuli are its `stimulusId`, or, on a plot that compares
   * stimuli, the members of its stimulus selection: the Start menu lists
   * their events.
   */
  import { InputNumber } from '$lib/shared/components'
  import { PaneSection, PaneEditLink } from '$lib/workspace/pane'
  import { getGazePlotterSession } from '$lib/session'
  import { getStimuliInSelection } from '$lib/data/engine'
  import { createBulkContext } from './sections/common'
  import TimeRangeRows from './TimeRangeRows.svelte'
  import type { PlotItemContract } from '../../definePlot'
  import {
    WHOLE_RECORDING,
    offersEvery,
    rangeRepeats,
    rangeSettingsOf,
    rangeSummary,
    timeRangeOf,
    type TimelineRangeSettings,
  } from '../timeRange'
  import type { TimeRange } from '$lib/data/engine/timeRange'

  interface Props {
    item: PlotItemContract<TType, TSettings>
    /** Ordinal-index editing mode (dual-mode plots; scarf). */
    ordinalMode?: {
      when: (settings: TSettings) => boolean
      startKey: keyof TSettings & string
      endKey: keyof TSettings & string
    }
    /** Shown while this holds for some edited plot; always when absent. */
    shownWhen?: (settings: TSettings) => boolean
  }

  let { item, ordinalMode, shownWhen }: Props = $props()

  const { engine, ingest } = getGazePlotterSession()
  const settings = $derived(item.settings)
  // Edits target this item, or every selected item in a bulk (multi-select)
  // pane. Same command either way (single = set of one).
  const bulk = createBulkContext<TSettings>(() => item)

  // Stable per-plot ids to keep label associations correct when multiple
  // panes mount simultaneously (e.g. side-by-side tab views).
  const idPrefix = $derived(`timeline-${item.type}-${item.id}`)

  const ordinal = $derived(ordinalMode ? ordinalMode.when(settings) : false)

  const ranges = $derived(bulk.distinct(s => timeRangeOf(s)))
  const shown = $derived(!shownWhen || bulk.distinct(s => shownWhen(s)).includes(true))
  const stimulusIds = $derived([
    ...new Set(
      bulk
        .distinct(s => s as { stimulusId?: number; stimulusSelectionId?: number })
        .flatMap(s =>
          typeof s.stimulusId === 'number' ? [s.stimulusId] : getStimuliInSelection(engine, s.stimulusSelectionId).map(st => st.id)
        )
    ),
  ])
  // Every occurrence, unless some edited plot reads a metric that compares one stretch of gaze.
  const every = $derived(
    bulk.distinct(s => (s as { metricInstanceIds?: string[] }).metricInstanceIds ?? []).every(ids => offersEvery(engine, ids))
  )

  const update = (patch: Partial<TimeRange>) => bulk.update(rangeSettingsOf(patch) as Partial<TSettings>)

  const ordinalStart = $derived(ordinalMode ? bulk.common(s => s[ordinalMode.startKey] as number | undefined) : null)
  const ordinalEnd = $derived(ordinalMode ? bulk.common(s => s[ordinalMode.endKey] as number | undefined) : null)
  const setOrdinal = (key: string, v: number | undefined) => bulk.update({ [key]: v } as Partial<TSettings>)

  const summary = $derived.by(() => {
    if (ordinal) {
      if (ordinalStart?.mixed || ordinalEnd?.mixed) return 'Mixed'
      const a = ordinalStart?.value ?? 0
      const b = ordinalEnd?.value ?? 0
      return !a && !b ? 'All segments' : !b ? `From ${a}` : `${a}–${b}`
    }
    if (ranges.length !== 1) return 'Mixed'
    return rangeSummary(ranges[0], rangeRepeats(engine, stimulusIds, ranges[0]))
  })

  const changed = $derived(
    ordinal ? !!(ordinalStart?.value || ordinalEnd?.value) : summary !== 'Whole recording'
  )

  /** Back to the whole recording (or every segment). */
  function resetRange() {
    if (ordinal && ordinalMode) {
      bulk.update({ [ordinalMode.startKey]: 0, [ordinalMode.endKey]: 0 } as Partial<TSettings>)
      return
    }
    update(WHOLE_RECORDING)
  }
</script>

{#if shown}
<PaneSection
  onReset={changed ? resetRange : undefined}
>
  {#if ordinal && ordinalMode}
    <!-- Ordinal indices have no events: numbers only. -->
    <InputNumber
      id="{idPrefix}-start"
      label="Start"
      value={ordinalStart?.value ?? 0}
      mixed={ordinalStart?.mixed}
      min={0}
      compact
      allowEmpty
      onValueChange={v => setOrdinal(ordinalMode.startKey, v)}
    />
    <InputNumber
      id="{idPrefix}-end"
      label="End"
      value={ordinalEnd?.value || undefined}
      placeholder="Auto"
      mixed={ordinalEnd?.mixed}
      min={0}
      compact
      allowEmpty
      onValueChange={v => setOrdinal(ordinalMode.endKey, v ?? 0)}
    />
  {:else}
    <TimeRangeRows {ranges} {stimulusIds} {every} {idPrefix} onchange={update}>
      {#snippet footer(hasEvents)}
        <!-- Without events, the one row that says a range can start or end
             at one, and how to bring them. With events, Start and End list
             them, and their library is a pencil away. -->
        {#if !hasEvents}
          <div class="events">
            <span class="events-label">Events</span>
            <span class="events-value">
              <span class="none">None</span>
              <PaneEditLink
                onclick={() => void ingest.openAndLoadFiles()}
                title="Add event files, such as responses or GSR thresholds, to start or end the range (Ctrl+O)"
              >
                Import…
              </PaneEditLink>
            </span>
          </div>
        {/if}
      {/snippet}
    </TimeRangeRows>
  {/if}
</PaneSection>
{/if}

<style>
  /* The pane row grid (120px label, 8px gap): label in the field-label type,
     the state and its action on one line in the control column. */
  .events {
    display: grid;
    grid-template-columns: 120px minmax(0, 1fr);
    column-gap: 8px;
    align-items: center;
    min-height: var(--row-height);
  }

  .events-label {
    font-size: var(--text-md);
    line-height: 16px;
    color: var(--c-darkgrey);
    white-space: nowrap;
  }

  .events-value {
    display: flex;
    /* The value and the link beside it stand on one baseline. */
    align-items: baseline;
    gap: 8px;
    min-width: 0;
    padding-left: 10px;
  }

  .none {
    font-size: var(--text-md);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
</style>
