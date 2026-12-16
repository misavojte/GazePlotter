<script lang="ts">
  import type { Check, SurfaceGroup } from '$lib/data/library/surfaces'
  import CheckGlyph from './CheckGlyph.svelte'
  import CheckMark from './CheckMark.svelte'
  import { CHECK_WORDS, checkLine } from './checkWords'

  /**
   * The checks of one surface side by side over the stimuli shown on it,
   * each a button to where it is answered: what it is about drawn small,
   * how it stands (CheckMark) and its value, or what there is to do.
   * Always all of them, so a person sees what is known as well as what is not.
   */
  interface Props {
    group: SurfaceGroup
    onopen: (check: Check) => void
  }

  let { group, onopen }: Props = $props()
</script>

<ul class="band" style:--checks={Math.max(4, group.checks.length)}>
  {#each group.checks as check (check.key)}
    <li>
      <button type="button" class="check {check.state}" aria-label={[`${check.label}: ${checkLine(check)}`, check.from, CHECK_WORDS[check.state]].filter(Boolean).join(', ')} onclick={() => onopen(check)}>
        <CheckGlyph check={check.key} picture={group.kind === 'picture'} />
        <span class="words">
          <span class="label"><CheckMark state={check.state} />{check.label}</span>
          <span class="value">{checkLine(check)}</span>
          {#if check.from}<span class="from">{check.from}</span>{/if}
        </span>
      </button>
    </li>
  {/each}
</ul>

<style>
  .band {
    display: grid;
    grid-template-columns: repeat(var(--checks), minmax(0, 1fr));
    gap: 20px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .check {
    appearance: none;
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 10px;
    width: 100%;
    height: 100%;
    box-sizing: border-box;
    padding: 10px 0;
    border: 0;
    background: transparent;
    font: inherit;
    text-align: left;
    color: var(--c-black);
    cursor: pointer;
  }
  /* The state layer, wider than the words, which line up with the tiles below. */
  .check::before {
    content: '';
    position: absolute;
    inset: 0 -10px;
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
  .words {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }
  .label {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
  .value {
    font-size: var(--text-md);
    font-weight: 500;
    line-height: 18px;
    font-variant-numeric: tabular-nums;
  }
  .from {
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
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
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 0 20px;
    }
    .check {
      flex-direction: row;
      align-items: flex-start;
    }
  }
</style>
