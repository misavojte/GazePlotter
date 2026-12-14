<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { ModalButtons } from '$lib/modals'
  import { getGazePlotterSession } from '$lib/session'
  import type { AddEventsChoice } from './definition'

  export interface Props {
    /** "3 event files: 2 match loaded stimuli, 1 does not (extra.csv)." */
    summary: string
    /** False when no file can land on a loaded stimulus. */
    canAdd: boolean
  }

  const { summary, canAdd }: Props = $props()
  const { modalState } = getGazePlotterSession()
  let root: HTMLElement | undefined = $state()

  const choose = (choice: AddEventsChoice) => modalState.finish(choice)

  // The primary action takes focus, so Enter adds; when it is disabled, the
  // next button does. (The shell focuses the dialog only if nothing inside
  // took focus first.)
  onMount(() => {
    void tick().then(() => {
      root?.querySelector<HTMLButtonElement>('.modal-buttons button:not(:disabled)')?.focus()
    })
  })
</script>

<div bind:this={root}>
  <div class="content">
    <p class="description">{summary}</p>
    <p class="hint">
      Add keeps everything else as it is: AOI names, plots, selections, joins
      and metrics. Open as a new dataset replaces the loaded data with the
      events alone.
    </p>
  </div>

  <ModalButtons
    buttons={[
      {
        label: 'Add to loaded data',
        onclick: () => choose('add'),
        variant: 'primary',
        isDisabled: !canAdd,
      },
      { label: 'Open as a new dataset', onclick: () => choose('new') },
      { label: 'Cancel', onclick: () => modalState.close() },
    ]}
  />
</div>

<style>
  .content {
    max-width: 560px;
  }

  .description {
    margin: 0 0 12px;
    color: var(--c-black);
    font-size: var(--text-lg);
    line-height: var(--leading-normal);
    text-wrap: pretty;
  }

  .hint {
    margin: 0;
    color: var(--c-darkgrey);
    line-height: var(--leading-normal);
    text-wrap: pretty;
  }
</style>
