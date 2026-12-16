<script lang="ts">
  import type { ScreenValues } from '$lib/data/media/screenChange'
  import type { CheckState } from '$lib/data/library/surfaces'
  import { implausible } from '$lib/data/library/implausible'
  import CheckMark from './CheckMark.svelte'
  import LengthFields from './LengthFields.svelte'

  /**
   * A screen's values in three rows: its size in pixels, its real size and
   * the distance of the eyes. What the tracker recorded is read only
   * (`recorded`); the rest is typed here, in cm. A value that looks wrong is
   * said under its row, never refused.
   */
  interface Props {
    values: ScreenValues
    /** The values typed, only those: the others stay as they are. */
    onchange: (values: Partial<ScreenValues>) => void
    /** What the tracker recorded, in words; null where it did not. */
    recorded?: { px: string | null; mm: string | null; distance: string | null; spread: string | null }
    /** How each row stands; left out where nothing is checked yet (a screen being added). */
    states?: { px: CheckState; mm: CheckState; distance: CheckState } | null
  }

  let { values, onchange, recorded = { px: null, mm: null, distance: null, spread: null }, states = null }: Props = $props()
  const doubts = $derived(implausible(values))
  const CM = 10
</script>

{#snippet row(label: string, state: CheckState | null, text: string | null, from: string, fields: import('svelte').Snippet)}
  <div class="row">
    <span class="label">{#if state}<CheckMark {state} />{/if}{label}</span>
    {#if text}
      <span class="value">{text} <span class="from">{from}</span></span>
    {:else}
      {@render fields()}
    {/if}
  </div>
{/snippet}

{#snippet px()}
  <LengthFields labels={['Screen width in pixels', 'Screen height in pixels']} unit="px" values={[values.widthPx, values.heightPx]} onchange={([widthPx, heightPx]) => onchange({ widthPx, heightPx })} />
{/snippet}
{#snippet mm()}
  <LengthFields labels={['Screen width in cm', 'Screen height in cm']} unit="cm" values={[values.widthMm / CM, values.heightMm / CM]} onchange={([w, h]) => onchange({ widthMm: w * CM, heightMm: h * CM })} />
{/snippet}
{#snippet distance()}
  <LengthFields labels={['Eye distance in cm']} unit="cm" values={[values.distanceMm / CM]} onchange={([d]) => onchange({ distanceMm: d * CM })} />
{/snippet}

<div class="rows">
  {@render row('Screen', states?.px ?? null, recorded.px, 'tracker', px)}
  {@render row('Real size', states?.mm ?? null, recorded.mm, 'tracker', mm)}
  {#each doubts.size as doubt (doubt)}<p class="doubt">{doubt}</p>{/each}
  {@render row('Eye distance', states?.distance ?? null, recorded.distance, recorded.spread ? `tracker, ${recorded.spread}` : 'tracker', distance)}
  {#each doubts.distance as doubt (doubt)}<p class="doubt">{doubt}</p>{/each}
</div>

<style>
  .rows {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .row {
    display: grid;
    grid-template-columns: 112px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    min-height: 40px;
    font-size: var(--text-md);
    line-height: 18px;
  }
  .label {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--c-darkgrey);
    white-space: nowrap;
  }
  .value {
    font-variant-numeric: tabular-nums;
  }
  .from {
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .doubt {
    margin: 0 0 4px 120px;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-warning);
  }
</style>
