<script lang="ts">
  import InputText from '$lib/shared/components/InputText.svelte'
  import InputRadio from '$lib/shared/components/InputRadio.svelte'
  import Select from '$lib/shared/components/Select.svelte'
  import { HelpText, Section, ModalButtons } from '$lib/modals'
  import { getGazePlotterSession } from '$lib/session'
  import { formatSecondsAt } from '$lib/shared/format'
  import type { IntervalDraftPreview } from '$lib/data/engine'
  import {
    buildEventDataWithIntervalChannels,
    buildEventDataWithoutChannels,
    detectSuffixPair,
    getEventChannelSummary,
    previewIntervalDrafts,
    proposePairsBySuffix,
  } from '$lib/data/engine'
  import type { DraftRow, ErrorPairPolicy } from './drafts'
  import {
    defaultManualName,
    reconcileDraftRows,
    rowIncludable,
  } from './drafts'

  export interface Props {
    source: string
  }

  const { source }: Props = $props()
  const { engine, modalState, workspace, toastState } = getGazePlotterSession()

  // Deleting a created interval mutates the engine while the modal stays
  // open, so the channel view is reactive state re-pulled after each
  // deletion. The suffix detection prefill runs once, on the initial view.
  const initialSummary = getEventChannelSummary(engine)
  let summary = $state(initialSummary)
  const channelNames = $derived(summary.map(entry => entry.name))
  const occurrencesByName = $derived(
    new Map(summary.map(entry => [entry.name, entry.occurrenceCount]))
  )
  const channelOptions = $derived(
    channelNames.map(name => ({ value: name, label: name }))
  )
  const createdIntervals = $derived(summary.filter(entry => entry.isInterval))
  const detected = detectSuffixPair(
    initialSummary.map(entry => entry.name),
    new Map(initialSummary.map(entry => [entry.name, entry.firstOnset]))
  )
  const MAX_DETAIL_LINES = 3

  const POLICY_OPTIONS = [
    { value: 'skip', label: 'Skip the whole pair' },
    { value: 'lenient', label: 'Create valid intervals only' },
  ]

  let startSuffix = $state(detected?.startSuffix ?? '')
  let endSuffix = $state(detected?.endSuffix ?? '')
  let rows = $state<DraftRow[]>(
    reconcileDraftRows(
      [],
      detected
        ? proposePairsBySuffix(
            initialSummary.map(entry => entry.name),
            detected.startSuffix,
            detected.endSuffix
          ).proposals
        : []
    )
  )
  let policy = $state<ErrorPairPolicy>('skip')
  let manualStart = $state('')
  let manualEnd = $state('')
  let manualName = $state('')
  // Deletions change the data without closing the modal — Back must then
  // resolve truthy so hosts re-pull their lists.
  let mutated = false

  const oneSided = $derived(
    proposePairsBySuffix(channelNames, startSuffix, endSuffix).oneSided
  )
  const oneSidedStarts = $derived(
    oneSided.filter(name => name.endsWith(startSuffix))
  )
  const oneSidedEnds = $derived(
    oneSided.filter(name => name.endsWith(endSuffix))
  )

  const pushManualRow = (name: string, startName: string, endName: string) => {
    rows = [
      ...rows,
      { draft: { name, startName, endName }, origin: 'manual', checked: true },
    ]
  }
  const previews = $derived(
    previewIntervalDrafts(
      engine,
      rows.map(row => row.draft)
    )
  )
  const includedRows = $derived(
    rows.filter((row, i) => row.checked && rowIncludable(previews[i], policy))
  )

  const regenerateProposals = () => {
    rows = reconcileDraftRows(
      rows,
      proposePairsBySuffix(channelNames, startSuffix, endSuffix).proposals
    )
  }

  const manualNamePlaceholder = $derived(
    manualStart && manualEnd ? defaultManualName(manualStart, manualEnd) : ''
  )
  const canAddManual = $derived(
    manualStart !== '' && manualEnd !== '' && manualStart !== manualEnd
  )

  const addManualPair = () => {
    if (!canAddManual) return
    pushManualRow(
      manualName.trim() || defaultManualName(manualStart, manualEnd),
      manualStart,
      manualEnd
    )
    manualStart = ''
    manualEnd = ''
    manualName = ''
  }

  const removeRow = (index: number) => {
    rows = rows.filter((_, i) => i !== index)
  }

  const occurrencesFor = (row: DraftRow) =>
    `${occurrencesByName.get(row.draft.startName) ?? 0} + ${occurrencesByName.get(row.draft.endName) ?? 0}`

  const statusFor = (preview: IntervalDraftPreview): string => {
    if (preview.skippedCount === 0) return `✓ ${preview.pairedCount}`
    if (policy === 'lenient') {
      return `⚠ ${preview.pairedCount} paired · ${preview.skippedCount} skipped`
    }
    return `✗ ${preview.skippedCount} error${preview.skippedCount === 1 ? '' : 's'}`
  }

  const describeDetail = (preview: IntervalDraftPreview, index: number) => {
    const error = preview.errors[index]
    const where = `${error.stimulus} · ${error.participant} ${formatSecondsAt(error.timeMs / 1000)}`
    const what =
      error.kind === 'double-start'
        ? `'${error.startChannel}' (${where}): a new start occurred while one was still open`
        : error.kind === 'orphan-end'
          ? `'${error.endChannel}' (${where}): an end occurred with no open start`
          : `'${error.startChannel}' (${where}): started but never ended`
    return policy === 'lenient' ? `${what} — skipped` : what
  }

  const handleCreate = () => {
    const drafts = includedRows.map(row => row.draft)
    if (drafts.length === 0) return
    const updates = buildEventDataWithIntervalChannels(engine, drafts)
    // One plain `updateEventData` command per affected stimulus — the
    // undo layer only ever sees "events changed".
    for (const update of updates) {
      workspace.apply({ type: 'updateEventData', ...update, source })
    }
    toastState.addSuccess(
      `Created ${drafts.length} interval channel${drafts.length === 1 ? '' : 's'}`
    )
    // Resolve `true` so the host modal knows the data changed underneath
    // it; an untouched Back resolves `null` via plain close().
    modalState.finish(true)
  }

  // Structural reversal: drop the derived channel everywhere. Sources
  // were never modified, so nothing needs restoring.
  const handleDelete = (name: string) => {
    for (const update of buildEventDataWithoutChannels(
      engine,
      new Set([name])
    )) {
      workspace.apply({ type: 'updateEventData', ...update, source })
    }
    mutated = true
    summary = getEventChannelSummary(engine)
    toastState.addSuccess(`Deleted interval channel '${name}'`)
  }

  const handleBack = () => {
    if (mutated) modalState.finish(true)
    else modalState.close()
  }

  // Enter in a section's text field runs that section's button, when enabled.
  const enterRuns =
    (action: () => void, enabled: () => boolean) => (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || event.isComposing || !enabled()) return
      if (!(event.target instanceof HTMLInputElement)) return
      event.preventDefault()
      action()
    }
</script>

<Section>
  {#if channelNames.length === 0}
    <p class="description">No event channels found in the loaded data.</p>
  {:else}
    <p class="description">
      Pair a start event with the event that ends it to derive a new
      interval channel from their onsets. Pairs are checked across every
      stimulus and participant; the original channels stay untouched.
    </p>

    <Section title="A. Detect pairs by name suffix">
      <!-- svelte-ignore a11y_no_static_element_interactions -- delegates its fields' Enter -->
      <div
        class="suffix-inputs-grid"
        onkeydown={enterRuns(regenerateProposals, () => !!startSuffix && !!endSuffix)}
      >
        <InputText
          bind:value={startSuffix}
          label="Start suffix"
          placeholder="-0"
          fill={true}
        />
        <InputText
          bind:value={endSuffix}
          label="End suffix"
          placeholder="-1"
          fill={true}
        />
      </div>
      <p class="suffix-tip">
        Note: Event channels must share a common prefix (base) to be automatically paired by suffix.
      </p>
      {#if oneSided.length > 0}
        <div class="one-sided-section">
          <p class="one-sided">
            Matched on one side only: {oneSided.join(', ')}
          </p>
          {#if oneSidedStarts.length > 0 && oneSidedEnds.length > 0}
            <div class="quick-pairs">
              <span class="quick-pair-label">Quick pair unmatched:</span>
              {#each oneSidedStarts as start}
                {#each oneSidedEnds as end}
                  <button
                    class="quick-pair-button"
                    onclick={() => pushManualRow(defaultManualName(start, end), start, end)}
                  >
                    {start} → {end}
                  </button>
                {/each}
              {/each}
            </div>
          {/if}
        </div>
      {/if}
      <div class="action-row">
        <button
          class="add-button"
          onclick={regenerateProposals}
          disabled={!startSuffix || !endSuffix}
        >
          Add matching pairs
        </button>
      </div>
    </Section>

    <Section title="B. Add pair manually">
      <!-- svelte-ignore a11y_no_static_element_interactions -- delegates its fields' Enter -->
      <div
        class="inputs-grid manual-inputs-grid"
        onkeydown={enterRuns(addManualPair, () => canAddManual)}
      >
        <Select
          compact
          label="Start event"
          placeholder="Start event"
          options={channelOptions}
          value={manualStart}
          onchange={event => (manualStart = event.detail as string)}
        />
        <Select
          compact
          label="End event"
          placeholder="End event"
          options={channelOptions}
          value={manualEnd}
          onchange={event => (manualEnd = event.detail as string)}
        />
        <InputText
          bind:value={manualName}
          label="New channel name"
          placeholder={manualNamePlaceholder || 'Name'}
          fill={true}
        />
      </div>
      {#if manualStart !== '' && manualStart === manualEnd}
        <HelpText tone="error">Start and end must be different events.</HelpText>
      {/if}
      <div class="action-row">
        <button
          class="add-button"
          disabled={!canAddManual}
          onclick={addManualPair}
        >
          Add pair
        </button>
      </div>
    </Section>

    {#if rows.length > 0}
      <Section title="Intervals to create">
        <div class="pair-list">
          <div class="pair-row header">
            <span></span>
            <span>New channel</span>
            <span>From → To</span>
            <span>Occurrences</span>
            <span>Status</span>
            <span></span>
          </div>
          {#each rows as row, i (row)}
            {@const preview = previews[i]}
            {@const includable = rowIncludable(preview, policy)}
            <div class="pair-row" class:excluded={!includable}>
              <input
                type="checkbox"
                checked={row.checked && includable}
                disabled={!includable}
                onchange={event => {
                  row.checked = (event.currentTarget as HTMLInputElement).checked
                }}
                aria-label={`Include ${row.draft.name}`}
              />
              <div class="name-cell" class:name-error={preview.nameError}>
                <InputText
                  bind:value={row.draft.name}
                  label={`Name for ${row.draft.startName}`}
                  showLabel={false}
                  fill
                />
              </div>
              <span class="from-to" title={`${row.draft.startName} → ${row.draft.endName}`}>
                {row.draft.startName} → {row.draft.endName}
              </span>
              <span class="counts">{occurrencesFor(row)}</span>
              <span
                class="status"
                class:status-ok={preview.skippedCount === 0 && !preview.nameError}
                class:status-bad={!includable}
              >
                {preview.nameError ?? statusFor(preview)}
              </span>
              <button
                class="remove-button"
                onclick={() => removeRow(i)}
                aria-label={`Remove pair ${row.draft.name}`}
              >
                ×
              </button>
              {#if preview.errors.length > 0}
                <div class="details">
                  {#each preview.errors.slice(0, MAX_DETAIL_LINES) as _, j}
                    <div class="detail-line">{describeDetail(preview, j)}</div>
                  {/each}
                  {#if preview.errors.length > MAX_DETAIL_LINES}
                    <div class="detail-line">
                      +{preview.errors.length - MAX_DETAIL_LINES} more
                    </div>
                  {/if}
                </div>
              {/if}
            </div>
          {/each}
        </div>

        <div class="options-row">
          <InputRadio
            legend="Pairs with errors"
            compact
            direction="row"
            options={POLICY_OPTIONS}
            value={policy}
            onchange={event => (policy = event.detail as ErrorPairPolicy)}
          />
        </div>
      </Section>
    {/if}

    <Section title="Created interval channels">
      {#if createdIntervals.length > 0}
        <div class="created-list">
          {#each createdIntervals as entry (entry.name)}
            <div class="created-row">
              <span class="created-name">{entry.name}</span>
              <span class="created-count">
                {entry.occurrenceCount} interval{entry.occurrenceCount === 1
                  ? ''
                  : 's'}
              </span>
              <button
                class="remove-button"
                onclick={() => handleDelete(entry.name)}
                aria-label={`Delete interval channel ${entry.name}`}
              >
                ×
              </button>
            </div>
          {/each}
        </div>
      {:else}
        <p class="empty-message">No interval channels created yet.</p>
      {/if}
    </Section>
  {/if}
</Section>

<ModalButtons
  buttons={channelNames.length === 0
    ? [{ label: 'Back', onclick: handleBack }]
    : [
        {
          label: `Create ${includedRows.length} interval${includedRows.length === 1 ? '' : 's'}`,
          onclick: handleCreate,
          variant: 'primary',
          isDisabled: includedRows.length === 0,
        },
        { label: 'Back', onclick: handleBack },
      ]}
/>

<style>
  .description {
    margin: 0 0 12px 0;
    color: var(--c-black);
    font-size: var(--text-lg);
    line-height: var(--leading-normal);
    text-wrap: pretty;
  }



  .created-list {
    border: 1px solid var(--c-border);
    border-radius: var(--rounded-md);
  }

  .created-row {
    display: grid;
    grid-template-columns: minmax(120px, 1fr) auto 24px;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
  }

  .created-row + .created-row {
    border-top: 1px solid var(--c-border);
  }

  .created-name {
    font-size: var(--text-md);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .created-count {
    font-size: var(--text-sm);
    font-family: var(--font-small);
    color: var(--c-darkgrey);
    white-space: nowrap;
  }



  .inputs-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }

  .suffix-inputs-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 140px));
    gap: 12px;
  }

  .manual-inputs-grid {
    grid-template-columns: 1fr 1fr 1.2fr;
  }

  .action-row {
    display: flex;
    justify-content: flex-start;
    margin-top: 4px;
  }

  .one-sided {
    margin: 6px 0 0 0;
    font-size: var(--text-sm);
    font-family: var(--font-small);
    color: var(--c-warning);
  }

  .pair-list {
    border: 1px solid var(--c-border);
    border-radius: var(--rounded-md);
    max-height: 300px;
    overflow-y: auto;
    margin-bottom: 12px;
  }

  .pair-row {
    display: grid;
    grid-template-columns: 24px minmax(120px, 1fr) minmax(0, 1.4fr) auto auto 24px;
    align-items: center;
    gap: 8px;
    padding: 6px 10px;
    min-height: 40px;
  }

  .pair-row + .pair-row {
    border-top: 1px solid var(--c-border);
  }

  .pair-row.header {
    position: sticky;
    top: 0;
    z-index: 1;
    background: var(--c-lightgrey);
    font-size: var(--text-sm);
    font-family: var(--font-small);
    font-weight: 600;
    color: var(--c-darkgrey);
    min-height: 0;
    padding: 6px 10px;
  }

  .pair-row.excluded {
    background: color-mix(in srgb, var(--c-error) 4%, transparent);
  }

  .name-cell.name-error :global(input) {
    border-color: var(--c-error);
  }

  .from-to {
    font-size: var(--text-md);
    color: var(--c-black);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .counts {
    font-size: var(--text-sm);
    font-family: var(--font-small);
    color: var(--c-darkgrey);
    white-space: nowrap;
  }

  .status {
    font-size: var(--text-sm);
    font-family: var(--font-small);
    white-space: nowrap;
  }

  .status-ok {
    color: var(--c-success);
  }

  .status-bad {
    color: var(--c-error);
  }

  .remove-button {
    background: none;
    border: none;
    color: var(--c-darkgrey);
    font-size: 16px;
    line-height: 1;
    cursor: pointer;
    padding: 0 4px;
  }

  .remove-button:hover {
    color: var(--c-error);
  }

  .details {
    grid-column: 2 / -1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding-bottom: 4px;
  }

  .detail-line {
    font-size: var(--text-sm);
    font-family: var(--font-small);
    line-height: var(--leading-normal);
    color: var(--c-error);
  }

  .add-button {
    border: 1px solid var(--c-border);
    background: var(--c-lightgrey);
    border-radius: var(--rounded);
    padding: 6px 22px;
    font-size: var(--text-md);
    font-weight: 600;
    cursor: pointer;
    transition: all var(--transition-normal) ease;
  }

  .add-button:hover:not(:disabled) {
    background: var(--c-grey);
  }

  .add-button:disabled {
    opacity: 0.5;
    cursor: default;
  }

  .options-row {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 20px;
  }



  .suffix-tip {
    margin: 6px 0 0 0;
    font-size: var(--text-sm);
    font-family: var(--font-small);
    color: var(--c-darkgrey);
    line-height: var(--leading-normal);
  }

  .one-sided-section {
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .quick-pairs {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .quick-pair-label {
    font-size: var(--text-sm);
    font-family: var(--font-small);
    font-weight: 500;
    color: var(--c-darkgrey);
  }

  .quick-pair-button {
    background: none;
    border: 1px dashed var(--c-warning);
    color: var(--c-warning);
    border-radius: var(--rounded-md);
    padding: 2px 6px;
    font-size: var(--text-xs);
    font-family: var(--font-small);
    font-weight: 600;
    cursor: pointer;
    transition: all var(--transition-fast) ease-in-out;
  }

  .quick-pair-button:hover {
    background: var(--c-warning);
    color: var(--c-white);
    border-style: solid;
  }

  .empty-message {
    color: var(--c-darkgrey);
    font-size: var(--text-lg);
    text-align: center;
    margin: 16px 0;
  }
</style>
