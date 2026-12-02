<script lang="ts">
  import MetricSelect from './MetricSelect.svelte'
  import type { PlotMetricContract } from '$lib/metrics'
  import {
    multiSelectMetricHandlers,
    singleSelectMetricHandlers,
  } from '../metricInstanceHandlers'
  import { getGazePlotterSession } from '$lib/session'
  import type { DataEngine } from '$lib/data/engine'

  interface Props {
    /** Data engine; provides the metric library + mutation entry points. */
    engine: DataEngine
    /**
     * Plot contract, normally read from `definition.consumesMetrics`. Drives
     * library filtering AND single- vs multi-select routing via
     * `contract.multiSelect`.
     */
    contract: PlotMetricContract
    /**
     * Current selection from the plot's settings. Singleton plots store
     * length-0 (none) or length-1 (selected) arrays; multi-select plots
     * store N. The shape is uniform on disk regardless of `multiSelect`.
     */
    metricInstanceIds: string[]
    /**
     * Patch the plot's settings with the new selection. Called with the full
     * array (length 0/1 for single-select, length N for multi).
     */
    onMetricsChange: (ids: string[]) => void
    label?: string
    /** Multi-selection "Mixed": the bound plots disagree on the metric. */
    mixed?: boolean
    /** "Edit…" beside the select (the metric library). */
    editAction?: { label: string; onclick: () => void }
  }

  let {
    engine,
    contract,
    metricInstanceIds,
    onMetricsChange,
    label = 'Metric',
    mixed = false,
    editAction,
  }: Props = $props()

  // Routing single- vs multi-select handlers from `contract.multiSelect` —
  // not from per-plot wiring. The shared `metricInstanceHandlers` factories
  // already encapsulate the engine-mutation patterns (rename / create /
  // delete) so each plot's pane settings drops the metric-select plumbing.
  const { workspace } = getGazePlotterSession()

  const handlers = $derived(
    contract.multiSelect
      ? multiSelectMetricHandlers(
          engine,
          workspace,
          () => metricInstanceIds,
          ids => onMetricsChange(ids),
        )
      : singleSelectMetricHandlers(
          engine,
          workspace,
          () => metricInstanceIds[0] ?? null,
          id => onMetricsChange(id == null ? [] : [id]),
        )
  )
</script>

<MetricSelect
  {label}
  {contract}
  {mixed}
  {editAction}
  instances={engine.metadata?.metricInstances ?? []}
  selectedIds={metricInstanceIds}
  {...handlers}
/>
