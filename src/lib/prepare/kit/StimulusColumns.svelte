<script lang="ts" generics="R extends { id: number; name: string; colour?: string | null }">
  import ChevronLeft from 'lucide-svelte/icons/chevron-left'
  import { useTooltipAction } from '$lib/tooltip'
  import ChevronRight from 'lucide-svelte/icons/chevron-right'
  import type { Snippet } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import type { ListView } from './listView.svelte'
  import StimulusThumb, { anyPicture } from '../StimulusThumb.svelte'
  import AlignedRows from './AlignedRows.svelte'
  import EdgeButton from './EdgeButton.svelte'
  import { SideScroll } from './sideScroll.svelte'

  /**
   * Every item of a library on every stimulus, row for row with the list: a
   * column per stimulus, one size however many there are, its name (and,
   * where the cells are drawn to a scale, that scale from 0) on top, its picture in a strip
   * under the rows where the study has pictures. Past the edge the columns
   * scroll sideways (the round buttons, or a sideways swipe), the rows only
   * ever with the list. A row draws all its cells at once, the k-th at
   * `k * column` (`cells`).
   */
  interface Props {
    listView: ListView | null
    stimuli: readonly { id: number; name: string; scale?: string }[]
    rows: readonly R[]
    /** A row's cells, `width` = every column together. */
    cells: Snippet<[R, number]>
    /** A column's width. */
    column: number
  }

  let { listView, stimuli, rows, cells, column }: Props = $props()
  const tooltipAction = useTooltipAction()

  const PIC_H = 52
  const { engine } = getGazePlotterSession()
  const pictures = $derived(anyPicture(engine))
  const width = $derived(stimuli.length * column)
  const scroll = new SideScroll(
    () => width,
    () => column
  )
  const x = $derived(scroll.x)
</script>

{#snippet head()}
  <div class="cols" bind:clientWidth={scroll.viewport}>
    <div class="slide" style:transform="translateX({-x}px)" style:width="{width}px">
      {#each stimuli as s (s.id)}
        <div class="col" style:width="{column}px" use:tooltipAction={{ content: s.name }}>
          <span class="stim" style:max-width="{column - 8}px">{s.name}</span>
          {#if s.scale}<span class="scale" style:width="{column - 12}px"><span>0</span><span>{s.scale}</span></span>{/if}
        </div>
      {/each}
    </div>
  </div>
{/snippet}

{#snippet lane(row: R)}
  <div class="cells" style:transform="translateX({-x}px)" style:width="{width}px">{@render cells(row, width)}</div>
{/snippet}

{#snippet under()}
  <div class="pics">
    <div class="slide" style:transform="translateX({-x}px)" style:width="{width}px">
      {#each stimuli as s (s.id)}
        <span class="pic" style:width="{column}px"><StimulusThumb stimulus={s.id} name={s.name} width={Math.min(column - 16, 88)} height={PIC_H} /></span>
      {/each}
    </div>
  </div>
{/snippet}

<div class="columns">
  <AlignedRows {listView} {rows} {lane} {head} under={pictures ? under : undefined} underHeight={PIC_H + 4} onwheel={scroll.wheel} />
  {#if x > 0}<EdgeButton side="left" label="Earlier stimuli" onclick={() => scroll.page(-1)}><ChevronLeft size={18} strokeWidth={2} /></EdgeButton>{/if}
  {#if x < scroll.max}<EdgeButton side="right" label="More stimuli" onclick={() => scroll.page(1)}><ChevronRight size={18} strokeWidth={2} /></EdgeButton>{/if}
</div>

<style>
  .columns {
    position: relative;
    height: 100%;
    min-height: 0;
  }
  .cols,
  .pics {
    flex: 1;
    min-width: 0;
    height: 100%;
    overflow: hidden;
  }
  .pics {
    padding-left: var(--names);
  }
  .slide {
    display: flex;
    height: 100%;
  }
  .col {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
    padding: 0 0 8px;
    box-sizing: border-box;
  }
  /* A name up to two lines, centred, the whole name on hover. */
  .stim {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    text-align: center;
    line-height: 14px;
    font-size: 11.5px;
    font-weight: 500;
    color: var(--c-black);
  }
  .scale {
    display: flex;
    justify-content: space-between;
    margin-top: 2px;
    padding-top: 2px;
    border-top: 1px solid var(--c-grey);
    font-size: 11px;
    line-height: 14px;
    color: var(--c-darkgrey);
    font-variant-numeric: tabular-nums;
  }
  .cells {
    position: relative;
    height: 100%;
  }
  .pic {
    flex: none;
    display: flex;
    justify-content: center;
  }
</style>
