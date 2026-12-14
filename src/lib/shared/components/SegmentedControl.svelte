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
  import { useTooltipAction } from '$lib/tooltip'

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

  const tooltipAction = useTooltipAction()
  /** An option's tooltip: why it is unavailable, else what it means. */
  const hint = (option: SelectOption) => (option.disabled ? (option.disabledReason ?? option.detail) : option.detail) ?? ''

  const labelId = untrack(() => `segmented-${crypto.randomUUID()}`)
  let group = $state<HTMLDivElement | null>(null)

  const current = $derived(mixed ? '' : value)
  const tabStop = $derived(
    options.some(o => o.value === current) ? current : options.find(o => !o.disabled)?.value
  )

  const chosenIndex = $derived(options.findIndex(o => o.value === current))

  function pick(next: string) {
    if (next === current) return
    onchange(new CustomEvent('change', { detail: next }))
  }

  // An unavailable option is skipped by the arrows; its reason is its tooltip.
  function onkeydown(event: KeyboardEvent, index: number) {
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 0
    if (!step) return
    event.preventDefault()
    for (let k = 1; k < options.length; k++) {
      const next = options[(index + step * k + options.length * k) % options.length]
      if (next.disabled) continue
      pick(next.value)
      group?.querySelector<HTMLButtonElement>(`[data-value="${CSS.escape(next.value)}"]`)?.focus()
      return
    }
  }
</script>

<InputScaffold {label} id={labelId} compact {showLabel}>
  <div
    class="track"
    role="radiogroup"
    aria-label={label}
    bind:this={group}
    id={labelId}
    style:--count={options.length}
    style:--at={chosenIndex}
    class:none={chosenIndex < 0}
  >
    <!-- The chosen segment's lift: one thumb that slides to the pick. -->
    <span class="thumb" aria-hidden="true"></span>
    {#each options as option, i (option.value)}
      <button
        type="button"
        role="radio"
        aria-checked={option.value === current}
        tabindex={option.value === tabStop ? 0 : -1}
        use:tooltipAction={{ content: hint(option), disabled: !hint(option) }}
        disabled={option.disabled}
        data-value={option.value}
        onclick={() => pick(option.value)}
        onkeydown={e => onkeydown(e, i)}
      >{option.label}</button>
    {/each}
  </div>
</InputScaffold>

<style>
  .track {
    position: relative;
    display: flex;
    gap: 2px;
    height: var(--field-height);
    padding: 2px;
    box-sizing: border-box;
    border-radius: var(--rounded-field);
    background: var(--c-well);
    min-width: 0;
  }

  /* Inner radius 6 = the track's 8 minus its 2px padding, so the corners nest. */
  button {
    position: relative;
    flex: 1 1 0;
    min-width: 0;
    height: 28px;
    padding: 0 4px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: var(--c-darkgrey);
    font: inherit;
    font-size: var(--text-md);
    font-weight: 500;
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

  button:hover:not(:disabled) {
    color: var(--c-black);
  }

  button:hover:not(:disabled)::after {
    opacity: var(--state-hover);
  }

  button:disabled {
    color: var(--c-midgrey);
    cursor: default;
  }

  button:active::after {
    opacity: var(--state-pressed);
  }

  /* Chosen: lifted, not outlined; the same weight as the others, so the text
     never shifts. The lift is the thumb under it, which slides to the pick. */
  .thumb {
    position: absolute;
    top: 2px;
    bottom: 2px;
    left: 2px;
    width: calc((100% - 4px - (var(--count) - 1) * 2px) / var(--count));
    border-radius: 6px;
    background: var(--c-white);
    box-shadow:
      0 0 0 1px color-mix(in srgb, var(--c-black) 7%, transparent),
      0 1px 2px color-mix(in srgb, var(--c-black) 14%, transparent);
    transform: translateX(calc(var(--at) * (100% + 2px)));
    transition: transform 180ms var(--ease-standard);
    pointer-events: none;
  }

  .none .thumb {
    display: none;
  }

  button[aria-checked='true'] {
    color: var(--c-black);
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
    button::after,
    .thumb {
      transition: none;
    }
  }
</style>
