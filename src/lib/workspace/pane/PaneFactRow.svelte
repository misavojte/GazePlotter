<script lang="ts">
  import type { Snippet } from 'svelte'

  /**
   * A read-only property or count as a pane row: the label in the 120 px
   * column at x48, the value from x176 as a stack of fixed lines (12/400
   * ink, 16 px each), so the row is 16 + 16 per line tall and never
   * reflows. The first line may carry a tint (has: fixations, none: a
   * measured zero); a neutral value has no background. One optional leading
   * swatch, and one optional door (a text button to where the fact is
   * changed) after the value. The accessible value is the lines as one
   * sentence.
   */
  interface Props {
    label: string
    lines: readonly string[]
    tone?: 'has' | 'none' | 'neutral'
    /** A leading 16 px swatch ("a plot draws this in this colour"). */
    swatch?: string | null
    /** A fixed sentence value (a criterion) that may wrap; counts never wrap. */
    wrap?: boolean
    door?: Snippet
  }

  let { label, lines, tone = 'neutral', swatch = null, wrap = false, door }: Props = $props()
  const sentence = $derived(lines.join(', '))
</script>

<div class="row" role="group" aria-label="{label}: {sentence}">
  <span class="label" aria-hidden="true">{label}</span>
  <span class="value" aria-hidden="true">
    {#if swatch}<span class="swatch" style:background={swatch}></span>{/if}
    <span class="lines">
      {#each lines as line, i (i)}
        <span class={['line', wrap && 'wrap', i === 0 && tone === 'has' && 'has', i === 0 && tone === 'none' && 'none']}>
          <span class="text">{line}</span>
        </span>
      {/each}
    </span>
  </span>
  {#if door}<span class="door">{@render door()}</span>{/if}
</div>

<style>
  .row {
    display: grid;
    grid-template-columns: 120px minmax(0, 1fr) auto;
    column-gap: 8px;
    align-items: start;
  }
  .label {
    padding-block: 10px;
    font-size: var(--text-md);
    line-height: 16px;
    color: var(--c-darkgrey);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  /* Read-only text starts where a field's text does (its 8px inset). */
  .value {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    min-width: 0;
    padding-block: 10px;
    padding-left: 10px;
  }
  .swatch {
    flex: none;
    width: 16px;
    height: 16px;
    border-radius: var(--rounded);
  }
  .lines {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    min-width: 0;
    max-width: 100%;
  }
  .line {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    max-width: 100%;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-black);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .line.wrap {
    white-space: normal;
  }
  .text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .has,
  .none {
    padding: 0 4px;
    border-radius: var(--rounded);
  }
  .has {
    background: color-mix(in srgb, var(--c-success) 12%, var(--c-white));
  }
  .none {
    background: color-mix(in srgb, var(--c-error) 10%, var(--c-white));
  }
  .door {
    display: flex;
    align-items: center;
    min-height: var(--row-height);
  }
</style>
