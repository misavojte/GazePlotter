<script lang="ts">
  import { untrack } from 'svelte'
  import { useTooltipAction } from '$lib/tooltip'
  import Pencil from 'lucide-svelte/icons/pencil'
  import InputText from '$lib/shared/components/InputText.svelte'
  import { confirm } from '$lib/shared/motion'
  import { writtenName } from '$lib/data/parts/table'
  import ColourTile from './ColourTile.svelte'

  /**
   * The one name pattern (3.3), on pages and in tasks, as a pane row (the
   * pane's compact text field). On a page Enter commits and leaves the
   * field, so the next Cmd+Z reaches the history (a focused field keeps it
   * for its typing); leaving the field commits too; Esc restores the saved
   * name and leaves. A taken name is refused by the caller (a warning
   * toast): on Enter the typed text stays, selected and marked invalid, and
   * the field keeps focus; on leaving it reverts. In a task the value is held until
   * Next, and Enter presses Next (the task screen's key). The commit confirm
   * plays on the field box. On a page (`title`) the
   * name is the page's title: large, editable in place, with a pencil that
   * says so (always visible, so it works on touch), in a full outline the
   * height of the colour tile beside it; the label stays for screen
   * readers only.
   */
  interface Props {
    value: string
    label: string
    /** page: commits on Enter and blur; task: holds the typed name (`oninput`). */
    mode?: 'page' | 'task'
    /** Page: whether the typed name was taken up; false with `keep` leaves the typed text (a refused name on Enter). */
    oncommit?: (name: string, via: 'enter' | 'blur') => 'done' | 'keep' | 'revert'
    oninput?: (name: string) => void
    /** The confirm stamp of this field (ui.confirmFor). */
    stamp?: number | null
    /** The name cannot change here (Fixation); the field shows it, greyed. */
    disabled?: boolean
    /** The page's title: large, in place, with a pencil. */
    title?: boolean
    /** Title only: the item's colour, a tile beside the name. */
    colour?: { color: string; swatches: readonly { color: string }[]; oncommit: (color: string) => void; onpreview?: (color: string | null) => void; stamp?: number | null } | null
  }

  let { value, label, mode = 'page', oncommit, oninput, stamp = null, disabled = false, title = false, colour = null }: Props = $props()
  const tooltipAction = useTooltipAction()
  let text = $state(untrack(() => value))
  let invalid = $state(false)
  let root = $state<HTMLDivElement | null>(null)

  $effect(() => {
    text = value
    invalid = false
  })

  /** Enter or Esc leaves the field after its own commit or revert: the blur that follows commits nothing more. */
  let leaving = false

  function leave() {
    leaving = true
    root?.querySelector('input')?.blur()
    leaving = false
  }

  function blurred() {
    if (!leaving) commit('blur')
  }

  function commit(via: 'enter' | 'blur') {
    if (mode === 'task') return
    const name = writtenName(text)
    if (!name || name === value) {
      text = value
      invalid = false
      return
    }
    const result = oncommit?.(name, via) ?? 'revert'
    if (result === 'keep' && via === 'enter') {
      invalid = true
      root?.querySelector('input')?.select()
      return
    }
    invalid = false
    if (result !== 'done') text = value
  }

  function key(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault()
      commit('enter')
      if (mode === 'page' && !invalid) leave()
    } else if (event.key === 'Escape' && mode === 'page') {
      event.stopPropagation()
      event.preventDefault()
      text = value
      invalid = false
      leave()
    }
  }
</script>

{#if title}
  <div class="title-row">
  {#if colour}<ColourTile color={colour.color} swatches={colour.swatches} oncommit={colour.oncommit} onpreview={colour.onpreview} stamp={colour.stamp ?? null} />{/if}
  <div bind:this={root} class="hero" class:locked={disabled} role="presentation" onkeydown={key} onfocusout={blurred} use:confirm={stamp}>
    <input bind:value={text} aria-label={label} use:tooltipAction={{ content: 'Rename', position: 'bottom', disabled }} {disabled} aria-invalid={invalid ? 'true' : undefined} spellcheck="false" />
    {#if !disabled}<Pencil size={15} strokeWidth={1.75} aria-hidden="true" />{/if}
  </div>
  </div>
{:else}
<div bind:this={root} class="name" role="presentation" onkeydown={key} onfocusout={blurred}>
  <div class="box" use:confirm={stamp}>
    <!-- In a task the step's title names the field ("Name the AOI"), so its label is for screen readers only. -->
    <InputText bind:value={text} {label} showLabel={mode !== 'task'} compact {disabled} {invalid} oninput={event => mode === 'task' && oninput?.(String(event.detail))} />
  </div>
</div>
{/if}

<style>
  /* The colour tile and the name, side by side, one height. */
  .title-row {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  /* The page's title, editable in place: a full outline like the colour tile beside it, darker on hover, blue while typing. */
  .hero {
    flex: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    box-sizing: border-box;
    min-width: 0;
    height: 36px;
    padding: 0 10px;
    border: 1px solid var(--c-border-overlay);
    border-radius: var(--rounded-md);
    color: var(--c-darkgrey);
    cursor: text;
  }
  .hero:hover:not(.locked) {
    border-color: var(--c-well-edge-strong);
  }
  .hero:focus-within {
    border-color: var(--c-info);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--c-info) 15%, transparent);
  }
  .hero.locked {
    border-color: transparent;
    padding-left: 0;
    cursor: default;
  }
  .hero input {
    flex: 1;
    min-width: 0;
    height: 34px;
    margin: 0;
    padding: 0;
    border: 0;
    outline: none;
    background: transparent;
    font: inherit;
    font-size: 18px;
    font-weight: 650;
    color: var(--c-black);
  }
  .hero input[aria-invalid='true'] {
    color: var(--c-error);
  }
  .hero :global(svg) {
    flex: none;
  }
  .name {
    min-width: 0;
  }
  .box {
    border-radius: var(--rounded);
  }
  .name :global(input) {
    width: 100%;
    min-width: 0;
  }
</style>
