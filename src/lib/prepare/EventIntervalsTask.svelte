<script lang="ts">
  import { untrack } from 'svelte'
  import InputText from '$lib/shared/components/InputText.svelte'
  import InputRadio from '$lib/shared/components/InputRadio.svelte'
  import Select from '$lib/shared/components/Select.svelte'
  import PaneTable, { type PaneTableGroup } from '$lib/workspace/pane/PaneTable.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { countText, formatSecondsAt } from '$lib/shared/format'
  import type { IntervalDraftPreview } from '$lib/data/engine'
  import { andList, count, plural } from '$lib/data/library/format'
  import type { DraftRow } from '$lib/data/library/intervalDrafts'
  import type { PairMethod } from './intervalsDraft.svelte'
  import TaskScreen from './kit/TaskScreen.svelte'
  import PickSeveral from '$lib/shared/components/steps/PickSeveral.svelte'
  import type { Step } from '$lib/shared/components/steps/step'
  import type { EventLibraryUi, IntervalsTask } from './colouredLibraryUi'

  /**
   * The Events library's own task on the kit's task screen: Pair start and
   * end events, each pair a new event that lasts. Each step asks one thing. First, how to pair: by
   * how the names end (Video-0 starts, Video-1 ends; every such pair at
   * once), or one start event and one end event picked by name. Then that
   * way's own step: the two endings and the pairs they find, ticked; or the
   * two events. Pairs with errors, only when a pair has some: leave them
   * out, or make only their complete pairs. Name the new events:
   * names are filled in, so Next works at once. Then Check. Each pair
   * becomes a new event on every stimulus where its events are; the
   * imported events never change.
   */
  interface Props {
    ui: EventLibraryUi
    task: IntervalsTask
  }

  let { ui, task }: Props = $props()
  const d = untrack(() => task.draft)

  const channelOptions = $derived(d.channelNames.map(name => ({ value: name, label: name })))
  const METHOD_WORDS: Record<PairMethod, string> = { ending: 'By how their names end', pick: 'Pick a start and an end event' }

  const pairWords = (row: DraftRow) => `${row.draft.startName} to ${row.draft.endName}`
  const intervalWords = (p: IntervalDraftPreview | undefined) =>
    !p || p.pairedCount + p.skippedCount === 0 ? 'No occurrences' : p.skippedCount > 0 ? plural(p.skippedCount, 'error', 'errors') : countText(p.pairedCount, 'occurrence')
  const pairItems = $derived(d.rows.map((row, i) => ({ key: i, name: pairWords(row), note: intervalWords(d.previews[i]) })))

  // No pair with errors left: the choice goes, so a pair with errors ticked later asks again.
  $effect(() => {
    if (d.faulty.length === 0 && d.policy !== null) d.policy = null
  })

  /** A pair's errors, the first three in words. */
  function errorLines(preview: IntervalDraftPreview): string[] {
    const lines = preview.errors.slice(0, 3).map(error => {
      const where = `${error.participant} on ${error.stimulus} at ${formatSecondsAt(error.timeMs / 1000)}`
      return error.kind === 'double-start'
        ? `${error.startChannel} starts again before it ends, ${where}.`
        : error.kind === 'orphan-end'
          ? `${error.endChannel} ends with no start, ${where}.`
          : `${error.startChannel} starts and never ends, ${where}.`
    })
    const more = preview.skippedCount - lines.length
    return more > 0 ? [...lines, `And ${count(more)} more.`] : lines
  }

  // ── The command, its preview, the steps ───────────────────────────────────

  const command = $derived({ kind: 'create-intervals' as const, drafts: d.included.map(r => ({ ...r.draft })) })
  const preview = $derived.by(() => {
    void ui.version
    return ui.data.preview(command)
  })

  function commit() {
    if (ui.run(command).ok) ui.leaveTask()
  }

  /** Before the first step is answered, the way the data suggests stands in for the steps to come. */
  const way = $derived<PairMethod>(d.method ?? (d.detected ? 'ending' : 'pick'))
  const nameTrouble = $derived(d.making.some(i => d.previews[i]?.nameError !== undefined))
  const noIntervals = $derived(d.picked.length > 0 && d.picked.every(i => (d.previews[i]?.pairedCount ?? 0) === 0))

  const endingsMissing = $derived.by((): string | null => {
    if (!d.startSuffix || !d.endSuffix) return 'Type both endings.'
    if (d.found.length === 0) return 'No names end like this. Try other endings.'
    if (d.picked.length === 0) return 'Tick at least one pair.'
    return noIntervals ? 'The ticked pairs make no occurrences.' : null
  })
  const eventsMissing = $derived.by((): string | null => {
    if (!d.manualStart || !d.manualEnd) return 'Pick both events.'
    if (d.manualStart === d.manualEnd) return 'Pick two different events.'
    const made = d.previews[0]?.madeAs ?? null
    if (made !== null) return `These two events are already made as ${made}.`
    return noIntervals ? 'These two events make no occurrences.' : null
  })

  const steps = $derived.by((): Step[] => [
    { id: 'method', title: 'How to pair the events', answer: d.method ? METHOD_WORDS[d.method] : null, missing: d.method === null ? 'Pick how to pair.' : null, auto: true },
    way === 'ending'
      ? { id: 'endings', title: 'Type the name endings', answer: d.picked.length > 0 ? `${d.startSuffix} and ${d.endSuffix}, ${plural(d.picked.length, 'pair', 'pairs')}` : null, missing: endingsMissing }
      : { id: 'events', title: 'Pick the two events', answer: d.chosen ? pairWords(d.chosen) : null, missing: eventsMissing },
    ...(d.faulty.length > 0
      ? [
          {
            id: 'errors',
            title: 'Pairs with errors',
            answer: d.policy === null ? null : d.policy === 'lenient' ? 'Make their complete pairs' : 'Leave these pairs out',
            missing: d.policy === null ? 'Pick what to do with them.' : null,
            auto: true,
          },
        ]
      : []),
    {
      id: 'names',
      title: 'Name the new events',
      answer: d.making.length > 0 ? andList(d.making.map(i => d.rows[i].draft.name)) : null,
      missing: d.making.length === 0 ? 'Every ticked pair is left out.' : nameTrouble ? 'Give each new event a name no other event has.' : null,
      skip: true,
    },
    { id: 'check', title: 'Check and create', answer: null, missing: null, check: true },
  ])
  const note = $derived(preview.ok ? null : preview.reason)
  const title = 'Pair start and end events'

  const checkGroups = $derived.by((): PaneTableGroup[] => {
    const made = d.included.map(row => {
      const i = d.rows.indexOf(row)
      return { cells: [row.draft.name, count(d.previews[i]?.pairedCount ?? 0)] }
    })
    return made.length > 0 ? [{ rows: made }] : []
  })
</script>

{#snippet body(id: string)}
  {#if id === 'method'}
    <InputRadio
      layout="list"
      ariaLabel="How to pair the events"
      options={[
        {
          value: 'ending',
          label: METHOD_WORDS.ending,
          description: d.detected
            ? `Your events end in ${d.detected.startSuffix} and ${d.detected.endSuffix}: one ending starts the event, the other ends it. Every such pair at once.`
            : 'Names like Video-0 and Video-1: one ending starts the event, the other ends it. Every such pair at once.',
        },
        { value: 'pick', label: METHOD_WORDS.pick, description: 'One pair, whatever the names.' },
      ]}
      value={d.method ?? ''}
      onchange={event => (d.method = event.detail === 'pick' ? 'pick' : 'ending')}
    />
  {:else if id === 'endings'}
    <div class="two">
      <span class="caption" aria-hidden="true">Start ends in</span>
      <span class="caption" aria-hidden="true">End ends in</span>
      <InputText bind:value={d.startSuffix} label="Start ends in" showLabel={false} placeholder="-0" compact oninput={() => d.regenerate()} />
      <InputText bind:value={d.endSuffix} label="End ends in" showLabel={false} placeholder="-1" compact oninput={() => d.regenerate()} />
    </div>
    {#if d.found.length > 0}
      <PickSeveral items={pairItems} picked={d.picked} many="pairs" onchange={next => d.tick(next)} />
    {/if}
    {#if d.unpaired.length > 0}
      <p class="quiet">Without a partner: {d.unpaired.join(', ')}.</p>
    {/if}
  {:else if id === 'events'}
    <div class="two">
      <span class="caption" aria-hidden="true">Start event</span>
      <span class="caption" aria-hidden="true">End event</span>
      <Select compact ariaLabel="Start event" placeholder="Pick" options={channelOptions} value={d.manualStart} onchange={event => d.pickEvents(String(event.detail), d.manualEnd)} />
      <Select compact ariaLabel="End event" placeholder="Pick" options={channelOptions} value={d.manualEnd} onchange={event => d.pickEvents(d.manualStart, String(event.detail))} />
    </div>
    {#if d.chosen && d.previews[0]}
      <p class="quiet">{intervalWords(d.previews[0])}</p>
    {/if}
  {:else if id === 'errors'}
    <p>In these pairs, a start and an end do not always alternate. A start pairs with the first end after it; a second start before that end is dropped.</p>
    {#each d.faulty as i (i)}
      {@const p = d.previews[i]}
      <div class="fault">
        <p class="fault-name">{pairWords(d.rows[i])}<span class="fault-count">{plural(p?.skippedCount ?? 0, 'error', 'errors')}</span></p>
        {#if p}{#each errorLines(p) as line, j (j)}<p class="fault-line">{line}</p>{/each}{/if}
      </div>
    {/each}
    <InputRadio
      layout="list"
      ariaLabel="What to do with pairs with errors"
      options={[
        { value: 'skip', label: 'Leave these pairs out', description: 'No event is made for them.' },
        { value: 'lenient', label: 'Make their complete pairs', description: 'Each start that has its end becomes an occurrence; the rest is skipped.' },
      ]}
      value={d.policy ?? ''}
      onchange={event => (d.policy = event.detail === 'lenient' ? 'lenient' : 'skip')}
    />
  {:else if id === 'names'}
    {#each d.making as i (i)}
      {@const p = d.previews[i]}
      <div class="name">
        <span class="caption">{pairWords(d.rows[i])}</span>
        <InputText value={d.rows[i].draft.name} label="Name for {pairWords(d.rows[i])}" showLabel={false} compact invalid={p?.nameError !== undefined} oninput={event => d.rename(i, String(event.detail))} />
        {#if p?.nameError}<span class="name-error">{p.nameError}</span>{/if}
      </div>
    {/each}
  {/if}
{/snippet}

{#snippet check()}
  <p>Each new event goes on every stimulus where its start and end events are, each with its number of occurrences. The events it is made from stay as imported.</p>
  {#if checkGroups.length > 0}
    <PaneTable label="New events" columns={['New event', 'Occurrences']} groups={checkGroups} />
  {/if}
{/snippet}

<TaskScreen
  {title}
  {steps}
  {note}
  commitLabel="Create"
  canCommit={preview.ok && d.included.length > 0}
  {body}
  {check}
  holds={d.chosen !== null || d.found.some(r => !r.checked) ? 'changes' : null}
  place={task.place}
  guard={ui.guard}
  oncancel={() => ui.cancelTask()}
  oncommit={commit}
/>

<style>
  .quiet {
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
  /* Two fields side by side, each named by the caption above it. */
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2px 8px;
  }
  .caption {
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
  .fault {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 0;
    border-top: 1px solid var(--c-border);
  }
  .fault-name {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    margin: 0;
    font-weight: 500;
  }
  .fault-count {
    flex: none;
    font-size: var(--text-sm);
    font-weight: 400;
    color: var(--c-warning);
  }
  .fault-line {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
  .name {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .name-error {
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-error);
  }
</style>
