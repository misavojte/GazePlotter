<script lang="ts">
  import { untrack } from 'svelte'
  import { Select, InputCheck } from '$lib/shared/components'
  import { rangeRepeats, rangeSummary } from '$lib/plots/shared/timeRange'
  import { usesEvents, type TimeRange } from '$lib/data/engine/timeRange'
  import TimeRangeRows from '$lib/plots/shared/components/TimeRangeRows.svelte'
  import { HelpText, FieldGrid } from '$lib/modals'
  import { getGazePlotterSession } from '$lib/session'
  import PickSeveral from '$lib/shared/components/steps/PickSeveral.svelte'
  import { pickStep, type PickItem } from '$lib/shared/components/steps/pick'
  import type { Step } from '$lib/shared/components/steps/step'
  import {
    METRIC_EXPORT_CONTRACT_LONG,
    METRIC_EXPORT_CONTRACT_WIDE,
    deduplicateMetricLabels,
    inDefaultExport,
    KEY_COLUMNS,
    CLASSIFIED_BY_COLUMN,
    longFormatMetricColumns,
    wideFormatColumnPatterns,
  } from '$lib/data/export/mappers/metrics'
  import { CSV_DECIMAL_SEPARATOR_OPTIONS, CSV_DELIMITER_OPTIONS, csvConventionsSummary } from '../shared/helpers'
  import ExportShell from '../shared/ExportShell.svelte'
  import { readExportMemory, rememberExport } from '../shared/exportMemory'
  import { defaultStimulusSelection, stimulusItems } from '../shared/stimuli'
  import {
    defaultParticipantSelection,
    orderedSelectedParticipantIds,
    participantItems,
    participantSelections,
  } from '../shared/participants'
  import { aoiItems, aoiSelections, defaultAoiSelection, tickedAoiNames } from '../shared/aois'
  import {
    instanceMatchesContract,
    datasetCanFeed,
    instanceReadout,
    formatProjectionReadout,
    getMetric,
    defaultInstanceLabel,
  } from '$lib/metrics'
  import { metricLibraryModal } from '../../definitions'
  import { plural, stimuliWord } from '$lib/data/library/format'
  import { metricHandlers } from '$lib/plots/shared/metricInstanceHandlers'
  import { bitOf } from '$lib/data/capabilities'
  import { DEFAULT_NO_AOI_TREATMENT, OUTSIDE_TREATMENT } from '$lib/data/types'

  export interface Props {
    /** Prefill: preselect this participant selection's members. */
    participantSelectionId?: number
    stimulusId?: number
    metricInstanceIds?: string[]
    /** Prefill: a plot's time range; unset = the whole recording. */
    range?: TimeRange
    /** Prefill: a plot's AOI selection; 0 or unset = all AOIs. */
    aoiSelectionId?: number
    /** Prefill: a plot's AOIs only toggle. */
    hideNoAoi?: boolean
  }

  let {
    participantSelectionId,
    stimulusId,
    metricInstanceIds,
    range: presetRange,
    aoiSelectionId: presetAoiSelection,
    hideNoAoi: presetHideNoAoi,
  }: Props = $props()
  const { exportService, modalState, engine, workspace, workspaceFile, prepare } = getGazePlotterSession()

  const remembered = readExportMemory()
  // The last export's format, unless a plot's metrics need the long one: the
  // file then still holds everything the plot shows.
  let format = $state<'long' | 'wide'>(
    untrack(() =>
      remembered.metricFormat === 'wide' &&
      (metricInstanceIds ?? []).every(id => {
        const inst = engine.metadata?.metricInstances.find(m => m.id === id)
        return !!inst && instanceMatchesContract(inst, METRIC_EXPORT_CONTRACT_WIDE, engine.studyBits)
      })
        ? 'wide'
        : 'long'
    )
  )
  // Named after the dataset, as the workspace and analysis exports are.
  const fileName = `${workspaceFile.suggestedName}-MetricData`
  let delimiter = $state(remembered.delimiter)
  let decimalSeparator = $state<'.' | ','>(remembered.decimalSeparator)
  let includeCodebook = $state(remembered.includeCodebook)
  // The part of each recording the rows cover, from the plot when opened from one.
  let range = $state<TimeRange>(untrack(() => ({ ...presetRange })))
  let rowsPer = $state<'recording' | 'occurrence'>('recording')

  // Prefill props are read once by design (untrack): they seed the picks, they don't bind them.
  const stimuli = stimulusItems(engine)
  const participants = participantItems(engine)
  const participantChips = participantSelections(engine)
  let pickedStimuli = $state(untrack(() => defaultStimulusSelection(engine, stimulusId)))
  let pickedParticipants = $state(untrack(() => defaultParticipantSelection(engine, participantSelectionId)))
  const chosenStimulusIds = $derived(pickedStimuli.map(Number))

  // Computed as a plot computes it: unticked AOIs count as No AOI. Lists the
  // chosen stimuli's AOIs; live, so AOI library edits show up on return.
  // Picks span every AOI, so unticking a stimulus doesn't lose them.
  const aois = $derived(aoiItems(engine, pickedStimuli))
  const aoiChips = $derived(aoiSelections(engine, aois))
  let pickedAois = $state(untrack(() => defaultAoiSelection(engine, aoiItems(engine), presetAoiSelection)))
  const setAois = (next: string[]) => (pickedAois = [...pickedAois.filter(k => !aois.some(i => i.key === k)), ...next])
  let hideNoAoi = $state(untrack(() => presetHideNoAoi ?? false))
  const noAoiName = $derived((engine.metadata?.noAoiTreatment ?? DEFAULT_NO_AOI_TREATMENT).displayedName)
  // Whether a chosen stimulus tells Outside the stimulus apart.
  const outsideKnown = $derived((engine.bitsOver(chosenStimulusIds) & bitOf('stimulusSize')) !== 0)

  const activeContract = $derived(format === 'long' ? METRIC_EXPORT_CONTRACT_LONG : METRIC_EXPORT_CONTRACT_WIDE)
  const instancesById = $derived(new Map((engine.metadata?.metricInstances ?? []).map(inst => [inst.id, inst])))
  const fits = (id: string, contract = activeContract) => {
    const inst = instancesById.get(id)
    return !!inst && instanceMatchesContract(inst, contract, engine.studyBits)
  }

  // ── Metrics ────────────────────────────────────────────────────────────────
  let pickedMetrics = $state<string[]>(
    untrack(() =>
      metricInstanceIds && metricInstanceIds.length > 0
        ? [...metricInstanceIds]
        : (engine.metadata?.metricInstances ?? [])
            .filter(inst => instanceMatchesContract(inst, activeContract, engine.studyBits) && inDefaultExport(inst))
            .map(m => m.id)
    )
  )

  // Invariant: the picks ARE the exported set. Format switches prune
  // incompatible picks (handleFormatChange, disclosed via prunedNotice);
  // this filter only covers instances deleted from the library while the
  // modal is open.
  const activeSelectedMetrics = $derived(pickedMetrics.filter(id => fits(id)))

  /** Picked instances in order: the exact list the mapper receives, so previews always match the file. */
  const selectedInstancesInOrder = $derived(
    activeSelectedMetrics.map(id => instancesById.get(id)).filter(inst => inst !== undefined)
  )
  const previewLabels = $derived(deduplicateMetricLabels(selectedInstancesInOrder))
  const hasWindowedSelected = $derived(selectedInstancesInOrder.some(inst => inst.projection.kind === 'windowed'))

  /** Set when a format switch unpicked incompatible metrics: the pruning is never silent. Cleared on the next metric pick. */
  let prunedNotice = $state('')

  function handleFormatChange(next: 'long' | 'wide') {
    format = next
    const nextContract = next === 'long' ? METRIC_EXPORT_CONTRACT_LONG : METRIC_EXPORT_CONTRACT_WIDE
    const pruned = pickedMetrics.filter(id => fits(id, nextContract))
    const dropped = pickedMetrics.length - pruned.length
    prunedNotice =
      dropped > 0
        ? `${dropped} picked ${dropped === 1 ? 'metric is' : 'metrics are'} not available in this format and ${dropped === 1 ? 'was' : 'were'} unpicked.`
        : ''
    if (dropped > 0) pickedMetrics = pruned
  }

  // Instances the dataset can feed at all; capability-missing ones (e.g. event
  // metrics without event data) are hidden, not greyed: the same rule as every
  // picker, and the greyed reasons stay format-specific.
  const metrics = $derived<PickItem<string>[]>(
    (engine.metadata?.metricInstances ?? [])
      .filter(inst => datasetCanFeed(inst, engine.studyBits))
      .map(inst => {
        const readout = instanceReadout(inst, { includeReduction: false })
        const projection = formatProjectionReadout(inst)
        if (projection) readout.push(projection)
        const unit = getMetric(inst.baseId)?.meta.unit
        if (unit) readout.push(unit)
        const reason = instanceMatchesContract(inst, activeContract, engine.studyBits)
          ? null
          : inst.projection.kind === 'windowed'
            ? 'Time series, available in the long format'
            : 'Not exportable as CSV in either format'
        return { key: inst.id, name: inst.label || defaultInstanceLabel(inst.baseId), detail: readout.join(', '), reason }
      })
  )

  // ── File ───────────────────────────────────────────────────────────────────
  const formatOptions = [
    { value: 'long', label: 'Long (tidy)' },
    { value: 'wide', label: 'Wide' },
  ]

  const formatHelp = $derived(
    format === 'long'
      ? 'One row per observation. Best for R, Python, JASP, and jamovi.'
      : 'One row per participant and stimulus, one column per metric and AOI. Best for SPSS.'
  )

  const formatDetailsText = $derived.by(() => {
    if (selectedInstancesInOrder.length === 0) return ''
    if (format === 'long') return `Columns: ${longFormatMetricColumns(selectedInstancesInOrder).header.join(', ')}.`
    const instNames = wideFormatColumnPatterns(selectedInstancesInOrder, inst => previewLabels.get(inst.id) ?? inst.label)
    return `Columns: ${[...KEY_COLUMNS, CLASSIFIED_BY_COLUMN].join(', ')}, then ${instNames.join(', ')}.`
  })

  // ── Time range ─────────────────────────────────────────────────────────────
  // The rows of a plot's Time range, on the chosen stimuli; every occurrence
  // is offered, the codebook says how each metric reads it.
  const rowsOptions = [
    { value: 'recording', label: 'One per recording' },
    { value: 'occurrence', label: 'One per event occurrence' },
  ]
  const rangeSummaryText = $derived(rangeSummary(range, rangeRepeats(engine, chosenStimulusIds, range)))
  const rangeError = $derived(
    !usesEvents(range) && (range.end ?? 0) > 0 && (range.end ?? 0) <= (range.start ?? 0) ? 'Set the end after the start.' : null
  )

  const steps = $derived.by<Step[]>(() => {
    const aoiStep = pickStep({ id: 'aois', title: 'AOIs', one: 'AOI', skip: true }, aois, pickedAois, aoiChips)
    const file: Step = {
      id: 'file',
      title: 'File',
      answer: [
        format === 'long' ? 'Long' : 'Wide',
        includeCodebook ? 'CSV and codebook, zipped' : 'CSV',
        ...csvConventionsSummary(delimiter, decimalSeparator),
      ].join(', '),
      missing: null,
      skip: true,
    }
    const timeRange: Step = {
      id: 'range',
      title: 'Time range',
      answer: `${rangeSummaryText}, one row per ${rowsPer === 'occurrence' ? 'occurrence' : 'recording'}`,
      missing: rangeError,
      skip: true,
    }
    return [
      pickStep({ id: 'metrics', title: 'Metrics', one: 'metric', skip: true }, metrics, activeSelectedMetrics),
      pickStep({ id: 'stimuli', title: 'Stimuli', one: 'stimulus', skip: true }, stimuli, pickedStimuli),
      pickStep({ id: 'participants', title: 'Participants', one: 'participant', skip: true }, participants, pickedParticipants, participantChips),
      ...(aois.length > 0
        ? [{ ...aoiStep, answer: aoiStep.answer && hideNoAoi ? `${aoiStep.answer}, AOIs only` : aoiStep.answer }]
        : []),
      timeRange,
      file,
      { id: 'check', title: 'Check and export', answer: null, missing: null, check: true },
    ]
  })

  // What the export writes, in one sentence.
  const checkSentence = $derived(
    `${plural(selectedInstancesInOrder.length, 'metric', 'metrics')} on ${stimuliWord(pickedStimuli.length)} and ${plural(pickedParticipants.length, 'participant', 'participants')} go into ${
      includeCodebook ? 'a ZIP with the CSV file, its codebook and the operations' : 'one CSV file'
    }, in the ${format} format.`
  )

  const handleExport = () => {
    rememberExport({ delimiter, decimalSeparator, metricFormat: format, includeCodebook })
    return exportService.exportMetricData({
      fileName,
      // Engine order, not click order, so rows are stable across exports.
      participantIds: orderedSelectedParticipantIds(engine, pickedParticipants),
      stimulusIds: chosenStimulusIds,
      metricInstanceIds: activeSelectedMetrics,
      format,
      csvOptions: { delimiter, decimalSeparator },
      includeCodebook,
      ranges: [range],
      rowsPer,
      aoiNames: tickedAoiNames(aois, pickedAois),
      hideNoAoi: aois.length > 0 && hideNoAoi,
    })
  }

  // The AOI library opens in the panel: the dialog closes on the way there.
  const handleEditAois = () => {
    const first = pickedStimuli[0]
    modalState.close()
    prepare.open('aois', first === undefined ? undefined : Number(first))
  }

  const handleEditLibrary = () => {
    const handlers = metricHandlers(engine, workspace, true, () => pickedMetrics, ids => (pickedMetrics = ids))
    modalState.push(metricLibraryModal, { contract: activeContract, ...handlers })
  }
</script>

{#snippet body(id: string)}
  {#if id === 'metrics'}
    <HelpText>
      Values are computed per participant as set in the
      <button type="button" class="inline-link" onclick={handleEditLibrary}>metric library</button>.
    </HelpText>
    <PickSeveral
      items={metrics}
      picked={activeSelectedMetrics}
      many="metrics"
      onchange={next => {
        prunedNotice = ''
        pickedMetrics = next
      }}
    />
    {#if hasWindowedSelected}
      <HelpText tone="alert">Metrics over time bins export one row per bin per participant and can produce very large files.</HelpText>
    {/if}
  {:else if id === 'stimuli'}
    <PickSeveral items={stimuli} picked={pickedStimuli} many="stimuli" onchange={next => (pickedStimuli = next)} />
  {:else if id === 'participants'}
    <PickSeveral items={participants} picked={pickedParticipants} many="participants" selections={participantChips} onchange={next => (pickedParticipants = next)} />
  {:else if id === 'aois'}
    <HelpText>
      Only the ticked AOIs get rows or columns; fixations on the others count as No_AOI, as in a plot. Saved selections
      come from the <button type="button" class="inline-link" onclick={handleEditAois}>AOI library</button>.
    </HelpText>
    <PickSeveral items={aois} picked={pickedAois} many="AOIs" selections={aoiChips} onchange={setAois} />
    <div class="checkbox-row">
      <InputCheck
        label="AOIs only"
        sublabel={`Leaves out the ${noAoiName}${outsideKnown ? ` and ${OUTSIDE_TREATMENT.displayedName}` : ''} rows and columns. No other value changes, as with a plot's AOIs only.`}
        bind:checked={hideNoAoi}
      />
    </div>
  {:else if id === 'range'}
    <!-- The rows of a plot's Time range, under one more: what a row is. -->
    <div class="range-rows">
      <Select
        label="Rows"
        compact
        options={rowsOptions}
        value={rowsPer}
        onchange={e => (rowsPer = e.detail === 'occurrence' ? 'occurrence' : 'recording')}
      />
      <TimeRangeRows ranges={[range]} stimulusIds={chosenStimulusIds} every idPrefix="export-range" onchange={patch => (range = { ...range, ...patch })}>
        {#snippet footer(hasEvents)}
          {#if !hasEvents}
            <!-- No action button: importing here would replace this dialog and its choices. -->
            <HelpText>These stimuli have no events. To add events, import event files in the workspace (Ctrl+O).</HelpText>
          {/if}
        {/snippet}
      </TimeRangeRows>
    </div>
  {:else if id === 'file'}
    <div class="format-row">
      <Select
        label="Format"
        options={formatOptions}
        value={format}
        onchange={e => handleFormatChange(e.detail === 'wide' ? 'wide' : 'long')}
      />
      <HelpText>{formatHelp}</HelpText>
      {#if prunedNotice}
        <HelpText tone="alert">{prunedNotice}</HelpText>
      {/if}
    </div>
    <FieldGrid>
      <Select label="Delimiter" options={CSV_DELIMITER_OPTIONS} bind:value={delimiter} />
      <Select label="Decimal separator" options={CSV_DECIMAL_SEPARATOR_OPTIONS} bind:value={decimalSeparator} />
    </FieldGrid>
    <div class="checkbox-row">
      <InputCheck
        label="Include metric codebook"
        sublabel="A ZIP with the data CSV, a codebook CSV describing each column, and the operations text with the workspace's renames, joins, selections and metrics."
        bind:checked={includeCodebook}
      />
    </div>
  {:else if id === 'check'}
    <p>{checkSentence}</p>
    {#if formatDetailsText}
      <HelpText>{formatDetailsText} A participant with no fixation on a stimulus has no rows there.</HelpText>
    {/if}
  {/if}
{/snippet}

<ExportShell
  exportLabel="Export Metrics"
  onExport={handleExport}
  {steps}
  {body}
/>

<style>
  .inline-link {
    display: inline;
    background: none;
    border: none;
    color: var(--c-brand);
    cursor: pointer;
    font-size: inherit;
    font-weight: 500;
    line-height: inherit;
    padding: 0;
    text-decoration: underline;
    transition: color var(--transition-fast) ease;
  }

  .inline-link:hover {
    color: var(--c-brand-dark);
  }

  .format-row {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-bottom: 12px;
  }

  .checkbox-row {
    margin: 8px 0;
  }

  /* The pane's width: the rows keep their label column and control widths. */
  .range-rows {
    max-width: 352px;
  }
</style>
