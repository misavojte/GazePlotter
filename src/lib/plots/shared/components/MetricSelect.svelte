<script lang="ts">
  import Pencil from 'lucide-svelte/icons/pencil'
  import { getGazePlotterSession } from '$lib/session'
  import { configureMetricModal } from '$lib/modals/modification/metric-library/definition-steps'
  import { Select } from '$lib/shared/components'
  import type { SelectOption } from '$lib/shared/components/select'
  import {
    instanceDetailLine,
    instanceMatchesContract,
    instanceQualifiers,
    joinQualifiers,
    type PlotMetricContract,
  } from '$lib/metrics'
  import { metricHandlers } from '$lib/plots/shared/metricInstanceHandlers'
  import type { DataEngine } from '$lib/data/engine'

  interface Props {
    /** Data engine; provides the metric library and its mutations. */
    engine: DataEngine
    /** Plot contract, normally `definition.consumesMetrics`: filters the
     *  library and decides single- or multi-select. */
    contract: PlotMetricContract
    /** The plot's selection: length 0 or 1 for single-select, N for multi. */
    metricInstanceIds: string[]
    /** Called with the full new selection. */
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
    metricInstanceIds: selectedIds,
    onMetricsChange,
    label = 'Metric',
    mixed = false,
    editAction,
  }: Props = $props()

  const { modalState, workspace } = getGazePlotterSession()

  const handlers = $derived(
    metricHandlers(engine, workspace, !!contract.multiSelect, () => selectedIds, onMetricsChange)
  )

  /** Instances filtered by the contract descriptor and the dataset's capabilities. */
  const visibleInstances = $derived(
    (engine.metadata?.metricInstances ?? []).filter(i => instanceMatchesContract(i, contract, engine.studyBits))
  )

  const options = $derived<SelectOption[]>(
    visibleInstances.map(inst => ({
      label: inst.label,
      value: inst.id,
      detail: instanceDetailLine(inst),
      secondaryAction: {
        icon: Pencil,
        label: `Edit ${inst.label}`,
        onAction: () => openLibraryEditing(inst.id),
      },
    }))
  )

  const isSingleSelect = $derived(!contract.multiSelect)

  const value = $derived<string | string[]>(
    isSingleSelect ? (selectedIds[0] ?? '') : selectedIds
  )

  const subLabel = $derived.by(() => {
    if (!isSingleSelect) return undefined
    const sel = visibleInstances.find(i => selectedIds.includes(i.id))
    if (!sel) return undefined
    const qualifiers = joinQualifiers(instanceQualifiers(sel))
    return qualifiers ? `Parameters: ${qualifiers}` : undefined
  })

  const placeholder = $derived(
    isSingleSelect ? 'Choose metric…' : 'No metrics selected'
  )

  function handleChange(e: CustomEvent<string | string[]>) {
    const detail = e.detail
    handlers.onchange(Array.isArray(detail) ? detail : detail ? [detail] : [])
  }

  function openLibraryEditing(metricId: string) {
    modalState.open(configureMetricModal, {
      contract,
      editMetricId: metricId,
      oncreateInstance: handlers.oncreateInstance,
      onrenameInstance: handlers.onrenameInstance,
    })
  }
</script>

<Select
  {label}
  {options}
  compact
  {value}
  {subLabel}
  {placeholder}
  {mixed}
  {editAction}
  multiple={!isSingleSelect}
  emptyMessage="No metrics fit this plot"
  onchange={handleChange}
/>
