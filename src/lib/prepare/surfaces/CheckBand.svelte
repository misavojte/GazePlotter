<script lang="ts">
  import type { Check, SurfaceGroup } from '$lib/data/library/surfaces'
  import CheckGlyph from './CheckGlyph.svelte'
  import CheckMark from './CheckMark.svelte'
  import { CHECK_WORDS, checkLine } from './checkWords'

  /**
   * The checks of one surface side by side over the stimuli shown on it, on
   * one white sheet as a plot is, a hairline between them; on a phone, rows
   * of it. Each is a button to where it is answered: what it is about drawn
   * small, how it stands (CheckMark, in the corner where a tile has its
   * mark) and its value, or what there is to do.
   * Pointed at or focused, it says so (`onpoint`), for its stimuli to be lit.
   * Always all of them, so a person sees what is known as well as what is not.
   */
  interface Props {
    group: SurfaceGroup
    onopen: (check: Check) => void
    /** The check under the pointer or in focus (null: it left). */
    onpoint: (check: Check | null) => void
  }

  let { group, onopen, onpoint }: Props = $props()
</script>

<ul class="band" style:--checks={group.checks.length}>
  {#each group.checks as check (check.key)}
    <li>
      <button type="button" class="check {check.state}" aria-label={[`${check.label}: ${checkLine(check)}`, check.from, CHECK_WORDS[check.state]].filter(Boolean).join(', ')} onclick={() => onopen(check)} onpointerenter={() => onpoint(check)} onpointerleave={() => onpoint(null)} onfocus={() => onpoint(check)} onblur={() => onpoint(null)}>
        <CheckGlyph {check} {group} />
        <span class="mark"><CheckMark state={check.state} /></span>
        <span class="words">
          <span class="label">{check.label}</span>
          <span class="value">{checkLine(check)}</span>
          {#if check.from}<span class="from">{check.from}</span>{/if}
        </span>
      </button>
    </li>
  {/each}
</ul>

<style>
  /* The plot's sheet. */
  .band {
    display: grid;
    grid-template-columns: repeat(var(--checks), minmax(0, 1fr));
    margin: 0;
    padding: 0;
    border-radius: var(--rounded-sheet);
    background: var(--c-white);
    box-shadow: var(--shadow-sheet);
    list-style: none;
  }
  li {
    position: relative;
    min-width: 0;
  }
  /* Between two checks, short of the sheet's edges. */
  li + li::before {
    content: '';
    position: absolute;
    inset: 16px auto 16px 0;
    width: 1px;
    background: var(--c-border);
  }
  .check {
    appearance: none;
    position: relative;
    display: grid;
    grid-template: auto 1fr / 1fr auto;
    gap: 12px 8px;
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    padding: 16px;
    border: 0;
    background: transparent;
    font: inherit;
    text-align: left;
    color: var(--c-black);
    cursor: pointer;
  }
  /* The state layer, inside the hairlines, its corner concentric with the sheet's. */
  .check::before {
    content: '';
    position: absolute;
    inset: 6px;
    border-radius: var(--rounded-md);
    pointer-events: none;
  }
  .check:hover::before {
    background: color-mix(in srgb, var(--c-black) calc(var(--state-hover) * 100%), transparent);
  }
  .check:active::before {
    background: color-mix(in srgb, var(--c-black) calc(var(--state-pressed) * 100%), transparent);
  }
  .check:focus-visible {
    outline: none;
  }
  .check:focus-visible::before {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }
  .mark {
    display: flex;
  }
  .words {
    grid-column: 1 / -1;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .label,
  .from {
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
  .value {
    font-size: var(--text-md);
    font-weight: 500;
    line-height: 18px;
    font-variant-numeric: tabular-nums;
    text-wrap: balance;
  }
  .needed .value {
    color: var(--c-warning);
  }
  .optional .value {
    font-weight: 400;
    color: var(--c-darkgrey);
  }
  @container library (max-width: 640px) {
    .band {
      grid-template-columns: minmax(0, 1fr);
    }
    /* From the words to the sheet's padding, as a list's rows are parted. */
    li + li::before {
      inset: 0 16px auto 66px;
      width: auto;
      height: 1px;
    }
    .check {
      grid-template: auto / auto 1fr auto;
      align-items: center;
      gap: 16px;
      padding: 12px 16px;
    }
    .words {
      grid-column: 2;
      grid-row: 1;
    }
    .mark {
      grid-column: 3;
    }
  }
</style>
