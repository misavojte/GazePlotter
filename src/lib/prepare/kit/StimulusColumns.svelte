<script lang="ts" generics="R extends { id: number; name: string; colour?: string | null }">
  import ChevronLeft from 'lucide-svelte/icons/chevron-left'
  import { useTooltipAction } from '$lib/tooltip'
  import ChevronRight from 'lucide-svelte/icons/chevron-right'
  import type { Snippet } from 'svelte'
  import type { Attachment } from 'svelte/attachments'
  import { getGazePlotterSession } from '$lib/session'
  import type { ListView } from './listView.svelte'
  import StimulusThumb, { anyPicture } from '../StimulusThumb.svelte'
  import AlignedRows, { NAMES } from './AlignedRows.svelte'
  import EdgeButton from './EdgeButton.svelte'
  import { SideScroll } from './sideScroll.svelte'

  /**
   * Every item of a library on every stimulus, row for row with the list: a
   * column per stimulus, one size however many there are, its name (and,
   * where the cells are drawn to a scale, that scale from 0) on top, its picture in a strip
   * under the rows where the study has pictures. Past the edge the columns
   * scroll sideways (the round buttons, or a sideways swipe), the rows only
   * ever with the list. A row draws all its cells at once, the k-th at
   * `k * column` (`cells`). With `onstimulus` a column is one target, head
   * and cells: lit under the pointer, a click shows that stimulus. The
   * Events rings and the Participants recordings draw on it.
   */
  interface Props {
    listView: ListView | null
    stimuli: readonly { id: number; name: string; scale?: string }[]
    rows: readonly R[]
    /** A row's cells, `width` = every column together. */
    cells: Snippet<[R, number]>
    /** Under the rows: what each mark means, or what the cells leave out, where the cells do not say it. */
    key?: Snippet
    /** A column's width. */
    column?: number
    /** As AlignedRows takes them. */
    rowHeight?: number
    nameWidth?: number
    onstimulus?: ((stimulus: number) => void) | null
  }

  let { listView, stimuli, rows, cells, key, column = 104, rowHeight, nameWidth = NAMES, onstimulus = null }: Props = $props()
  const tooltipAction = useTooltipAction()

  const PIC_H = 52
  const KEY_H = 44
  const { engine } = getGazePlotterSession()
  const pictures = $derived(anyPicture(engine))
  const width = $derived(stimuli.length * column)
  const scroll = new SideScroll(
    () => width,
    () => column
  )
  const x = $derived(scroll.x)
  let reach = $state(0)
  let colsEl = $state<HTMLElement | null>(null)
  let hoverCol = $state<number | null>(null)

  /** The column under the pointer, head and cells as one, never below the rows in view. */
  function columnAt(event: PointerEvent | MouseEvent, frame: Element): number | null {
    if (!colsEl) return null
    const box = colsEl.getBoundingClientRect()
    if (event.clientX < box.left || event.clientX > box.right || event.clientY - frame.getBoundingClientRect().top > reach) return null
    const k = Math.floor((event.clientX - box.left + x) / column)
    return k >= 0 && k < stimuli.length ? k : null
  }
  const pick: Attachment<HTMLElement> = node => {
    const move = (e: PointerEvent) => (hoverCol = onstimulus ? columnAt(e, node) : null)
    const leave = () => (hoverCol = null)
    const click = (e: MouseEvent) => {
      if (e.target instanceof Element && e.target.closest('button')) return
      const k = columnAt(e, node)
      if (k !== null && onstimulus) onstimulus(stimuli[k].id)
    }
    node.addEventListener('pointermove', move)
    node.addEventListener('pointerleave', leave)
    node.addEventListener('click', click)
    return () => {
      node.removeEventListener('pointermove', move)
      node.removeEventListener('pointerleave', leave)
      node.removeEventListener('click', click)
    }
  }
</script>

{#snippet head()}
  <div class="cols" bind:clientWidth={scroll.viewport} bind:this={colsEl}>
    <div class="slide" style:transform="translateX({-x}px)" style:width="{width}px">
      {#each stimuli as s (s.id)}
        <button type="button" class="col" style:width="{column}px" disabled={!onstimulus} onclick={() => onstimulus?.(s.id)} aria-label="Show {s.name}" use:tooltipAction={{ content: onstimulus ? `Show ${s.name}` : s.name }}>
          <span class="stim" style:max-width="{column - 8}px">{s.name}</span>
          {#if s.scale}<span class="scale" style:width="{column - 12}px"><span>0</span><span>{s.scale}</span></span>{/if}
        </button>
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

{#snippet foot()}
  {#if key}<div class="key">{@render key()}</div>{/if}
{/snippet}

<div class="columns" class:pick={onstimulus !== null && hoverCol !== null} {@attach pick}>
  {#if hoverCol !== null}<span class="lit" style:left="{20 + (listView === null || listView.narrow ? nameWidth : 0) + hoverCol * column - x}px" style:width="{column}px" style:height="{reach}px"></span>{/if}
  <AlignedRows {listView} {rows} {lane} {head} {foot} footHeight={key ? KEY_H : 0} under={pictures ? under : undefined} underHeight={PIC_H + 4} bind:reach onwheel={scroll.wheel} {rowHeight} {nameWidth} />
  {#if x > 0}<EdgeButton side="left" label="Earlier stimuli" onclick={() => scroll.page(-1)}><ChevronLeft size={18} strokeWidth={2} /></EdgeButton>{/if}
  {#if x < scroll.max}<EdgeButton side="right" label="More stimuli" onclick={() => scroll.page(1)}><ChevronRight size={18} strokeWidth={2} /></EdgeButton>{/if}
</div>

<style>
  .columns {
    position: relative;
    height: 100%;
    min-height: 0;
  }
  .columns.pick {
    cursor: pointer;
  }
  .lit {
    position: absolute;
    top: 0;
    z-index: 0;
    border-radius: var(--rounded);
    background: color-mix(in srgb, var(--c-black) 4%, transparent);
    pointer-events: none;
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
    border: 0;
    border-radius: var(--rounded);
    background: transparent;
    font: inherit;
    color: inherit;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
    padding: 0 0 8px;
    box-sizing: border-box;
  }
  .col:disabled {
    cursor: default;
  }
  .col:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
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
  .key {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 24px;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .key :global(.k) {
    display: flex;
    align-items: center;
    gap: 6px;
  }
</style>
