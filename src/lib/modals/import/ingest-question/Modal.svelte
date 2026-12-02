<script lang="ts">
  import InputRadio from '$lib/shared/components/InputRadio.svelte'
  import InputText from '$lib/shared/components/InputText.svelte'
  import { ModalButtons } from '$lib/modals'
  import { getGazePlotterSession } from '$lib/session'
  import { answerText, readAnswer, type IngestQuestion } from '$lib/data/ingest/kernel/question'

  let { question }: { question: IngestQuestion } = $props()
  const { modalState } = getGazePlotterSession()

  // Preselected only when the question names a safe start.
  let word = $state(question.initial ?? '')
  // Every part present and empty: bound keys must not be sparse.
  let params = $state(
    Object.fromEntries(question.choices.flatMap(c => c.params ?? []).map(p => [p, '']))
  )
  const choice = $derived(question.choices.find(c => c.word === word))
  const answer = $derived(
    readAnswer(question, [word, (choice?.params ?? []).map(p => params[p]).join(';')].join(' '))
  )
</script>

<div class="content">
  <p class="description">{question.text}</p>
  <InputRadio
    ariaLabel={question.title}
    options={question.choices.map(c => ({ value: c.word, label: c.label }))}
    bind:value={word}
  />
  {#each choice?.params ?? [] as param (param)}
    <InputText bind:value={params[param]} label={param[0].toUpperCase() + param.slice(1)} />
  {/each}
</div>

<ModalButtons
  onApply={() => answer && modalState.finish(answerText(answer))}
  applyLabel="Load data"
  applyDisabled={answer === null}
/>

<style>
  .content {
    display: flex;
    flex-direction: column;
    gap: 12px;
    margin-bottom: 32px;
  }

  .description {
    color: var(--c-black);
    font-size: var(--text-lg);
    line-height: var(--leading-normal);
    text-wrap: pretty;
  }
</style>
