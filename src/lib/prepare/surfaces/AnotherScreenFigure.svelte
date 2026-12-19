<script lang="ts">
  import type { SurfaceGroup } from '$lib/data/library/surfaces'
  import { count } from '$lib/data/library/format'
  import { getGazePlotterSession } from '$lib/session'
  import Figure from '../kit/Figure.svelte'
  import type { AnotherScreenTask } from './anotherScreen.svelte'
  import PictureStrip from './PictureStrip.svelte'

  /** Beside Another screen: the screen they are on now with what stays, and the other one, dashed until its size is said, with what moves. */
  interface Props {
    task: AnotherScreenTask
    groups: readonly SurfaceGroup[]
  }

  let { task, groups }: Props = $props()
  const { engine } = getGazePlotterSession()

  const now = $derived(groups.find(g => g.trials.some(([s, p]) => s === task.trials[0][0] && p === task.trials[0][1]))?.px ?? null)
  const next = $derived.by(() => {
    const { widthPx, heightPx } = task.change(groups)?.values ?? {}
    return widthPx && heightPx ? { width: widthPx, height: heightPx } : null
  })
  const all = $derived([...new Set(task.trials.map(([s, p]) => (task.by === 'stimuli' ? s : p)))])
  const stay = $derived(all.filter(id => !task.picked.includes(id)))
  const names = (ids: readonly number[]) => ids.map(id => engine.metadata?.participants.itemName[id] ?? '')
  const scale = $derived(150 / Math.max(now?.width ?? 1920, next?.width ?? 0))
  const box = (px: { width: number; height: number } | null) => ({ width: `${(px?.width ?? 1600) * scale}px`, height: `${(px?.height ?? 1000) * scale}px` })
</script>

{#snippet side(px: { width: number; height: number } | null, ids: readonly number[], word: string, columns: number)}
  <div class="side">
    <div class="frame-row">
      <div class={['frame', !px && 'unknown']} style:width={box(px).width} style:height={box(px).height}></div>
      <span class="size">{px ? `${px.width} × ${px.height} px` : '? px'}</span>
    </div>
    <p>{count(ids.length)} {word}</p>
    {#if task.by === 'stimuli'}
      <PictureStrip stimuli={ids} {columns} named />
    {:else}
      <ul>{#each names(ids) as name, i (i)}<li>{name}</li>{/each}</ul>
    {/if}
  </div>
{/snippet}

<Figure title="Two screens" lead="What you pick moves to the second screen. The rest stays on the screen it has now.">
  <div class="two">
    {@render side(now, stay, 'stay', 4)}
    {@render side(next, task.picked, 'move', 2)}
  </div>
</Figure>

<style>
  .two {
    display: grid;
    grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
    gap: 44px;
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }
  .frame-row {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    gap: 8px;
    min-height: 120px;
  }
  .frame {
    max-width: 100%;
    max-height: 160px;
    box-sizing: border-box;
    border: 1.5px solid var(--c-black);
    border-radius: 3px;
    background: var(--c-white);
  }
  .unknown {
    border-style: dashed;
  }
  .size {
    font-variant-numeric: tabular-nums;
  }
  p {
    margin: 0;
    font-weight: 600;
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 14px;
    margin: 0;
    padding: 0;
    list-style: none;
    font-size: var(--text-sm);
    line-height: 18px;
  }
  @container library (max-width: 640px) {
    .two {
      gap: 20px;
    }
  }
</style>
