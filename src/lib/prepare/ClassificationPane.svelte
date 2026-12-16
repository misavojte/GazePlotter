<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { compareTrials, eyesFound, fixationCounts, type ClassificationSource } from '$lib/data/eyeMovements/provenance'
  import { classifierLabel } from '$lib/data/eyeMovements/methods'
  import { sectionCounts, summarizeComparison, withCurrentSide, type RecordingComparison } from '$lib/data/eyeMovements/compare'
  import type { Recording, SampleRecord } from '$lib/data/evidence/types'
  import { count } from '$lib/data/library/format'
  import { farFromOthers, medianSorted } from '$lib/metrics/core/numeric'
  import Select from '$lib/shared/components/Select.svelte'
  import PaneTable, { type PaneTableRow } from '$lib/workspace/pane/PaneTable.svelte'
  import { useTooltipAction } from '$lib/tooltip'
  import RecordingTrace from './RecordingTrace.svelte'
  import { MEASURES, choiceValue, choices, compareTable, fromWords, notClassifiedWords, sideName, type ClassificationState } from './classification'
  import type { EyeMovementLibraryUi } from './eyeMovementUi.svelte'

  /**
   * The right side of the Classification page: one row per recording on
   * the stimulus shown (all of them on All stimuli), with its sampling
   * rate, the share of samples in which each eye was found, the fixations
   * its cells read and who classified them. Bold: far from the others
   * (outside Tukey's fences) or no fixation at all.
   * "Compare with" puts another choice beside the study's, classified in the
   * background without touching the plots: per recording one measure on
   * each side and their difference. The study's own side is counted here
   * from the rows the plots read, so it follows a pick or an undo at once.
   * While a values task is open, its values are the compared side. A row
   * opens that recording's trace.
   */
  interface Props {
    ui: EyeMovementLibraryUi
    view: ClassificationState
    /** The stimulus shown, or null for all of them. */
    scope: number | null
    stimulusName: string
  }

  let { ui, view, scope, stimulusName }: Props = $props()
  const { engine } = getGazePlotterSession()
  const tooltipAction = useTooltipAction()
  const study = $derived(view.study)

  interface Row {
    recording: Recording
    name: string
    record: SampleRecord | null
    source: ClassificationSource
    /** The sections of the stimulus shown, by index in the recording's sections. */
    sections: number[]
    /** Fixations in the rows its cells read. */
    fixations: number
  }

  const shownStimulus = (stimulus: number) => {
    const stimuli = engine.metadata?.stimuli
    return scope === null || (stimuli !== undefined && stimuli.partItem[stimulus] === stimuli.partItem[scope])
  }

  const rows = $derived.by((): Row[] => {
    const meta = engine.metadata
    if (!meta) return []
    const { participants } = meta
    const counts = fixationCounts(view.evidence, shownStimulus)
    const records = new Map(view.evidence.samples.map(r => [r.recording, r]))
    const order = new Map(Array.from(participants.order, (item, i) => [item, i]))
    const seen = new Map<number, number>()
    return view.evidence.recordings
      .map(recording => ({ recording, sections: recording.sections.flatMap((s, i) => (shownStimulus(s.stimulus) ? [i] : [])) }))
      .filter(r => r.sections.length > 0)
      .sort((a, b) => (order.get(participants.partItem[a.recording.participant]) ?? 0) - (order.get(participants.partItem[b.recording.participant]) ?? 0) || a.recording.id - b.recording.id)
      .map(({ recording, sections }) => {
        const item = participants.partItem[recording.participant]
        const nth = (seen.get(item) ?? 0) + 1
        seen.set(item, nth)
        const name = participants.itemName[item] ?? participants.partName[recording.participant] ?? ''
        return {
          recording,
          name: nth > 1 ? `${name} (${nth})` : name,
          record: records.get(recording.id) ?? null,
          source: study.sources.recordings[recording.id],
          sections,
          fixations: counts[recording.id],
        }
      })
  })

  // ── What is compared ──────────────────────────────────────────────────────

  /** The other rows of the radio that can be picked, without the maker: "From files", "I2MC, authors' values". */
  const offered = $derived.by(() => {
    const lit = choiceValue(study.setting)
    return choices(study).flatMap(c => {
      if (c.disabled || c.value === lit || c.pick === null || c.pick.kind === 'custom') return []
      return [{ value: c.value, label: c.pick.kind === 'preset' ? classifierLabel(c.pick.setting) : 'From files' }]
    })
  })
  const task = $derived(ui.task?.kind === 'values' ? ui.task : null)

  /** The compared side (`EyeMovementLibraryUi.compared`); a Compare with row only while it can still be picked. */
  const compared = $derived.by(() => {
    const target = ui.compared
    return task || offered.some(o => o.value === ui.compareWith) ? target : undefined
  })
  const comparing = $derived(compared !== undefined)
  /** The landed comparison of what is compared now. */
  const result = $derived(compared !== undefined && ui.comparison.key === compared.key ? ui.comparison.result : null)
  const failure = $derived(compared !== undefined && ui.comparison.key === compared.key ? ui.comparison.failure : null)
  const pending = $derived(comparing && result === null && failure === null)

  /** The study's own side, counted on the rows the plots read now. */
  const ownSide = $derived.by((): RecordingComparison[] => {
    if (!comparing) return []
    void engine.mediaVersion
    return compareTrials(view.evidence, untrack(() => engine.gazeSources), study.setting, null, null).map((trial, r) => ({
      recording: r,
      stimuli: trial.sections.map(s => s.stimulus),
      current: trial.current !== null,
      compared: false,
      table: false,
      counts: sectionCounts(trial.sections, trial.current, null, null),
    }))
  })

  const names = $derived(
    compared === undefined ? null : { current: sideName(study.setting, compared.setting), compared: task ? 'These values' : sideName(compared.setting, study.setting) }
  )
  const table = $derived.by(() => {
    if (!compared) return null
    const sides = result ? withCurrentSide(result, ownSide) : ownSide
    if (sides.length === 0 && !pending) return null
    const why = (recording: number, side: 'current' | 'compared') => notClassifiedWords(study, side === 'current' ? study.setting : compared.setting, recording)
    return compareTable(summarizeComparison(sides, shownStimulus), rows.map(r => r.recording.id), ui.measure, pending, why)
  })
  const nameOf = $derived(new Map(rows.map(r => [r.recording.id, r.name])))

  const compareSummary = $derived.by((): PaneTableRow[] =>
    table
      ? [
          { cells: ['Median', table.median.current, table.median.compared, table.median.difference] },
          {
            cells: [
              { text: 'All classified by both', tip: 'The recordings both sides classify, pooled: fixations summed, mean duration over all their fixations, time over all their recorded time.' },
              table.all.current,
              table.all.compared,
              table.all.difference,
            ],
          },
        ]
      : []
  )
  const compareGroups = $derived(
    table
      ? [
          {
            rows: table.rows.map(
              (row): PaneTableRow => ({
                cells: [
                  nameOf.get(row.recording) ?? '',
                  { text: row.current, tone: row.missing === 'current' ? 'problem' : null },
                  { text: row.compared, tone: row.missing === 'compared' ? 'problem' : null },
                  { text: row.difference, tone: row.strong ? 'strong' : null },
                ],
                onopen: () => (ui.traced = row.recording),
              })
            ),
          },
        ]
      : []
  )

  const sub = $derived.by(() => {
    if (!names) return 'One row per recording. Bold: far below the others.'
    const progress = ui.comparison.progress
    return [
      `Difference: ${task ? 'these values' : names.compared} minus ${names.current}. Neither is right by definition. Bold: far from the others.`,
      ...(pending && progress && progress.total > 0 ? [`Classifying ${count(progress.done)} of ${count(progress.total)} recordings to compare.`] : []),
      ...(failure ? [`The comparison stopped: ${failure}`] : []),
    ].join(' ')
  })

  // ── The plain table ───────────────────────────────────────────────────────

  const anySamples = $derived(rows.some(r => r.record !== null))

  /** The shares of samples each eye was found in, per recording on the sections shown; they land once counted. */
  const found = $derived(
    Promise.all(
      rows.map(async row => {
        if (!row.record) return null
        const counted = await eyesFound(row.record, row.recording)
        let samples = 0
        let left = 0
        let right = 0
        for (const i of row.sections) {
          samples += counted.sections[i].samples
          left += counted.sections[i].left
          right += counted.sections[i].right
        }
        const eyes = row.record.eyes
        return { left: eyes === 'right' || samples === 0 ? null : left / samples, right: eyes === 'left' || samples === 0 ? null : right / samples }
      })
    ).then(shares => {
      const lefts = shares.flatMap(s => (s?.left == null ? [] : [s.left]))
      const rights = shares.flatMap(s => (s?.right == null ? [] : [s.right]))
      return { shares, left: column(lefts), right: column(rights) }
    })
  )

  /** A column's median and its test for far from the others. */
  function column(values: number[]) {
    const sorted = Float64Array.from(values).sort()
    return { median: sorted.length === 0 ? null : medianSorted(sorted), far: farFromOthers(values) }
  }

  /** Counts from one source compare: each source has its own fences, over the recordings with any fixation. */
  const fars = $derived(new Map((['derived', 'file'] as const).map(from => [from, farFromOthers(rows.filter(r => r.source.from === from && r.fixations > 0).map(r => r.fixations))])))
  const medianFixations = $derived(column(rows.filter(r => r.source.from !== null).map(r => r.fixations)).median)

  type Found = Awaited<typeof found>

  const percent = (share: number | null | undefined) => (share == null ? '' : `${Math.round(share * 100)} %`)
  const farTone = (value: number | null | undefined, far: (v: number) => boolean) => (value != null && far(value) ? ('strong' as const) : null)

  const plainColumns = $derived(['Participant', ...(anySamples ? ['Hz', 'Left eye found', 'Right eye found'] : []), 'Fixations', { label: 'From', text: true as const }])

  /** The median row; the eye shares land once counted (`f`). */
  const plainSummary = (f: Found | null): PaneTableRow => ({
    cells: ['Median', ...(anySamples ? ['', percent(f?.left.median), percent(f?.right.median)] : []), medianFixations === null ? '' : count(medianFixations), ''],
  })

  const plainRows = (f: Found | null): PaneTableRow[] =>
    rows.map((row, i): PaneTableRow => {
      const from = fromWords(row.source, study.setting)
      const share = f?.shares[i] ?? null
      const fixationsFar = row.source.from !== null && (row.fixations === 0 || (fars.get(row.source.from)?.(row.fixations) ?? false))
      return {
        cells: [
          row.name,
          ...(anySamples
            ? [
                row.record ? String(row.record.nominalHz) : '',
                { text: percent(share?.left), tone: f ? farTone(share?.left, f.left.far) : null },
                { text: percent(share?.right), tone: f ? farTone(share?.right, f.right.far) : null },
              ]
            : []),
          { text: row.source.from === null ? '' : count(row.fixations), tone: fixationsFar ? 'strong' : null },
          { text: from.text, tone: from.problem !== null ? 'problem' : null, tip: from.problem },
        ],
        onopen: () => (ui.traced = row.recording.id),
      }
    })

  const title = $derived(`Fixations per recording ${scope === null ? 'on all stimuli' : `on ${stimulusName}`}`)

  const traced = $derived(ui.traced === null ? null : (rows.find(r => r.recording.id === ui.traced) ?? null))
</script>

{#snippet measureSelect()}
  <span class="control"><Select compact label="Measure" options={MEASURES} value={ui.measure} onchange={event => (ui.measure = MEASURES.find(m => m.value === event.detail)?.value ?? ui.measure)} /></span>
{/snippet}

{#snippet plain(f: Found | null)}
  <PaneTable label={title} columns={plainColumns} summary={[plainSummary(f)]} groups={[{ rows: plainRows(f) }]} />
{/snippet}

{#if traced}
  <RecordingTrace {ui} {view} recording={traced.recording} record={traced.record} source={traced.source} name={traced.name} sections={traced.sections} {stimulusName} allStimuli={scope === null} compared={compared && !task ? compared.setting : undefined} />
{:else}
  <div class="pane">
    <div class="head">
      <div class="words">
        <div class="title" use:tooltipAction={{ content: title, whenClipped: true }}>{title}</div>
        <div class="sub">{sub}</div>
      </div>
      {#if task}
        <div class="controls">{@render measureSelect()}</div>
      {:else if offered.length > 0}
        <div class="controls">
          <span class="control">
            <Select
              compact
              label="Compare with"
              options={[{ value: '', label: 'Nothing' }, ...offered]}
              value={compared ? (ui.compareWith ?? '') : ''}
              onchange={event => ui.compareWithRow(typeof event.detail === 'string' && event.detail !== '' ? event.detail : null)}
            />
          </span>
          {#if comparing}{@render measureSelect()}{/if}
        </div>
      {/if}
    </div>
    <div class="scroll">
      {#if table && names}
        <PaneTable label={title} columns={['Participant', names.current, names.compared, 'Difference']} summary={compareSummary} groups={compareGroups} />
      {:else}
        {#await found}
          {@render plain(null)}
        {:then f}
          {@render plain(f)}
        {:catch}
          {@render plain(null)}
        {/await}
      {/if}
    </div>
    {#if task}
      <div class="foot">Compared with the fixations the plots use.</div>
    {/if}
  </div>
{/if}

<style>
  /* Centred in the canvas at the figures' top offset, as every right side of Prepare. */
  .pane {
    display: flex;
    flex-direction: column;
    width: 100%;
    max-width: 760px;
    height: 100%;
    min-height: 0;
    margin: 0 auto;
    padding: 56px 20px 0;
    box-sizing: border-box;
    color: var(--c-black);
  }
  .head {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px 16px;
    margin-bottom: 12px;
  }
  .words {
    flex: 1 1 260px;
    min-width: 0;
  }
  .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 16px;
    font-weight: 600;
    line-height: 24px;
  }
  .sub {
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .controls {
    flex: none;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .control {
    min-width: 160px;
  }
  .scroll {
    flex: 1;
    min-height: 0;
    overflow: auto;
    margin-right: -20px;
    padding-right: 20px;
    padding-bottom: 16px;
  }
  .foot {
    flex: none;
    padding: 8px 0 12px;
    border-top: 1px solid var(--c-border);
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  @container library (max-width: 640px) {
    .pane {
      padding-top: 24px;
    }
  }
</style>
