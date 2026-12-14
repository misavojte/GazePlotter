<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import { getParticipant, getStimuli } from '$lib/data/engine'
  import { andList, count, plural } from '$lib/data/library/format'
  import { nameKey } from '$lib/data/parts/table'
  import TaskScreen from './kit/TaskScreen.svelte'
  import PickSeveral from '$lib/shared/components/steps/PickSeveral.svelte'
  import type { PickItem } from '$lib/shared/components/steps/pick'
  import type { Step } from '$lib/shared/components/steps/step'
  import type { EventLibraryUi } from './colouredLibraryUi'
  import { recordingKey, type EventDeleteTask } from './eventDelete.svelte'

  /**
   * Delete an imported channel, the Events library's own task: the
   * recordings it is on, every one ticked, then Check. Its occurrences go
   * from the recordings ticked; on all of them the channel goes from the
   * list too. One undoable step, like an import: the imported files are
   * never changed, and a later import of the channel counts again.
   */
  interface Props {
    ui: EventLibraryUi
    task: EventDeleteTask
  }

  let { ui, task }: Props = $props()
  const { engine } = getGazePlotterSession()

  const recordings = $derived.by(() => {
    void ui.version
    return ui.data.importedRecordings(task.id)
  })
  const stimulusNames = $derived.by(() => {
    void ui.version
    return new Map(getStimuli(engine).map(s => [s.id, s.name]))
  })
  const items = $derived(
    recordings.map((r): PickItem<string> => ({
      key: recordingKey(r),
      name: `${getParticipant(engine, r.participant).name} on ${stimulusNames.get(r.stimulus) ?? ''}`,
      note: plural(r.occurrences, 'occurrence', 'occurrences'),
    }))
  )
  const picked = $derived(new Set(task.picked))
  const chosen = $derived(recordings.filter(r => picked.has(recordingKey(r))))
  const everywhere = $derived(chosen.length === recordings.length)
  const occurrences = $derived(chosen.reduce((n, r) => n + r.occurrences, 0))

  /** The interval channels made from this one: they are made again without what goes. */
  const madeFromIt = $derived.by(() => {
    void ui.version
    const meta = engine.metadata
    if (!meta) return []
    const key = nameKey(task.name)
    const names: string[] = []
    for (const [part, recipe] of meta.intervalRecipes) {
      if (nameKey(recipe.start) !== key && nameKey(recipe.end) !== key) continue
      const item = meta.channels.partItem[part]
      if (meta.channels.isItem(item)) names.push(meta.channels.itemName[item])
    }
    return names
  })

  const command = $derived({ kind: 'delete-imported' as const, id: task.id, name: task.name, recordings: chosen.map(r => ({ stimulus: r.stimulus, participant: r.participant })) })
  const preview = $derived.by(() => {
    void ui.version
    return ui.data.preview(command)
  })

  function commit() {
    if (ui.run(command).ok) ui.leaveTask()
  }

  const steps = $derived.by((): Step[] => [
    ...(recordings.length > 0
      ? [
          {
            id: 'recordings',
            title: 'Pick the recordings',
            answer: chosen.length === 0 ? null : everywhere ? `All ${plural(recordings.length, 'recording', 'recordings')}` : `${count(chosen.length)} of ${plural(recordings.length, 'recording', 'recordings')}`,
            missing: chosen.length === 0 ? 'Tick at least one recording.' : null,
            skip: true,
          },
        ]
      : []),
    { id: 'check', title: 'Check and delete', answer: null, missing: null, check: true },
  ])
  const note = $derived(preview.ok ? null : preview.reason)
</script>

{#snippet body(id: string)}
  {#if id === 'recordings'}
    <PickSeveral {items} picked={task.picked} many="recordings" onchange={next => (task.picked = next)} />
  {/if}
{/snippet}

{#snippet check()}
  {#if recordings.length === 0}
    <p>{task.name} has no occurrences. It goes from the list of channels.</p>
  {:else if everywhere}
    <p>{task.name} goes from the list of channels, with its {plural(occurrences, 'occurrence', 'occurrences')} on {plural(chosen.length, 'recording', 'recordings')}.</p>
  {:else}
    <p>{plural(occurrences, 'occurrence', 'occurrences')} of {task.name} {occurrences === 1 ? 'goes' : 'go'} from {plural(chosen.length, 'recording', 'recordings')}. It stays on the other {count(recordings.length - chosen.length)}.</p>
  {/if}
  {#if madeFromIt.length > 0}
    <p>{andList(madeFromIt)} {madeFromIt.length === 1 ? 'is' : 'are'} made again without them.</p>
  {/if}
{/snippet}

<TaskScreen
  title="Delete {task.name}"
  {steps}
  {note}
  commitLabel="Delete"
  commitVariant="danger"
  canCommit={preview.ok}
  {body}
  {check}
  holds={everywhere ? null : 'picks'}
  place={task.place}
  guard={ui.guard}
  oncancel={() => ui.cancelTask()}
  oncommit={commit}
/>
