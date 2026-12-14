<script lang="ts">
  import Select from '$lib/shared/components/Select.svelte'
  import InputCheck from '$lib/shared/components/InputCheck.svelte'
  import { HelpText, ModalButtons } from '$lib/modals'
  import { getGazePlotterSession } from '$lib/session'
  import type { SelectOption } from '$lib/shared/components'
  import FileRows from '../shared/FileRows.svelte'
  import type { CheckedFiles } from './definition'

  export interface Props {
    /** The files matched by name, one group per stimulus: its line and each file with where it goes. */
    matched: { line: string; note: string | null; pairs: string[] }[]
    /** The files that need a look: why, and the screens they may go to (none: it cannot be used). */
    rows: { name: string; why: string; options: string[] }[]
    /** The files whose names are close to one participant's: each with that participant ("App P5.mp4 as P05"). One choice reads them all. */
    near: string[]
    /** How many screens already have outlines of AOIs the files bring; 0 asks nothing. */
    outlined: number
  }

  const props: Props = $props()
  // Modal props are fixed for the lifetime of one open.
  // svelte-ignore state_referenced_locally
  const { matched, rows, near, outlined } = props
  const { modalState } = getGazePlotterSession()

  const OUT = 'out'
  // Nothing is applied that a person did not pick: every row starts left out, and close names are not read as anyone.
  let picks = $state<string[]>(rows.map(() => OUT))
  let readNear = $state(false)
  let keep = $state('keep')

  const optionsOf = (row: number): SelectOption[] => [{ label: 'Leave out', value: OUT }, ...rows[row].options.map((label, i) => ({ label, value: String(i) }))]
  const keepOptions: SelectOption[] = [
    { label: 'Keep the outlines there', value: 'keep' },
    { label: "Replace them with the files' outlines", value: 'replace' },
  ]

  const finish = () => modalState.finish({ picks: picks.map(p => (p === OUT ? null : Number(p))), near: readNear, keep: keep === 'keep' } satisfies CheckedFiles)
</script>

{#if matched.length > 0}
  <div class="block">
    <p class="lead">Matched by name. Check each pair before adding.</p>
    {#each matched as group}
      <details open>
        <summary>{group.line}</summary>
        <ul>
          {#each group.pairs as pair}<li>{pair}</li>{/each}
        </ul>
      </details>
      {#if group.note}<HelpText tone="alert">{group.note}</HelpText>{/if}
    {/each}
  </div>
{/if}

{#if near.length > 0}
  <div class="block">
    <p class="lead">{near.length === 1 ? 'One file name is' : `${near.length} file names are`} close to a participant's name.</p>
    <details>
      <summary>{near.length === 1 ? near[0] : 'Show them'}</summary>
      <ul>
        {#each near as line}<li>{line}</li>{/each}
      </ul>
    </details>
    <InputCheck label={near.length === 1 ? 'Read it as that participant' : 'Read them as those participants'} bind:checked={readNear} />
  </div>
{/if}

{#if rows.length > 0}
  <FileRows description={rows.length === 1 ? 'This file needs a look.' : 'These files need a look.'} fileNames={rows.map(r => r.name)} skipped={i => picks[i] === OUT}>
    {#snippet choices(i)}
      <p class="why">{rows[i].why}</p>
      {#if rows[i].options.length > 0}
        <Select label="Screen" options={optionsOf(i)} bind:value={picks[i]} />
      {/if}
    {/snippet}
  </FileRows>
{/if}

{#if outlined > 0}
  <div class="block">
    <p class="lead">{outlined === 1 ? 'One screen already has' : `${outlined} screens already have`} outlines of AOIs these files bring.</p>
    <Select label="Outlines already there" options={keepOptions} bind:value={keep} />
  </div>
{/if}

<ModalButtons onApply={finish} applyLabel="Add files" />

<style>
  .block {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 20px;
  }

  summary {
    width: fit-content;
    max-width: 100%;
    overflow-wrap: anywhere;
    color: var(--c-darkgrey);
    cursor: pointer;

    &:hover {
      color: var(--c-black);
    }
  }

  .lead {
    margin: 0 0 8px;
    color: var(--c-black);
    font-size: var(--text-lg);
    line-height: var(--leading-normal);
  }

  ul {
    margin: 4px 0 0;
    padding-left: 20px;
    color: var(--c-darkgrey);
    line-height: var(--leading-normal);
  }

  /* Dozens of pairs scroll in their own box, so Add files stays in view. */
  details ul {
    max-height: 12lh;
    overflow-y: auto;
    /* Clear of an overlay scrollbar's thumb. */
    padding-right: 12px;
  }

  .why {
    margin: 0;
    color: var(--c-darkgrey);
    line-height: var(--leading-normal);
  }
</style>
