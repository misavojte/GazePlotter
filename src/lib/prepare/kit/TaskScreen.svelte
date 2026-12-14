<script lang="ts">
  import { onMount, untrack, type Snippet } from 'svelte'
  import { useTooltipAction } from '$lib/tooltip'
  import Button, { type CommitVariant } from '$lib/shared/components/Button.svelte'
  import PaneDivider from '$lib/workspace/pane/PaneDivider.svelte'
  import { setPaneRowLayout } from '$lib/shared/components/paneRow'
  import Screen from './Screen.svelte'
  import Stepper from '$lib/shared/components/steps/Stepper.svelte'
  import { StepFlow, type StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'
  import Foot from './Foot.svelte'
  import type { TaskGuard } from './taskGuard'
  import type { Step } from '$lib/shared/components/steps/step'
  import { UNDO_LINE } from '$lib/data/library/words'

  /**
   * A task screen (3.12), the frame of every edit in every library: the
   * mode header, the numbered steps ending in Check (or, on a direct task,
   * the work itself; Next sits in the open step), and the fixed footer with
   * Cancel beside the one commit. A task is a mode, not a place: its header, in the look of
   * every header, names the task and its status and holds no way out (no
   * back, no X), so the only ways out are the two the footer
   * spells out, Cancel (nothing changed) and the commit that names its
   * result. A back arrow or an X there would leave unsure whether the work
   * is kept. Next moves on only when the open step has its answer;
   * until then the step says what is missing beside it. On Check the footer note says what
   * the commit does, or why it cannot. Nothing changes before the commit,
   * except in a task whose steps make changes as they go (drawing an
   * outline): its Cancel takes them back (LibraryUi.cancelTask).
   * Made for people who fear breaking something: the steps are numbered,
   * the Check says in plain words what will change and always ends "You
   * can undo this afterwards."; only a removal's commit is red. While the
   * task holds typed or picked work, Esc focuses Cancel (`guard`).
   */
  interface Props {
    /** The mode header's title: "Join Anna". */
    title: string
    /** Beside the title, quiet: what the task holds so far ("2 moved"). */
    status?: string | null
    /** The steps, each saying what it holds and what it still lacks; the last is Check. Empty on a direct task: the body is the work, the commit follows it. */
    steps: readonly Step[]
    /** On Check: what the commit does, or why it is refused. */
    note?: string | null
    commitLabel: string
    /** Danger (red) when the commit deletes. */
    commitVariant?: CommitVariant
    canCommit: boolean
    /** A step's work before Check, by the step's id; on a direct task the whole work (id "work"). */
    body?: Snippet<[string]>
    /** The Check step (unused on a direct task). */
    check?: Snippet
    /** Lines above the steps: what the task works on now. */
    now?: Snippet
    /** Where the steps stand, kept on the task: a reopened Prepare shows the step that was open. */
    place: StepPlace
    /** A step opened (null: none). */
    onopen?: (id: string | null) => void
    oncancel: () => void
    oncommit: () => void
    /** What the task holds that only Cancel discards, in a word ("picks"); null: Esc leaves. */
    holds?: string | null
    /** The library's Esc guard, told what this screen holds and where its Cancel is. */
    guard?: TaskGuard | null
  }

  let {
    title,
    status = null,
    steps,
    note = null,
    commitLabel,
    commitVariant = 'primary',
    canCommit,
    body,
    check,
    now,
    place,
    onopen,
    oncancel,
    oncommit,
    holds = null,
    guard = null,
  }: Props = $props()
  const tooltipAction = useTooltipAction()
  setPaneRowLayout()
  const noteId = `task-note-${crypto.randomUUID()}`
  const direct = $derived(steps.length === 0)
  const flow = new StepFlow(
    () => steps,
    step => onopen?.(step?.id ?? null),
    untrack(() => place)
  )
  untrack(() => onopen?.(flow.open))
  /** Numbered steps carry Cancel and the commit in the open card; a direct or one-step task keeps the footer. */
  const stepped = $derived(steps.length > 1)
  const atCheck = $derived(direct || steps.length === 1 || flow.current?.check === true)
  let heading = $state<HTMLElement | null>(null)

  // The task opens: focus goes to its title, unless focus already sits on a control that stayed.
  onMount(() => {
    if (document.activeElement === document.body || document.activeElement === null) heading?.focus({ preventScroll: true })
  })

  let root = $state<HTMLElement | null>(null)
  $effect(() =>
    guard?.attach(
      () => holds,
      () => root?.querySelector<HTMLElement>('[data-cancel] button, .foot button')?.focus()
    )
  )

</script>

{#snippet head()}
  <div class="mode">
    <h2 class="title" tabindex="-1" use:tooltipAction={{ content: title, whenClipped: true }} bind:this={heading}>{title}</h2>
    {#if status}<span class="status" aria-live="polite">{status}</span>{/if}
  </div>
{/snippet}

{#snippet checkBody()}
  {@render check?.()}
  <p>{UNDO_LINE}</p>
{/snippet}

{#snippet stepBody(step: Step)}
  {#if step.check}
    {@render checkBody()}
  {:else}
    {@render body?.(step.id)}
  {/if}
{/snippet}

{#snippet foot()}
  <Foot note={atCheck ? note : null} {noteId}>
    <Button variant="secondary" onclick={oncancel}>Cancel</Button>
    {#if atCheck}
      <!-- The second click of a double click never commits. -->
      <Button variant={commitVariant} isDisabled={!canCommit || !flow.canFinish} describedby={!canCommit && note ? noteId : undefined} onclick={event => event.detail > 1 || oncommit()}>{commitLabel}</Button>
    {/if}
  </Foot>
{/snippet}

<div class="task" bind:this={root}>
<Screen current={title} {head} foot={stepped ? undefined : foot}>
  {#if now}
    <div class="now">{@render now()}</div>
    <PaneDivider />
  {/if}
  {#if direct}
    <div class="direct">{@render body?.('work')}</div>
  {:else if steps.length === 1}
    <div class="single step-work">{@render checkBody()}</div>
  {:else}
    <Stepper {flow} body={stepBody} {oncancel} commit={{ label: commitLabel, disabled: !canCommit || !flow.canFinish, note, run: oncommit, variant: commitVariant }} />
  {/if}
</Screen>
</div>

<style>
  .task {
    display: contents;
  }
  /* The task's name and its quiet status, nothing to leave by. */
  .mode {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
  }
  .status {
    flex: none;
    font-size: var(--text-sm);
    font-weight: 400;
    color: var(--c-darkgrey);
    font-variant-numeric: tabular-nums;
  }
  .now {
    padding: 14px var(--edge) 8px;
  }
  .title {
    min-width: 0;
    margin: 0;
    font-size: var(--text-xl);
    line-height: 20px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* Focus lands on the title only so the task is announced; it is not a control, so no ring. */
  .title:focus {
    outline: none;
  }
  .direct {
    display: flex;
    flex-direction: column;
    min-height: 0;
  }
  .single {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 8px var(--edge);
    font-size: var(--text-md);
    line-height: 20px;
  }
</style>
