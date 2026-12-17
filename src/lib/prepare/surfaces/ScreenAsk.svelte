<script lang="ts">
  import type { SurfaceGroup } from '$lib/data/library/surfaces'
  import type { StimulusLibraryUi } from '../colouredLibraryUi'
  import CheckMark from './CheckMark.svelte'
  import LengthFields from './LengthFields.svelte'

  /**
   * The screen's size in pixels, asked right where an answer waits for it: a
   * placement that rests on it, or gaze coordinates that count on it. Shown
   * only while one of `groups` needs it; typed, it holds for everyone on
   * that screen, as on the screen's own page.
   */
  interface Props {
    ui: StimulusLibraryUi
    groups: readonly SurfaceGroup[]
  }

  let { ui, groups }: Props = $props()

  const trials = $derived(groups.filter(g => g.checks.some(c => c.key === 'screen' && c.state === 'needed')).flatMap(g => g.trials))
</script>

{#if trials.length > 0}
  <div class="ask">
    <span class="label"><CheckMark state="needed" />Screen</span>
    <LengthFields
      labels={['Screen width in pixels', 'Screen height in pixels']}
      unit="px"
      values={[Number.NaN, Number.NaN]}
      onchange={([widthPx, heightPx]) => ui.run({ kind: 'screen', change: { trials, values: { widthPx, heightPx }, as: 'here' } }, { stay: true })}
    />
  </div>
{/if}

<style>
  .ask {
    display: grid;
    grid-template-columns: 112px minmax(0, 1fr);
    align-items: center;
    gap: 8px;
    min-height: 40px;
  }
  .label {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: var(--text-md);
    color: var(--c-darkgrey);
  }
</style>
