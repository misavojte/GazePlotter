<script lang="ts">
  import { onMount } from 'svelte'
  import { naturalCompare } from '$lib/shared/naturalCompare'
  import { InputCheck, InputNumber, InputText, Select } from '$lib/shared/components'
  import type { SelectOption } from '$lib/shared/components'
  import { HelpText, ModalButtons } from '$lib/modals'
  import { getGazePlotterSession } from '$lib/session'
  import { getMetric, getRecipe } from '$lib/metrics/core/defineMetric'
  import {
    defaultInstanceLabel,
    resolveInstance,
    type MetricInstance,
  } from '$lib/metrics/instances'
  import Check from 'lucide-svelte/icons/check'
  import {
    PROJECTION_LEAVES,
    MATRIX_REDUCERS,
    identityFor,
    inWindow,
    isSummaryLeaf,
    isSummaryLeafKind,
    type Projection,
    type LeafProjection,
    type LeafKind,
    type MatrixReducer,
    type WindowSpec,
  } from '$lib/metrics/core/projection'
  import type { AoiReducer } from '$lib/metrics/core/numeric'
  import { recipeSupports } from '$lib/metrics/core/validation'
  import { categoryGroupNames } from '$lib/metrics/core/categoryScan'
  import { eventGroupNamesUnion } from '$lib/metrics/core/eventScan'
  import { metricLeafKindsInContract, contractReductions, type PlotMetricContract } from '$lib/metrics/filters'
  import type { Metric, OutputShape } from '$lib/metrics/core/dsl'
  import type { GroupReduction } from '$lib/metrics/core/measurement'
  import type { ParamDef, ParamOption, SummaryStatistic } from '$lib/metrics/core/params'
  import { offeredOptions, paramHelp, resolveParams, shownValue, storedParams, SUMMARY_STATISTIC_OPTIONS } from '$lib/metrics/core/params'
  import { getAois } from '$lib/data/engine'
  import type { CreateInstanceHandler } from '$lib/plots/shared/metricInstanceHandlers'

  export interface Props {
    contract: PlotMetricContract
    selectedMetricId?: string // Present in Create Mode
    editMetricId?: string // Present in Edit Mode
    initialParams?: Record<string, unknown> // Used for duplication
    initialProjection?: Projection // Used for duplication
    initialLabel?: string // Used for duplication
    initialReduction?: GroupReduction // Used for duplication
    oncreateInstance?: CreateInstanceHandler
    onrenameInstance?: (id: string, label: string) => void
  }

  let {
    contract,
    selectedMetricId,
    editMetricId,
    initialParams,
    initialProjection,
    initialLabel,
    initialReduction,
    oncreateInstance,
    onrenameInstance,
  }: Props = $props()

  const { engine, modalState } = getGazePlotterSession()

  // Mode identification
  const mode = $derived(editMetricId ? 'edit' : 'create')

  // State
  let paramDraft = $state<Record<string, unknown>>({})
  // The draft as the dialog opened, and the values the instance saved (a
  // fresh metric saved none): a saved value stays offered (see shownValue).
  let openedDraft = $state.raw<Record<string, unknown>>({})
  let savedParams = $state.raw<Record<string, unknown>>({})
  let labelDraft = $state('')
  let leafDraft = $state<LeafProjection>({ kind: 'identity-scalar' })
  let windowDraft = $state<WindowSpec | null>(null)
  let currentBaseId = $state<string>('')
  let metric = $state<Metric | undefined>(undefined)
  // Edit keeps the instance's output shape and windowing: plots accept metrics
  // by shape, so reshaping in place would strand them. Reshaping is "Save as new".
  let editShape = $state<OutputShape | null>(null)
  // The cross-participant reduction for this instance. Initialised from the
  // instance override (edit) / duplication seed (create), else the metric's
  // default. Only persisted when it differs from the default. The OPTIONS are a
  // pure intersection of the plot contract and the metric class
  // (`contractReductions`) — a reduce-mode plot over an extensive metric shows
  // [mean, sum]; every other case shows ≤1 option and the control is hidden.
  let reductionDraft = $state<GroupReduction>('mean')
  const reductionOptions = $derived(
    metric ? contractReductions(contract, metric.meta) : []
  )

  const aoiNameUnion = $derived.by(() => {
    const set = new Set<string>()
    for (const sid of engine.metadata?.stimuli.order ?? []) {
      for (const a of getAois(engine, sid)) set.add(a.name)
    }
    return Array.from(set).sort(naturalCompare)
  })

  // Unpack a stored/seeded projection into the two drafts the form edits.
  function seedProjection(p: Projection) {
    if (p.kind === 'windowed') {
      leafDraft = { ...p.inner }
      windowDraft = { ...p.window }
    } else {
      leafDraft = { ...p }
      windowDraft = null
    }
    // A sample-summarizing metric's pick always STATES its summary (mean
    // included — the collapse must be visible); normalize instances stored
    // before the choice existed to the explicit default.
    if (isSummaryLeaf(leafDraft) && metric?.meta.sampleSummary && !leafDraft.statistic) {
      leafDraft = { ...leafDraft, statistic: 'mean' }
    }
  }

  onMount(() => {
    if (mode === 'edit' && editMetricId) {
      const inst = resolveInstance(engine.metadata?.metricInstances ?? [], editMetricId)
      if (inst) {
        currentBaseId = inst.baseId
        metric = getMetric(inst.baseId)
        paramDraft = { ...inst.params }
        openedDraft = { ...inst.params }
        savedParams = inst.params
        seedProjection(inst.projection)
        editShape = PROJECTION_LEAVES[leafDraft.kind].outputShape
        reductionDraft = inst.reduction ?? metric?.meta.defaultReduction ?? 'mean'
        labelDraft = inst.label
      }
    } else if (mode === 'create' && selectedMetricId) {
      currentBaseId = selectedMetricId
      metric = getMetric(selectedMetricId)
      if (metric) {
        reductionDraft = initialReduction ?? metric.meta.defaultReduction
        paramDraft =
          initialParams ??
          (resolveParams(metric.meta.params, undefined) as Record<string, unknown>)
        openedDraft = { ...paramDraft }
        savedParams = initialParams ?? {}
        labelDraft = initialLabel ?? defaultInstanceLabel(selectedMetricId)

        if (initialProjection) {
          seedProjection(initialProjection)
        } else {
          const firstLeaf = availableLeavesFor(metric)[0] ?? identityFor(metric.meta.rawShape).kind
          leafDraft = buildLeaf(firstLeaf)
          windowDraft = contract.windowing === 'required' && canBeWindowed(metric, leafDraft)
            ? defaultWindow(metric, leafDraft)
            : null
        }
      }
    }
  })

  // Sample-summarizing metrics: the summary choice rides the SUMMARY leaf (see
  // LeafProjection); always explicit, so the figure discloses it even at the
  // default. Empty for every other metric/leaf, whose collapse is not a choice.
  function summaryFieldFor(kind: LeafKind): { statistic?: SummaryStatistic } {
    return metric?.meta.sampleSummary && isSummaryLeafKind(kind) ? { statistic: 'mean' } : {}
  }

  function buildLeaf(kind: LeafKind, currentAoi: string | undefined = undefined): LeafProjection {
    const defaultAoi = currentAoi ?? aoiNameUnion[0] ?? ''
    switch (kind) {
      case 'identity-scalar':                    return { kind }
      case 'identity-aoi-vector':                return { kind }
      case 'identity-category-vector':           return { kind }
      case 'identity-event-vector':              return { kind }
      case 'identity-aoi-pair-matrix':           return { kind }
      case 'identity-participant-pair-matrix':   return { kind }
      case 'pick-aoi':         return {
        kind,
        aoiRef: { by: 'name', name: defaultAoi },
        ...summaryFieldFor(kind),
      }
      case 'pick-category':    return {
        kind,
        categoryName: categoryNameOptions()[0]?.value ?? '',
        ...summaryFieldFor(kind),
      }
      case 'pick-event':       return {
        kind,
        eventName: eventNameOptions()[0]?.value ?? '',
        ...summaryFieldFor(kind),
      }
      case 'pick-any-fixation': return { kind, ...summaryFieldFor(kind) }
      case 'aggregate-aoi':    return { kind, reducer: aoiExtremeOptions()[0]?.value ?? 'max' }
      case 'matrix-diagonal':  return { kind }
      case 'matrix-row':       return { kind, aoiRef: { by: 'name', name: defaultAoi } }
      case 'matrix-col':       return { kind, aoiRef: { by: 'name', name: defaultAoi } }
      case 'matrix-cell':      return {
        kind,
        fromAoi: { by: 'name', name: defaultAoi },
        toAoi:   { by: 'name', name: aoiNameUnion[1] ?? defaultAoi },
      }
      case 'matrix-aggregate': return {
        kind,
        reducer: availableMatrixReducers()[0] ?? 'mean',
      }
    }
  }

  // The reachable projection leaves for this metric under the plot contract —
  // the single shared predicate (metrics layer), so the tabs here, the pickers,
  // and the library banner can never disagree on what a metric can become.
  function availableLeavesFor(m: Metric): LeafKind[] {
    return metricLeafKindsInContract(m, contract, paramDraft).filter(
      kind => !editShape || PROJECTION_LEAVES[kind].outputShape === editShape,
    )
  }

  function canBeWindowed(m: Metric, leaf: LeafProjection): boolean {
    if (contract.windowing === 'forbidden') return false
    if (m.meta.supportsWindowing === false) return false
    const inner = PROJECTION_LEAVES[leaf.kind].outputShape
    return inner === 'scalar' || inner === 'aoi-vector'
  }

  function defaultWindow(m: Metric, leaf: LeafProjection): WindowSpec {
    if (m.meta.windowUnit === 'fixations') {
      return { windowSize: 20, stepSize: 20 }
    }
    const inner = PROJECTION_LEAVES[leaf.kind].outputShape
    if (inner === 'aoi-vector') return { windowSize: 500, stepSize: 500 }
    return { windowSize: 2000, stepSize: 2000 }
  }

  function handleCancel() {
    modalState.close()
  }

  // The instance fields the form currently describes. The reduction override is
  // persisted only when it diverges from the metric default and is offered for
  // this plot+metric; otherwise the instance rides the default (no redundant key).
  function draftValues() {
    const metricDefault = metric!.meta.defaultReduction
    const chosenRed = reductionOptions.includes(reductionDraft) ? reductionDraft : metricDefault
    return {
      projection: inWindow(leafDraft, windowDraft),
      params: { ...paramDraft },
      label: labelDraft.trim() || defaultInstanceLabel(currentBaseId),
      reduction: chosenRed !== metricDefault ? chosenRed : undefined,
      chosenRed,
      metricDefault,
    }
  }

  // Edit mode: apply the form to the existing instance in place (a pure rename
  // when nothing but the label changed, else replace).
  function changeMetric() {
    if (!metric || !editMetricId) return
    const { projection, params, label, reduction, chosenRed, metricDefault } = draftValues()
    const orig = resolveInstance(engine.metadata?.metricInstances ?? [], editMetricId)
    const recipeParams = getRecipe(currentBaseId)?.params
    const unchanged =
      JSON.stringify(storedParams(recipeParams, params)) === JSON.stringify(storedParams(recipeParams, orig?.params)) &&
      JSON.stringify(projection) === JSON.stringify(orig?.projection) &&
      (orig?.reduction ?? metricDefault) === chosenRed
    modalState.close()
    if (unchanged) {
      onrenameInstance?.(editMetricId, label)
    } else {
      oncreateInstance?.(currentBaseId, params, label, projection, editMetricId, reduction)
    }
  }

  // Create a brand-new instance from the form — used by create mode and by
  // "Create new" while editing (the original instance is left untouched).
  function createNew() {
    if (!metric) return
    const { projection, params, label, reduction } = draftValues()
    modalState.closeAbove(1)
    oncreateInstance?.(currentBaseId, params, label, projection, undefined, reduction, editMetricId)
  }

  // The Enter-key / primary action for the current mode.
  function submitForm() {
    if (mode === 'edit') changeMetric()
    else createNew()
  }

  const buttons = $derived(
    mode === 'edit'
      ? [
          { label: 'Save changes', onclick: changeMetric, variant: 'primary' as const },
          { label: 'Save as new', onclick: createNew, variant: 'secondary' as const },
          { label: 'Cancel', onclick: handleCancel, variant: 'secondary' as const },
        ]
      : [
          { label: 'Add metric', onclick: createNew, variant: 'primary' as const },
          { label: 'Cancel', onclick: handleCancel, variant: 'secondary' as const },
        ],
  )

  // What the study's data can feed (`$lib/data/capabilities`): it decides which options a control offers.
  const facts = $derived(engine.studyBits)

  /** The options an enum param's control offers: those whose fact holds, and the value the instance saved. */
  function offeredFor(p: ParamDef<unknown>): ParamOption<unknown>[] {
    const saved = savedParams[p.id]
    return offeredOptions(p, facts, saved === undefined ? [] : [saved])
  }

  /** What a param's control shows: the draft's value, or the option it works as where it is not offered. */
  function shownFor(p: ParamDef<unknown>, offered: readonly ParamOption<unknown>[]): unknown {
    const value = paramDraft[p.id] ?? p.default
    return p.type === 'enum' ? shownValue(p, value, offered) : value
  }

  /** An enum choice: back to the value the dialog opened with when it picks what the control showed then. */
  function chooseOption(p: ParamDef<unknown>, offered: readonly ParamOption<unknown>[], value: string) {
    const opened = openedDraft[p.id]
    const back = value === shownValue(p, opened ?? p.default, offered)
    const next = { ...paramDraft, [p.id]: back ? opened : value }
    if (next[p.id] === undefined) delete next[p.id]
    paramDraft = next
  }

  /**
   * The extremes this metric NAMES (its `aoiAggregate` declaration), as select
   * options wearing the metric's own phrase — "Most-dwelled AOI (max)" — so
   * the chooser teaches exactly what the figure will later disclose. Iterated
   * in DECLARATION order: the recipe names its canonical extreme first (TTFF
   * names min, 'first-reached AOI'), and that one becomes the default. Still
   * routed through `recipeSupports` so an author-level `rejects` hook holds.
   */
  function aoiExtremeOptions(): { value: 'max' | 'min'; label: string }[] {
    const recipe = getRecipe(currentBaseId); if (!recipe) return []
    const named = getMetric(currentBaseId)?.meta.aoiAggregate ?? {}
    return (Object.keys(named) as ('max' | 'min')[])
      .filter(r => (r === 'max' || r === 'min') && named[r] &&
        recipeSupports(recipe, { kind: 'aggregate-aoi', reducer: r }, paramDraft) === true)
      .map(r => {
        const phrase = named[r]!
        return { value: r, label: `${phrase.charAt(0).toUpperCase()}${phrase.slice(1)} (${r})` }
      })
  }

  function availableMatrixReducers(exclude?: 'diagonal'): MatrixReducer[] {
    const recipe = getRecipe(currentBaseId); if (!recipe) return []
    return MATRIX_REDUCERS.filter(r =>
      recipeSupports(recipe, { kind: 'matrix-aggregate', reducer: r, ...(exclude ? { exclude } : {}) }) === true,
    )
  }

  // Reduction choices come from the SAME `contractReductions` predicate the
  // readout derives from (metrics layer), so the control and the disclosed
  // reduction can never disagree.
  function reductionOptionLabel(method: GroupReduction): string {
    switch (method) {
      case 'sum':  return 'Sum (total)'
      case 'mean': return 'Mean (average)'
    }
  }

  // The shared Select dispatches CustomEvent<string> — one cast, one place.
  const detail = (e: Event) => (e as CustomEvent<string>).detail
  // Every yes/no choice is the shared checkbox, which dispatches CustomEvent<boolean>.
  const checkDetail = (e: Event) => (e as CustomEvent<boolean>).detail === true

  // Whether a leaf needs per-shape configuration (an AOI or type to pick, a
  // reducer to choose) — so the Options section only renders when there is
  // something to set. DERIVED from buildLeaf, which already is the per-kind
  // field descriptor: a kind carries config exactly when it carries a field
  // beyond `kind`. This replaced a hand-maintained set that had to be kept in
  // sync with the template's branches, and had silently drifted once
  // (pick-category's type selector was unreachable under contracts offering
  // neither windowing nor reductions).
  function leafHasConfig(kind: LeafKind): boolean {
    return Object.keys(buildLeaf(kind)).length > 1
  }

  function updateLeafAoiRef(name: string) {
    if (leafDraft.kind === 'pick-aoi' || leafDraft.kind === 'matrix-row' || leafDraft.kind === 'matrix-col') {
      leafDraft = { ...leafDraft, aoiRef: { by: 'name', name } } as LeafProjection
    }
  }

  function updateLeafCategoryName(name: string) {
    if (leafDraft.kind === 'pick-category') {
      leafDraft = { ...leafDraft, categoryName: name }
    }
  }

  function updateLeafEventName(name: string) {
    if (leafDraft.kind === 'pick-event') {
      leafDraft = { ...leafDraft, eventName: name }
    }
  }

  function updateLeafStatistic(statistic: SummaryStatistic) {
    if (isSummaryLeaf(leafDraft)) {
      leafDraft = { ...leafDraft, statistic }
    }
  }

  // THE keep-current rule for every name dropdown: the known names, plus the
  // current value when it names an entity absent from the loaded dataset, so
  // editing an instance never drops its ref.
  function keepCurrentOptions(names: string[], current: string): SelectOption[] {
    const withCurrent =
      current && !names.includes(current) ? [current, ...names] : names
    return withCurrent.map(n => ({ label: n, value: n }))
  }

  // pick-category: the canonical displayed-name axis.
  function categoryNameOptions(current = ''): SelectOption[] {
    return keepCurrentOptions(categoryGroupNames(engine), current)
  }

  // pick-event: the workspace-wide union of displayed channel names
  // (channels are per-stimulus, instances are global).
  function eventNameOptions(current = ''): SelectOption[] {
    return keepCurrentOptions(eventGroupNamesUnion(engine), current)
  }

  // The two matrix-cell endpoints are one control rendered twice (see the
  // template's CELL_SIDES loop); this is its single write path.
  const CELL_SIDES = [
    { side: 'fromAoi', label: 'From AOI' },
    { side: 'toAoi', label: 'To AOI' },
  ] as const

  function updateCellAoi(side: 'fromAoi' | 'toAoi', name: string) {
    if (leafDraft.kind !== 'matrix-cell') return
    const ref = { by: 'name', name } as const
    leafDraft =
      side === 'fromAoi' ? { ...leafDraft, fromAoi: ref } : { ...leafDraft, toAoi: ref }
  }

  // pick-aoi and the matrix refs: the AOIs of every loaded stimulus.
  function aoiOptions(current: string): SelectOption[] {
    return keepCurrentOptions(aoiNameUnion, current)
  }
</script>

<div class="configure-metric-container">
  {#if metric}
    {const leaves = $derived(availableLeavesFor(metric))}
    {const windowable = $derived(canBeWindowed(metric, leafDraft))}
    {const windowingLocked = $derived(contract.windowing === 'required' || mode === 'edit')}
    <!-- An edit hides choices it locks; say so only when one is actually hidden. -->
    {const editLocks = $derived(
      mode === 'edit' &&
        (metricLeafKindsInContract(metric, contract, paramDraft).length > leaves.length ||
          (windowable && contract.windowing !== 'required'))
    )}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <form
      class="form-inner"
      onsubmit={e => { e.preventDefault(); submitForm() }}
      onkeydown={e => { if (e.key === 'Escape') { e.preventDefault(); handleCancel() } }}
    >
      <section class="cfg-section">
        <div class="cfg-title">Metric Information</div>
        <p class="metric-description">{metric.meta.description}</p>
        <div class="cfg-meta">Unit: <strong>{metric.meta.unit || 'none'}</strong></div>
        {#if editLocks}
          <HelpText>
            Editing keeps what this metric produces and whether it runs over
            time; add it again as a new metric to change those.
          </HelpText>
        {/if}
      </section>

      <!-- The metric's own parameters (e.g. which statistic, a radius). Omitted
           when the metric has none, so simple metrics go straight to the label. -->
      {#if metric.meta.params.length > 0}
        <section class="cfg-section">
          <div class="cfg-title">Metric Parameters</div>
          {#each metric.meta.params as param (param.id)}
            {const offered = $derived(param.type === 'enum' ? offeredFor(param) : [])}
            {const shown = $derived(shownFor(param, offered))}
            {const help = $derived(paramHelp(param, shown, facts))}
            <div class="param">
              {#if param.type === 'enum'}
                <Select
                  compact
                  label={param.label}
                  options={offered.map(o => ({ label: o.label, value: o.value }))}
                  value={String(shown)}
                  onchange={e => chooseOption(param, offered, detail(e))}
                />
              {:else if param.type === 'integer' || param.type === 'number'}
                <InputNumber
                  id={`modal-param-${metric.meta.id}-${param.id}`}
                  label={param.unit ? `${param.label} (${param.unit})` : param.label}
                  value={Number(paramDraft[param.id] ?? param.default)}
                  min={param.min}
                  max={param.max}
                  step={param.type === 'integer' ? 1 : (param.step ?? 0.01)}
                  compact
                  onValueChange={v => { if (v !== undefined) paramDraft = { ...paramDraft, [param.id]: v } }}
                />
              {:else if param.type === 'boolean'}
                <InputCheck
                  compact
                  label={param.label}
                  checked={Boolean(paramDraft[param.id] ?? param.default)}
                  onchange={e => {
                    paramDraft = { ...paramDraft, [param.id]: checkDetail(e) }
                    // A switch may rule out what the metric produces (TTFF from when
                    // the AOI is visible has no first-reached AOI): fall back to the first left.
                    const leaves = metric ? availableLeavesFor(metric) : []
                    if (!leaves.includes(leafDraft.kind) && leaves.length > 0) leafDraft = buildLeaf(leaves[0])
                  }}
                />
              {/if}
              {#if help}
                <p class={['param-help', param.type === 'boolean' && 'after-check']}>{help}</p>
              {/if}
            </div>
          {/each}
        </section>
      {/if}

      {#snippet shapeConfig()}
        {#if metric}
          {#if leafDraft.kind === 'pick-aoi' || leafDraft.kind === 'matrix-row' || leafDraft.kind === 'matrix-col'}
            {const currentName = $derived(leafDraft.aoiRef.by === 'name' ? leafDraft.aoiRef.name : '')}
            <Select
              compact
              label="AOI"
              options={aoiOptions(currentName)}
              value={currentName}
              placeholder="Choose an AOI"
              emptyMessage="No AOIs in the loaded stimuli"
              onchange={(e) => updateLeafAoiRef(detail(e))}
            />
          {/if}

          {#if leafDraft.kind === 'pick-category'}
            <Select
              compact
              label="Eye-movement type"
              options={categoryNameOptions(leafDraft.categoryName)}
              value={leafDraft.categoryName}
              placeholder="Choose a type"
              emptyMessage="No eye-movement types in the loaded data"
              onchange={(e) => updateLeafCategoryName(detail(e))}
            />
          {/if}

          {#if leafDraft.kind === 'pick-event'}
            <Select
              compact
              label="Event"
              options={eventNameOptions(leafDraft.eventName)}
              value={leafDraft.eventName}
              placeholder="Choose an event"
              emptyMessage="No event data loaded"
              onchange={(e) => updateLeafEventName(detail(e))}
            />
          {/if}

          <!-- The summary statistic belongs to the SUMMARY, so the control sits
               with whichever pick produced it (AOI, whole stimulus, type) —
               never in Metric Parameters, where it would imply the vector
               itself carries a collapse choice. -->
          {#if isSummaryLeaf(leafDraft) && metric?.meta.sampleSummary}
            <Select
              compact
              label="Summary"
              options={[...SUMMARY_STATISTIC_OPTIONS]}
              value={leafDraft.statistic ?? 'mean'}
              onchange={(e) => updateLeafStatistic(detail(e) as SummaryStatistic)}
            />
          {/if}

          {#if leafDraft.kind === 'matrix-cell'}
            {const cell = $derived(leafDraft)}
            <div class="two-col">
              {#each CELL_SIDES as { side, label } (side)}
                {const ref = $derived(cell[side])}
                {const currentName = $derived(ref.by === 'name' ? ref.name : '')}
                <Select
                  compact
                  {label}
                  options={aoiOptions(currentName)}
                  value={currentName}
                  placeholder="Choose an AOI"
                  emptyMessage="No AOIs in the loaded stimuli"
                  onchange={(e) => updateCellAoi(side, detail(e))}
                />
              {/each}
            </div>
          {/if}

          {#if leafDraft.kind === 'aggregate-aoi'}
            <Select
              compact
              label="Which AOI"
              options={aoiExtremeOptions()}
              value={leafDraft.reducer}
              onchange={(e) => {
                leafDraft = { kind: 'aggregate-aoi', reducer: detail(e) as AoiReducer }
              }}
            />
          {/if}

          {#if leafDraft.kind === 'matrix-aggregate'}
            <Select
              compact
              label="Summarize by"
              options={availableMatrixReducers(leafDraft.exclude).map(r => ({ label: r.charAt(0).toUpperCase() + r.slice(1), value: r }))}
              value={leafDraft.reducer}
              onchange={(e) => {
                const r = detail(e) as MatrixReducer
                const exclude = leafDraft.kind === 'matrix-aggregate' ? leafDraft.exclude : undefined
                leafDraft = { kind: 'matrix-aggregate', reducer: r, ...(exclude ? { exclude } : {}) }
              }}
            />
            <InputCheck
              compact
              label="Exclude self-transitions"
              checked={leafDraft.exclude === 'diagonal'}
              onchange={(e) => {
                if (leafDraft.kind !== 'matrix-aggregate') return
                const on = checkDetail(e)
                leafDraft = { kind: 'matrix-aggregate', reducer: leafDraft.reducer, ...(on ? { exclude: 'diagonal' as const } : {}) }
              }}
            />
          {/if}
        {/if}
      {/snippet}

      <!-- Choosing what the metric produces is a real choice ONLY when the metric
           offers more than one projection here; a single-projection metric has
           nothing to pick, so the section is omitted rather than shown pre-decided. -->
      {#if leaves.length > 1}
        <section class="cfg-section">
          <div class="cfg-title">What this produces</div>
          <div class="shape-options">
            {#each leaves as kind (kind)}
              {const selected = $derived(leafDraft.kind === kind)}
              <button
                type="button"
                class={['shape-option', selected && 'selected']}
                aria-pressed={selected}
                onclick={() => {
                  if (leafDraft.kind === kind) return
                  leafDraft = buildLeaf(kind)
                  if (windowDraft && !canBeWindowed(metric!, leafDraft)) windowDraft = null
                }}
              >
                <span class="so-text">
                  <span class="so-name">{PROJECTION_LEAVES[kind].title}</span>
                  <span class="so-hint">{PROJECTION_LEAVES[kind].hint}</span>
                </span>
                {#if selected}<span class="so-check"><Check size={15} /></span>{/if}
              </button>
            {/each}
          </div>
        </section>
      {/if}

      <!-- Configuration for the chosen projection: an AOI/reducer to pick, whether
           to evaluate over time, how to combine participants. Omitted entirely when
           the current projection has nothing to set. -->
      {#if leafHasConfig(leafDraft.kind) || windowable || reductionOptions.length > 1}
        <section class="cfg-section">
          <div class="cfg-title">Options</div>

          {@render shapeConfig()}

          {#if windowable}
            <!-- When windowing is required, or fixed by an edit, there's no choice,
                 so the toggle is omitted; window/step below carry the configuration. -->
            {#if !windowingLocked}
              <InputCheck
                compact
                label="Over time"
                checked={windowDraft !== null}
                onchange={(e) => {
                  const on = checkDetail(e)
                  windowDraft = on ? (windowDraft ?? defaultWindow(metric!, leafDraft)) : null
                }}
              />
            {/if}

            {#if windowDraft}
              {const unit = $derived(metric.meta.windowUnit === 'fixations' ? 'fixations' : 'ms')}
              <div class="two-col">
                <InputNumber
                  id="modal-window-{metric.meta.id}"
                  label={`Bin (${unit})`}
                  compact
                  value={windowDraft.windowSize}
                  min={metric.meta.windowUnit === 'fixations' ? 2 : 100}
                  step={metric.meta.windowUnit === 'fixations' ? 1 : 100}
                  onValueChange={(v) => { if (windowDraft && v !== undefined) windowDraft = { ...windowDraft, windowSize: v } }}
                />
                <InputNumber
                  id="modal-step-{metric.meta.id}"
                  label={`Step (${unit})`}
                  compact
                  value={windowDraft.stepSize}
                  min={metric.meta.windowUnit === 'fixations' ? 1 : 100}
                  step={metric.meta.windowUnit === 'fixations' ? 1 : 100}
                  onValueChange={(v) => { if (windowDraft && v !== undefined) windowDraft = { ...windowDraft, stepSize: v } }}
                />
              </div>
            {/if}
          {/if}

          {#if reductionOptions.length > 1}
            <Select
              compact
              label="Across participants"
              options={reductionOptions.map(m => ({ label: reductionOptionLabel(m), value: m }))}
              value={reductionOptions.includes(reductionDraft) ? reductionDraft : metric.meta.defaultReduction}
              onchange={(e) => { reductionDraft = detail(e) as GroupReduction }}
            />
          {/if}
        </section>
      {/if}

      <section class="cfg-section">
        <div class="cfg-title">Label</div>
        <InputText
          id="modal-label-{metric.meta.id}"
          label="Label"
          compact
          showLabel={false}
          ariaLabel="Metric label"
          bind:value={labelDraft}
          placeholder={defaultInstanceLabel(currentBaseId)}
        />
      </section>

      <button type="submit" class="sr-only" tabindex="-1" aria-hidden="true"></button>
      <ModalButtons {buttons} />
    </form>
  {/if}
</div>

<style>
  .configure-metric-container {
    display: flex;
    flex-direction: column;
    width: min(560px, calc(100vw - 64px));
    gap: 12px;
  }

  .form-inner { display: flex; flex-direction: column; }

  /* Sections are separated by a divider and a generous gap so every config reads
     the same; sections with nothing to set are omitted (see the template). */
  .cfg-section {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .cfg-section:not(:first-child) {
    margin-top: 18px;
    padding-top: 18px;
    border-top: 1px solid var(--c-border);
  }
  .cfg-title {
    font-size: var(--text-xs);
    font-family: var(--font-small);
    font-weight: 600;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: var(--c-darkgrey);
  }
  .cfg-meta { font-size: var(--text-sm); font-family: var(--font-small); color: var(--c-darkgrey); }

  .metric-description {
    font-size: var(--text-xs);
    font-family: var(--font-small);
    color: var(--c-darkgrey);
    line-height: var(--leading-relaxed);
    margin: 0;
    padding-bottom: 2px;
    text-wrap: pretty;
  }


  /* ── Shape selector — one selectable card per shape ── */
  .shape-options { display: flex; flex-direction: column; gap: 6px; }

  .shape-option {
    display: flex;
    align-items: center;
    gap: 10px;
    width: 100%;
    padding: 9px 11px;
    border: 1px solid var(--c-midgrey);
    border-radius: var(--rounded-md);
    background: var(--c-white);
    cursor: pointer;
    text-align: left;
    outline: none;
    transition: border-color var(--transition-fast), background var(--transition-fast);
  }
  .shape-option:hover { border-color: var(--c-darkgrey); }
  /* A ring, not the border: the selected card already has a brand border. */
  .shape-option:focus-visible { outline: 2px solid var(--c-brand); outline-offset: 2px; }
  .shape-option.selected {
    border-color: var(--c-brand);
    background: color-mix(in srgb, var(--c-brand) 4%, var(--c-white));
    cursor: default;
  }

  .so-text { display: flex; flex-direction: column; gap: 1px; min-width: 0; flex: 1; }
  .so-name { font-size: var(--text-md); font-weight: 600; color: var(--c-black); }
  .so-hint { font-size: var(--text-xs); font-family: var(--font-small); color: var(--c-darkgrey); line-height: var(--leading-normal); text-wrap: pretty; }
  .so-check { display: flex; flex-shrink: 0; color: var(--c-brand); }

  /* A param's control with its description under it, in the hint type. */
  .param { display: flex; flex-direction: column; gap: 2px; }
  .param-help {
    margin: 0;
    font-size: var(--text-xs);
    font-family: var(--font-small);
    color: var(--c-darkgrey);
    line-height: var(--leading-normal);
    text-wrap: pretty;
  }
  /* Under a checkbox the text starts where its label does (16px box + 8px gap). */
  .param-help.after-check { padding-left: 24px; }

  /* Window + Step sit side by side. */
  /* Mirrors the pane's paired-field grid (SchemaSection `.pair`): equal columns,
     bottom-aligned so controls line up even when one label wraps. */
  .two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; align-items: end; }
</style>
