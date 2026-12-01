<script lang="ts">
  /**
   * A choice between two or three short, fixed options, all visible at once:
   * one click instead of a menu's two, and nothing to remember. Which enums
   * render as this instead of a Select is one rule (`segmentable`).
   *
   * ARIA radio group: the group is one Tab stop (roving tabindex), the arrow
   * keys move and select. Mixed (bulk edit): nothing is chosen, and Tab lands on
   * the first option.
   */
  import { untrack } from 'svelte'
  import InputScaffold from './InputScaffold.svelte'
  import type { SelectOption } from './select'

  interface Props {
    options: readonly SelectOption[]
    value: string
    label: string
    mixed?: boolean
    /** False when it shares a row whose label is already shown. */
    showLabel?: boolean
    onchange?: (event: CustomEvent<string>) => void
  }

  let { options, value, label, mixed = false, showLabel = true, onchange = () => {} }: Props = $props()

  const labelId = untrack(() => `segmented-${crypto.randomUUID()}`)
  let group = $state<HTMLDivElement | null>(null)

  const current = $derived(mixed ? '' : value)
  const tabStop = $derived(options.some(o => o.value === current) ? current : options[0]?.value)

  function pick(next: string) {
    if (next === current) return
    onchange(new CustomEvent('change', { detail: next }))
  }

  function onkeydown(event: KeyboardEvent, index: number) {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    const next = options[(index + step + options.length) % options.length]
    pick(next.value)
    group?.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus()
  }
</script>

<InputScaffold {label} id={labelId} compact {showLabel}>
  <div class="track" role="radiogroup" aria-label={label} bind:this={group} id={labelId}>
    {#each options as option, i (option.value)}
      <button
        type="button"
        role="radio"
        aria-checked={option.value === current}
        tabindex={option.value === tabStop ? 0 : -1}
        title={option.detail}
        data-value={option.value}
        onclick={() => pick(option.value)}
        onkeydown={e => onkeydown(e, i)}
      >{option.label}</button>
    {/each}
  </div>
</InputScaffold>

<style>
  .track {
    display: flex;
    gap: 2px;
    height: 28px;
    padding: 2px;
    box-sizing: border-box;
    border-radius: var(--rounded-field);
    background: var(--c-well);
    box-shadow: inset 0 0 0 1px var(--c-well-edge);
    min-width: 0;
  }

  /* Inner radius 4 = track radius 6 minus its 2px padding, so the corners nest. */
  button {
    position: relative;
    flex: 1 1 0;
    min-width: 0;
    height: 24px;
    padding: 0 4px;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--c-darkgrey);
    font: inherit;
    font-size: var(--text-sm);
    font-family: var(--font-small);
    line-height: 16px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
    transition: color var(--transition-fast) var(--ease-standard);
  }

  button::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--c-black);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--transition-fast) var(--ease-standard);
  }

  button:hover {
    color: var(--c-black);
  }

  button:hover::after {
    opacity: var(--state-hover);
  }

  button:active::after {
    opacity: var(--state-pressed);
  }

  /* Chosen: lifted, not outlined; the same weight as the others, so the text
     never shifts. It takes no state layer: it is already the answer. */
  button[aria-checked='true'] {
    background: var(--c-white);
    color: var(--c-black);
    box-shadow:
      0 0 0 1px var(--c-well-edge),
      0 1px 3px color-mix(in srgb, var(--c-black) 12%, transparent);
  }

  button[aria-checked='true']::after {
    display: none;
  }

  button:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }

  @media (prefers-reduced-motion: reduce) {
    button,
    button::after {
      transition: none;
    }
  }
</style>
