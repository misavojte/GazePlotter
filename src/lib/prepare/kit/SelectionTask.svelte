<script lang="ts">
  import { andList, count, plural } from '$lib/data/library/format'
  import { MISSING, NOT_IN_STUDY } from '$lib/data/library/words'
  import { writtenName } from '$lib/data/parts/table'
  import TaskScreen from './TaskScreen.svelte'
  import NameField from './NameField.svelte'
  import PickSeveral from '$lib/shared/components/steps/PickSeveral.svelte'
  import type { PickItem } from '$lib/shared/components/steps/pick'
  import type { Step } from '$lib/shared/components/steps/step'
  import type { SavedSelections, SelectionTask } from './savedSelections.svelte'

  /**
   * The saved-selection tasks of every library (slice 3a), on the kit's
   * task screen: New selection (Name, Pick the items, Check) and Change
   * members (Pick the items, Check). Picking uses the
   * kit's one pick-several step. Names the selection keeps that are not in
   * the study show at the bottom, ticked and greyed; unticking one drops it.
   * Any pick commits, nothing ticked included: an empty selection shows
   * no items in the plots that use it. Nothing changes before the commit,
   * which is one undo step.
   */
  interface Props {
    selections: SavedSelections
    task: SelectionTask
    /** Every item of the library, in list order. */
    items: readonly PickItem<number>[]
    one: string
    many: string
  }

  let { selections, task, items, one, many }: Props = $props()

  // The answers live on the task, so a reopened Prepare finds them as they were.
  const sel = $derived(task.kind === 'new-selection' ? null : selections.find(task.id))
  const picked = $derived(task.picked)
  const before = $derived(new Set(task.kind === 'members' ? task.before : []))
  const absent = $derived(task.kind === 'members' ? task.absent : [])
  const kept = $derived(task.kind === 'members' ? task.kept : [])
  /** The library's items, then the names not in the study (keyed by name), greyed. */
  const pickItems = $derived<PickItem<number | string>[]>([...items, ...absent.map(name => ({ key: name, name, faded: NOT_IN_STUDY }))])
  const pickedKeys = $derived<(number | string)[]>([...picked, ...kept])
  function repick(next: (number | string)[]) {
    task.picked = next.filter(k => typeof k === 'number')
    if (task.kind === 'members') task.kept = next.filter(k => typeof k === 'string')
  }

  const naming = $derived(task.kind === 'new-selection' ? task : null)
  const typed = $derived(writtenName(naming?.name ?? ''))
  const taken = $derived(typed !== '' && selections.nameTaken(typed))
  const nameOf = (key: number) => items.find(i => i.key === key)?.name ?? ''
  /** "3 participants", "No participants". */
  const sized = (n: number) => (n === 0 ? `No ${many}` : plural(n, one, many))
  const SHOWN = 8
  /** "Anna, Ben and 3 more". */
  function namesWord(names: readonly string[]): string {
    return names.length <= SHOWN ? andList(names) : `${names.slice(0, SHOWN).join(', ')} and ${count(names.length - SHOWN)} more`
  }

  const pickTitle = $derived(`Pick the ${many}`)
  /** The name is filled in, so New selection opens at Pick; its step shows the name, with Change. */
  const steps = $derived.by((): Step[] => {
    const check: Step = { id: 'check', title: task.kind === 'new-selection' ? 'Check and create' : 'Check and change', answer: null, missing: null, check: true }
    // A selection may hold nothing: plots that show it show none of the items.
    const pick: Step = { id: 'pick', title: pickTitle, answer: sized(picked.length), missing: null }
    switch (task.kind) {
      case 'new-selection':
        return [{ id: 'name', title: 'Name the selection', answer: typed || null, missing: typed === '' ? MISSING.name : taken ? 'Type a name no other selection has.' : null, skip: true }, pick, check]
      case 'members':
        return [pick, check]
    }
  })

  const added = $derived(picked.filter(k => !before.has(k)).map(nameOf))
  const removed = $derived([...[...before].filter(k => !picked.includes(k)).map(nameOf), ...absent.filter(n => !kept.includes(n))])
  const unchanged = $derived(task.kind === 'members' && added.length === 0 && removed.length === 0)
  const note = $derived(unchanged ? 'Nothing changes: these are its members now.' : null)

  const title = $derived.by(() => {
    switch (task.kind) {
      case 'new-selection':
        return 'New selection'
      case 'members':
        return `Change members of ${sel?.name ?? ''}`
    }
  })
  const commitLabel = $derived(task.kind === 'new-selection' ? 'Create' : 'Change')
  const canCommit = $derived.by(() => {
    switch (task.kind) {
      case 'new-selection':
        return typed !== '' && !taken
      case 'members':
        return sel !== null && !unchanged
    }
  })
  /** Typed or picked work only Cancel throws away. */
  const holds = $derived(task.kind === 'new-selection' ? (typed !== writtenName(task.offered) ? 'name' : picked.length > 0 ? 'picks' : null) : unchanged ? null : 'changes')

  function commit() {
    switch (task.kind) {
      case 'new-selection':
        selections.create(typed, picked)
        return
      case 'members':
        if (sel) selections.setMembers(sel.id, picked, kept)
        return
    }
  }
</script>

{#snippet body(id: string)}
  {#if id === 'name' && naming}
    <NameField value={naming.name} label="Name" mode="task" oninput={v => (naming.name = v)} />
  {:else}
    <PickSeveral items={pickItems} picked={pickedKeys} {many} onchange={repick} />
  {/if}
{/snippet}

{#snippet check()}
  {#if task.kind === 'new-selection'}
    {#if picked.length > 0}
      <p>A new selection named {typed}, with {plural(picked.length, one, many)}: {namesWord(picked.map(nameOf))}.</p>
      <p>Plots can then show only these {many}. Nothing else changes.</p>
    {:else}
      <p>A new selection named {typed}, with no {many}.</p>
      <p>Plots that show it show no {many}. Nothing else changes.</p>
    {/if}
  {:else if task.kind === 'members' && sel}
    {#if added.length > 0}<p>Added to {sel.name}: {namesWord(added)}.</p>{/if}
    {#if removed.length > 0}<p>Taken out of {sel.name}: {namesWord(removed)}.</p>{/if}
    <p>Plots that show {sel.name} then show {picked.length > 0 ? plural(picked.length, one, many) : `no ${many}`}.</p>
  {/if}
{/snippet}

<TaskScreen
  {title}
  {steps}
  {note}
  {commitLabel}
  {canCommit}
  {body}
  {check}
  {holds}
  place={task.place}
  guard={selections.guard}
  oncancel={() => selections.leaveTask()}
  oncommit={commit}
/>

