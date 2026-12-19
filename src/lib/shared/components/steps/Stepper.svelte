<script lang="ts">
  import { tick, type Snippet } from 'svelte'
  import Button, { type CommitVariant } from '../Button.svelte'
  import { reducedMotion, stepOpen, stepClose } from '$lib/shared/motion'
  import type { Step } from './step'
  import type { StepFlow } from './StepFlow.svelte'

  /**
   * The one stepper of the app (Prepare tasks, exports), an M3 vertical
   * stepper. Only the open step takes room: a tonal card with its number
   * and title, its work at the card's full width and, below the work, Next
   * with what is still missing beside it.
   * A done step is one row (number, title, answer, Change) and the whole
   * row is the Change button; a step with a problem shows its reason in
   * place of the answer; a step still to come is one quiet row. Markers are
   * 24 px circles: to come, a ring; open, ink; done, grey with an ink
   * number (never a check or green: green means saved). Only the work
   * folds; rows stay.
   *
   * Next asks for no click it does not need: a step one pick answers
   * (`auto`) moves on by itself when its answer changes, and shows Next
   * only when reopened. Next always opens the following step; a step ahead
   * whose earlier steps are all fine can be opened directly by its row.
   *
   * The actions live in the open card, next to the work they act on: Cancel
   * beside Next on a step, Cancel beside the commit on Check (the one
   * primary button, named for what it does: "Export 3 figures"). Beside them,
   * what the step still lacks, or on Check why the commit is refused.
   */
  interface Props {
    flow: StepFlow
    body: Snippet<[Step]>
    oncancel: () => void
    /** The commit; `variant` danger (red) when it deletes. */
    commit: { label: string; disabled: boolean; note: string | null; run: () => void; variant?: CommitVariant }
  }

  let { flow, body, oncancel, commit }: Props = $props()
  const missingId = `step-missing-${crypto.randomUUID()}`
  const items: Record<string, HTMLElement | null> = {}
  const indexOf = (id: string | null) => flow.steps.findIndex(step => step.id === id)

  // Focus: forward to the newly opened step's title; back (Change) to that step's first control.
  let opened: string | null | undefined = undefined
  $effect(() => {
    const id = flow.open
    const from = opened
    opened = id
    if (from === undefined || from === id) return
    // Done folds everything: focus stays on the row that just folded.
    if (id === null) {
      if (from !== null) void tick().then(() => items[from]?.querySelector<HTMLElement>('.head button, .head')?.focus({ preventScroll: true }))
      return
    }
    const back = indexOf(id) < indexOf(from)
    void tick().then(() => {
      const item = items[id]
      const work = item?.querySelector('.work')
      const control = back ? (work?.querySelector<HTMLElement>('input:not([disabled]), select, textarea') ?? work?.querySelector<HTMLElement>('button, [tabindex="0"]')) : null
      ;(control ?? item?.querySelector<HTMLElement>('.head'))?.focus({ preventScroll: true })
    })
  })

  // A step one pick answers moves on the moment its answer changes (a first pick, or another pick after Change),
  // unless the pick came from the keyboard: arrow keys walk a radio list, so there Next or Enter moves on (WCAG 3.2.2).
  let was: { id: string | null; answer: string | null } = { id: null, answer: null }
  let byKey = false
  $effect(() => {
    const open = flow.current
    const answer = open?.answer ?? null
    const before = was
    was = { id: open?.id ?? null, answer }
    if (before.id !== (open?.id ?? null)) byKey = false
    if (open?.auto && !byKey && before.id === open.id && answer !== before.answer && answer !== null && open.missing === null) flow.next()
  })

  /** The opened step, scrolled into view if the fold pushed it out (smoothly, unless motion is reduced). */
  function reveal(id: string) {
    items[id]?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
  }

  /** Enter in a field of the open step presses Next, except where Enter means something else (Find, typing with an IME). */
  function enter(event: KeyboardEvent) {
    if (event.key !== 'Enter' && event.key !== 'Tab') byKey = true
    if (event.key !== 'Enter' || event.isComposing) return
    const target = event.target
    if (!(target instanceof HTMLInputElement) || target.type === 'search' || target.closest('[data-no-enter]')) return
    const open = flow.current
    if (!open || open.check || open.missing !== null) return
    event.preventDefault()
    flow.next()
  }
</script>

{#snippet marker(index: number)}
  <span class="marker" aria-hidden="true">{index + 1}</span>
{/snippet}

<ol class="stepper">
  {#each flow.steps as step, index (step.id)}
    {const row = $derived(flow.row(step))}
    {const now = $derived(row === 'open')}
    {const why = $derived(step.check ? commit.note : step.auto ? null : step.missing)}
    {const said = $derived(row === 'problem' ? step.missing : row === 'done' ? step.answer : null)}
    <li class={[`step ${row}`, (row === 'done' || row === 'problem') && 'done', now && 'now']} aria-current={now ? 'step' : undefined} bind:this={items[step.id]}>
      {#if row === 'done' || row === 'problem'}
        <h4 class="head" tabindex="-1">
          <button type="button" class="row link" aria-label={said ? `Change ${step.title}, ${said}` : `Change ${step.title}`} onclick={() => flow.change(step.id)}>
            {@render marker(index)}
            <span class="text">
              <span class="title">{step.title}</span>
              {#if said}<span class="answer">{said}</span>{/if}
            </span>
            <span class="change" aria-hidden="true">Change</span>
          </button>
        </h4>
      {:else if row === 'todo' && flow.reachable(step)}
        <!-- A step ahead, everything before it fine: go to it directly, no Next needed. -->
        <h4 class="head" tabindex="-1">
          <button type="button" class="row link" aria-label={`Go to ${step.title}`} onclick={() => flow.change(step.id)}>
            {@render marker(index)}
            <span class="text"><span class="title">{step.title}</span></span>
          </button>
        </h4>
      {:else}
        <h4 class="row head" tabindex="-1">
          {@render marker(index)}
          <span class="text"><span class="title">{step.title}</span></span>
        </h4>
      {/if}
      {#if now}
        <div class="fold" in:stepOpen out:stepClose onintroend={() => reveal(step.id)}>
          <div class="work step-work" role="presentation" onkeydown={enter} onpointerdown={() => (byKey = false)}>
            {@render body(step)}
          </div>
          <div class="next">
            {#if why}<p class="missing" id={missingId}>{why}</p>{/if}
            <span class="cancel" data-cancel><Button variant="secondary" onclick={oncancel}>Cancel</Button></span>
            {#if step.check}
              <!-- The second click of a double click never commits. -->
              <Button variant={commit.variant ?? 'primary'} isDisabled={commit.disabled} describedby={commit.disabled && why ? missingId : undefined} onclick={event => event.detail > 1 || commit.run()}>{commit.label}</Button>
            {:else if !(step.auto && step.missing !== null)}
              <Button variant="secondary" isDisabled={step.missing !== null} describedby={step.missing !== null ? missingId : undefined} onclick={event => event.detail > 1 || flow.next()}>Next</Button>
            {/if}
          </div>
        </div>
      {/if}
    </li>
  {/each}
</ol>

<style>
  /* Rows and the card's head share one geometry: the marker 12 px into the 8 px inset (the library's 20 px text edge), the title after it. */
  /*
   * One geometry for every step, in the card's coordinates: the marker at
   * 12 (centre 24), the title at 44, and everything in the work starts at
   * 44 too: sentences, fields, Find, chips, labels. A list's tick or ring
   * sits centred under the marker (16 to 32), so its labels land on 44.
   * The stepper's own type, so a dialog's larger text never leaks in.
   */
  .stepper {
    --col: 44px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 8px 8px 0;
    list-style: none;
    font-size: var(--text-md);
    line-height: 20px;
    color: var(--c-black);
  }
  .head {
    margin: 0;
    font: inherit;
    border-radius: var(--rounded-md);
  }
  .head:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }
  .row {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    min-height: 36px;
    box-sizing: border-box;
    padding: 0 12px;
    border: 0;
    border-radius: var(--rounded-md);
    background: none;
    font: inherit;
    text-align: left;
    color: inherit;
  }
  .link {
    cursor: pointer;
    isolation: isolate;
  }
  /* M3 state layer on the whole finished row. */
  .link::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--c-black);
    opacity: 0;
    pointer-events: none;
  }
  .link:hover::after {
    opacity: var(--state-hover);
  }
  .link:active::after {
    opacity: var(--state-pressed);
  }
  .link:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }
  .marker {
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    box-sizing: border-box;
    border: 1px solid var(--c-midgrey);
    border-radius: 50%;
    font-size: var(--text-sm);
    line-height: 16px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    color: var(--c-darkgrey);
    background: var(--c-white);
  }
  .now .marker {
    border-color: var(--c-black);
    background: var(--c-black);
    color: var(--c-white);
  }
  .done .marker {
    border-color: var(--c-grey);
    background: var(--c-grey);
    color: var(--c-black);
  }
  .title {
    padding-block: 8px;
    font-size: var(--text-md);
    line-height: 20px;
    font-weight: 500;
    color: var(--c-darkgrey);
  }
  .now .title {
    font-weight: 600;
    color: var(--c-black);
  }
  /* Title and, on a finished step, its answer under it (the M3 stepper's subtitle). */
  .text {
    flex: 1;
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding-block: 6px;
  }
  .text .title {
    padding-block: 2px;
  }
  .done .title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--c-black);
  }
  .answer {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
  /* Change looks like the small outlined button it acts as (the whole row is the target). */
  .problem .answer {
    color: var(--c-error);
  }
  .change {
    flex: none;
    margin-left: auto;
    padding: 3px 10px;
    border: 1px solid var(--c-midgrey);
    border-radius: var(--rounded-md);
    background: var(--c-white);
    font-size: var(--text-sm);
    line-height: 16px;
    font-weight: 500;
    color: var(--c-black);
  }
  .link:hover .change {
    border-color: var(--c-darkgrey);
  }

  /* The open step: no card of its own; the ink marker and the bold title mark it. */
  .step.now {
    margin-block: 2px;
  }
  /*
   * Everything in a step starts on the title's column, lists too: the gutter
   * under the markers stays empty. A list row's hover may hang 8 px into it
   * (kit rows read `--edge` and `--row-inset`), its tick or ring never.
   * The work never styles its own inset, and nothing in it reaches past
   * the step's width.
   */
  .work {
    --edge: 0px;
    min-width: 0;
    overflow-x: clip;
    --row-inset: -8px;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 2px 12px 12px var(--col);
  }
  /* A sentence in a step: the stepper's spacing (the work's gap), no styling of its own needed. Zero specificity, so a class still wins. */
  :global(:where(.step-work) p) {
    margin: 0;
    text-wrap: pretty;
  }
  /* A radio list in a step: the ring on the column, its hover hanging 8 px before it. */
  .work :global(.list-label),
  .work :global(.description) {
    margin-inline: -8px;
  }
  .work :global(.list-label) {
    padding-left: 8px;
  }
  .work :global(.description) {
    padding-left: 32px;
  }
  .work :global(.swatched .description) {
    padding-left: 56px;
  }
  /* Notes in a step read as notes: the stepper's small secondary size, whatever dialog hosts it. */
  .work :global(.help-text) {
    font-size: var(--text-sm);
    line-height: 16px;
  }
  .next {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    padding: 4px 12px 12px var(--col);
  }
  .cancel {
    display: contents;
  }
  .missing {
    flex: 1;
    min-width: 0;
    margin: 0;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
    text-wrap: pretty;
  }
  @media (pointer: coarse) {
    .row {
      min-height: var(--hit-coarse);
    }
  }
</style>
