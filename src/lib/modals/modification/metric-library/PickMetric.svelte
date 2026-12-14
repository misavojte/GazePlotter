<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import { listMetrics } from '$lib/metrics/core/defineMetric'
  import { listCategories } from '$lib/metrics/categories'
  import {
    metricIsCreatableInContract,
    metricRequires,
    type PlotMetricContract,
  } from '$lib/metrics/filters'
  import { lacking, maskOf, type CapabilityKey } from '$lib/data/capabilities'
  import { remedyOf } from '$lib/data/ingest/formats/registry'
  import { plural } from '$lib/data/library/format'
  import type { Metric } from '$lib/metrics/core/dsl'
  import type { CreateInstanceHandler } from '$lib/plots/shared/metricInstanceHandlers'
  import { InputText } from '$lib/shared/components'
  import MetricPickCard from './MetricPickCard.svelte'
  import { configureMetricModal } from './definition-steps'

  export interface Props {
    contract: PlotMetricContract
    oncreateInstance?: CreateInstanceHandler
  }

  let { contract, oncreateInstance }: Props = $props()

  const { engine, modalState } = getGazePlotterSession()

  const METRICS = listMetrics()
  // Category registry (ordered) is the single source for section order + labels.
  const CATEGORIES = listCategories()

  const addable = $derived(
    METRICS.filter(m => metricIsCreatableInContract(m, contract, engine.studyBits))
  )

  // The metrics this plot could take that the data cannot feed, one group per
  // capability they first lack: collapsed to one row that says how many and
  // how to get it, opened to the metrics themselves, not pickable.
  const unfed = $derived.by(() => {
    const bits = engine.studyBits
    const byKey = new Map<CapabilityKey, Metric[]>()
    for (const m of METRICS) {
      if (!metricIsCreatableInContract(m, contract, -1)) continue
      const missing = lacking(bits, metricRequires(m.meta).mask)
      if (missing) byKey.set(missing.key, [...(byKey.get(missing.key) ?? []), m])
    }
    return [...byKey].map(([key, metrics]) => {
      const missing = lacking(0, maskOf([key]))
      const remedy = missing && remedyOf(missing)
      const way = remedy && (remedy.needs === undefined || engine.capable(maskOf([remedy.needs]))) ? remedy.text : undefined
      return { key, what: missing?.what ?? key, way, metrics }
    })
  })
  let opened = $state<CapabilityKey | null>(null)

  // Search appears once the list is long enough to warrant it.
  const SEARCHABLE_FROM = 8
  let query = $state('')
  const searchable = $derived(addable.length >= SEARCHABLE_FROM)
  const normalizedQuery = $derived(query.trim().toLowerCase())
  const isFiltering = $derived(searchable && normalizedQuery.length > 0)

  function matches(m: Metric): boolean {
    if (!isFiltering) return true
    return (
      m.meta.label.toLowerCase().includes(normalizedQuery) ||
      m.meta.description.toLowerCase().includes(normalizedQuery) ||
      m.meta.searchTags.some(t => t.toLowerCase().includes(normalizedQuery))
    )
  }

  // Metrics grouped by category, in registry order; empty categories drop out.
  const groups = $derived.by(() => {
    const shown = addable.filter(matches)
    return CATEGORIES.map(c => ({
      id: c.id,
      label: c.label,
      metrics: shown.filter(m => m.meta.category === c.id),
    })).filter(g => g.metrics.length > 0)
  })

  // Category headers only earn their keep when there's more than one section.
  const showCategoryHeaders = $derived(groups.length > 1)

  function selectMetric(metricId: string) {
    modalState.push(configureMetricModal, {
      contract,
      selectedMetricId: metricId,
      oncreateInstance,
    })
  }
</script>

<div class="pick-metric-container">
  {#if searchable}
    <!-- A form so Enter opens the one metric the search leaves. -->
    <form
      onsubmit={e => {
        e.preventDefault()
        const only = groups.flatMap(g => g.metrics)
        if (only.length === 1) selectMetric(only[0].meta.id)
      }}
    >
      <InputText
        label="Search metrics"
        showLabel={false}
        ariaLabel="Search metrics"
        placeholder="Search metrics"
        bind:value={query}
        fill
      />
    </form>
  {/if}

  {#if groups.length === 0}
    <p class="empty">No metrics match “{query}”.</p>
  {:else}
    {#each groups as group (group.id)}
      <div class="cat-group">
        {#if showCategoryHeaders}
          <div class="cat-title">{group.label}</div>
        {/if}
        <div class="cat-metrics">
          {#each group.metrics as m (m.meta.id)}
            <MetricPickCard
              title={m.meta.label}
              description={m.meta.description}
              onclick={() => selectMetric(m.meta.id)}
            />
          {/each}
        </div>
      </div>
    {/each}
  {/if}

  {#if !isFiltering}
    {#each unfed as group (group.key)}
      <div class="cat-metrics">
        <MetricPickCard
          title="{plural(group.metrics.length, 'metric needs', 'metrics need')} {group.what}"
          description={group.way}
          expanded={opened === group.key}
          onclick={() => (opened = opened === group.key ? null : group.key)}
        />
        {#if opened === group.key}
          {#each group.metrics as m (m.meta.id)}
            <MetricPickCard title={m.meta.label} description={m.meta.description} disabled />
          {/each}
        {/if}
      </div>
    {/each}
  {/if}
</div>

<style>
  .pick-metric-container {
    display: flex;
    flex-direction: column;
    width: min(560px, calc(100vw - 64px));
    gap: 16px;
  }

  .cat-group {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .cat-title {
    font-size: var(--text-xs);
    font-family: var(--font-small);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--c-darkgrey);
  }

  .cat-metrics {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .empty {
    font-size: var(--text-sm);
    font-family: var(--font-small);
    color: var(--c-darkgrey);
    text-align: center;
    padding: 12px 0;
    margin: 0;
  }
</style>
