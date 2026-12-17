<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import { count, plural } from '$lib/data/library/format'
  import InputCheck from '$lib/shared/components/InputCheck.svelte'
  import InputRadio from '$lib/shared/components/InputRadio.svelte'
  import Select from '$lib/shared/components/Select.svelte'
  import { outlinedBy, targetLabel } from '$lib/session/screenFileCheck'
  import TaskScreen from './kit/TaskScreen.svelte'
  import type { StimulusLibraryUi } from './colouredLibraryUi'
  import { attachFiles, type AttachTask } from './attachTask.svelte'

  /**
   * Attach several files, the Stimuli library's own task: how many came
   * and the rule that places them, then only the choices the files need:
   * a screen for each file whose name places it nowhere, close names read
   * as their participants, and outlines already on a screen kept or
   * replaced. The right side shows where every file goes (AttachFigure).
   * The commit reads the files and attaches them as one undo step
   * (`attachFiles`).
   */
  interface Props {
    ui: StimulusLibraryUi
    task: AttachTask
  }

  let { ui, task }: Props = $props()
  const { engine, ingest } = getGazePlotterSession()

  const plan = $derived(task.plan)
  const files = $derived(plan.read.length + plan.unreadable.length)
  const going = $derived(task.targets.filter(t => t !== null).length)
  /** All for one stimulus (dropped on its tile, added on its page): its name. */
  const only = $derived(plan.only === null ? null : (ui.item(plan.only)?.name ?? ''))
  /** Some file goes to a participant's own screen, or may. */
  const own = $derived(plan.matches.some(m => typeof (m.target ?? m.options[0] ?? null)?.participant === 'number'))
  /** Files that need a screen picked: those with somewhere to go, but no close name. */
  const asked = $derived(plan.matches.flatMap((m, i) => (m.target === null && m.look?.why !== 'near' && m.options.length > 0 ? [i] : [])))
  const near = $derived(plan.matches.filter(m => m.look?.why === 'near').length)
  const outlined = $derived.by(() => {
    void ui.version
    const meta = engine.metadata
    const cells = engine.cells
    return meta && cells ? outlinedBy(meta, cells, plan, task.targets) : 0
  })
  const optionsOf = (i: number) => {
    const meta = engine.metadata
    return [{ value: '', label: 'Leave out' }, ...plan.matches[i].options.map((t, k) => ({ value: String(k), label: meta ? targetLabel(meta, t) : '' }))]
  }
  function pick(i: number, value: string) {
    const next = new Map(task.picks)
    if (value === '') next.delete(i)
    else next.set(i, Number(value))
    task.picks = next
  }
</script>

{#snippet body()}
  <div class="work">
    <p>{plural(files, 'file', 'files')} {task.came}.</p>
    <p class="rule">
      {#if only !== null}
        Every file goes to {only}.{own ? " One that names a participant goes to that participant's own screen." : ''}
      {:else}
        A file goes to the stimulus with the same name, with or without its ending (.png, .mp4).{own ? " One that also names a participant goes to that participant's own screen." : ''}
      {/if}
    </p>
    {#if near > 0}
      <InputCheck label={near === 1 ? 'Read the close name as that participant' : `Read the ${count(near)} close names as those participants`} checked={task.near} onchange={() => (task.near = !task.near)} />
    {/if}
    {#if outlined > 0}
      <InputRadio
        layout="list"
        legend={outlined === 1 ? 'One screen already has outlines of AOIs these files bring' : `${count(outlined)} screens already have outlines of AOIs these files bring`}
        options={[
          { value: 'keep', label: 'Keep the outlines there' },
          { value: 'replace', label: "Replace them with the files' outlines" },
        ]}
        value={task.keep ? 'keep' : 'replace'}
        onchange={event => (task.keep = event.detail === 'keep')}
      />
    {/if}
    {#if asked.length > 0}
      <div class="asked">
        <p class="rule">{asked.length === 1 ? 'Its name places this file nowhere. Pick its screen, or leave it out.' : 'Their names place these files nowhere. Pick a screen for each, or leave it out.'}</p>
        {#each asked as i (i)}
          <Select compact label={plan.read[i].name} options={optionsOf(i)} value={String(task.picks.get(i) ?? '')} onchange={event => pick(i, String(event.detail))} />
        {/each}
      </div>
    {/if}
  </div>
{/snippet}

<TaskScreen
  title="Attach pictures and videos"
  status={task.reading ? 'Reading the files' : null}
  steps={[]}
  note={going === 0 ? 'No file has a screen to go to.' : null}
  commitLabel="Attach {count(going)}"
  canCommit={going > 0 && !task.reading}
  {body}
  place={task.place}
  guard={ui.guard}
  oncancel={() => ui.cancelTask()}
  oncommit={() => void attachFiles(ui, task, ingest)}
/>

<style>
  .work {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 12px var(--edge) 16px;
    font-size: var(--text-md);
    line-height: 19px;
    color: var(--c-black);
  }
  .work p {
    margin: 0;
  }
  .rule {
    color: var(--c-darkgrey);
  }
  .asked {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
</style>
