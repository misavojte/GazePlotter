<script lang="ts">
  import type { Snippet } from 'svelte'

  /**
   * One choice of a few, each drawn: buttons in a grid, the drawing over its
   * label. Radio inputs underneath, so arrows move and a screen reader
   * hears one group. Nothing is chosen while `value` is null.
   */
  interface Props {
    name: string
    options: readonly { value: string; label: string; detail?: string }[]
    value: string | null
    columns?: 2 | 3
    figure: Snippet<[string]>
    onchange: (value: string) => void
  }

  let { name, options, value, columns = 3, figure, onchange }: Props = $props()
  const group = `choice-${crypto.randomUUID()}`
</script>

<div class="grid" role="radiogroup" aria-label={name} style:--columns={columns}>
  {#each options as option (option.value)}
    <label class="choice">
      <input class="sr-only" type="radio" name={group} value={option.value} checked={option.value === value} onchange={() => onchange(option.value)} />
      <span class="figure">{@render figure(option.value)}</span>
      <span class="label">{option.label}</span>
      {#if option.detail}<span class="detail">{option.detail}</span>{/if}
    </label>
  {/each}
</div>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
    gap: 8px;
  }
  .choice {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 10px 6px 8px;
    border-radius: var(--rounded-md);
    background: var(--c-well);
    text-align: center;
    cursor: pointer;
  }
  .choice:hover {
    background: var(--c-well-hover);
  }
  .choice:has(input:checked) {
    background: var(--c-white);
    box-shadow: inset 0 0 0 1.5px var(--c-black);
  }
  .choice:has(input:focus-visible) {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
  }
  .figure {
    display: block;
  }
  .label {
    font-size: var(--text-sm);
    line-height: 15px;
  }
  .choice:has(input:checked) .label {
    font-weight: 600;
  }
  .detail {
    margin-top: -4px;
    font-size: var(--text-sm);
    line-height: 15px;
    color: var(--c-darkgrey);
  }
</style>
