<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { count } from '$lib/data/library/format'
  import { useTooltipAction } from '$lib/tooltip'
  import { getStimulus } from '$lib/data/engine'
  import { screenTile } from '../screenTile'
  import ScreenThumb from '../ScreenThumb.svelte'

  /** Some stimuli as small pictures side by side, each as it lay on its screen, with its name under it (`named`); `columns` at most, fewer where they would be too small to tell apart. */
  let { stimuli, columns = 8, named = false, max = 24 }: { stimuli: readonly number[]; columns?: number; named?: boolean; max?: number } = $props()
  const { engine } = getGazePlotterSession()
  const tooltipAction = useTooltipAction()

  const tiles = $derived.by(() => {
    void engine.mediaVersion
    void engine.files.version
    const cells = untrack(() => engine.cells)
    return stimuli.slice(0, max).map(id => screenTile(engine, cells, id, getStimulus(engine, id).name))
  })
  let width = $state(0)
  const GAP = 10
  const LEAST = 56
  const fitting = $derived(Math.max(1, Math.min(columns, Math.floor((width + GAP) / (LEAST + GAP)))))
  const w = $derived(Math.floor((width - GAP * (fitting - 1)) / fitting))
  const h = $derived(Math.round((w * 10) / 16))
</script>

<div class="strip" style:--columns={fitting} bind:clientWidth={width}>
  {#if w > 0}
    {#each tiles as t (t.id)}
      <div class="item" use:tooltipAction={{ content: t.name }} role="img" aria-label={t.name}>
        {#if t.screen}
          <ScreenThumb width={w} height={h} screen={t.screen.size} region={t.screen.region} picture={t.screen.picture ? { blob: engine.files.getBlob(t.screen.picture.file), kind: t.screen.picture.kind } : null} dots={null} />
        {:else}
          <span class="none" style:height="{h}px"></span>
        {/if}
        {#if named}<span class="name" title={t.name}>{t.name}</span>{/if}
      </div>
    {/each}
  {/if}
</div>
{#if stimuli.length > max}<p class="more">and {count(stimuli.length - max)} more</p>{/if}

<style>
  .strip {
    display: grid;
    grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
    gap: 10px;
  }
  .item {
    min-width: 0;
  }
  .none {
    display: block;
    border-radius: var(--rounded);
    background: var(--c-grey);
  }
  .name {
    display: block;
    margin-top: 2px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
    line-height: 16px;
  }
  .more {
    margin: 8px 0 0;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
</style>
