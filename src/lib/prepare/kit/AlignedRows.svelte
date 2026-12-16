<script lang="ts" generics="R extends { id: number; name: string; colour?: string | null }">
  import type { Snippet } from 'svelte'
  import { useTooltipAction } from '$lib/tooltip'
  import type { Attachment } from 'svelte/attachments'
  import type { ListView } from './listView.svelte'

  /**
   * A library's overview drawn row for row with the list on the left: each
   * row sits where its list row is and moves as the list scrolls (a wheel
   * here scrolls the list); Find narrows both sides alike. A head above the
   * rows reaches down to where the list's rows show; under the rows an
   * optional strip (the stimuli's pictures), right under the last row, at
   * the bottom only when the rows do not fit. Rows are never drawn under it. On a phone, or with
   * no list beside it (a task's preview), the rows carry their own names
   * and the whole view scrolls.
   */
  interface Props {
    /** The list beside it; null where none stands beside it. */
    listView: ListView | null
    rows: readonly R[]
    /** A row's drawing, given the lane's width. */
    lane: Snippet<[R, number]>
    head: Snippet
    /** A strip under the rows. */
    under?: Snippet
    underHeight?: number
    onwheel?: (event: WheelEvent) => void
  }

  let { listView, rows, lane, head, under, underHeight = 0, onwheel }: Props = $props()
  const tooltipAction = useTooltipAction()

  /** A row's height, the list's. */
  const ROW = 32
  /** The width of the names the rows carry themselves (on a phone, or with no list beside them). */
  const NAMES = 132
  /** The smallest head that still holds two lines (a name and its sub-line, or a column's name). */
  const HEAD_MIN = 44
  const GAP = 10
  const shown = $derived(listView ? listView.shown(rows) : rows)
  const narrow = $derived(listView === null || listView.narrow)
  const noFollow: Attachment<HTMLElement> = () => {}
  /**
   * The head reaches down to where the list's rows show: the first row's
   * top while the list's Find bar is in view (the names sit right on their
   * rows), the list's scrolling edge once it scrolled away.
   */
  const headHeight = $derived(narrow || !listView ? 52 : Math.max(HEAD_MIN, listView.viewTop, listView.rowsTop))
  const offset = $derived(narrow || !listView ? 0 : listView.rowsTop - headHeight)
  let bodyWidth = $state(0)
  let bodyHeight = $state(0)
  const strip = $derived(under ? underHeight + GAP : 0)
  const bottom = $derived(Math.max(0, Math.min(offset + shown.length * ROW + strip, bodyHeight)))
  const rowsHeight = $derived(narrow ? null : Math.max(0, bottom - strip))
  const laneWidth = $derived(Math.max(0, bodyWidth - (narrow ? NAMES : 0)))
</script>

<div class="aligned" class:narrow style:--names="{narrow ? NAMES : 0}px" {@attach listView?.follow ?? noFollow}>
  <div class="head" style:height="{headHeight}px" {onwheel}>{@render head()}</div>
  <div class="body" bind:clientWidth={bodyWidth} bind:clientHeight={bodyHeight} {onwheel}>
    <div class="clip" style:height={rowsHeight === null ? null : `${rowsHeight}px`}>
      <div class="rows" style:transform="translateY({offset}px)">
        {#each shown as row (row.id)}
          <div class="row" style:height="{ROW}px">
            {#if narrow}
              <span class="name" use:tooltipAction={{ content: row.name, whenClipped: true }}>
                {#if row.colour}<span class="swatch" style:background={row.colour}></span>{/if}{row.name}
              </span>
            {/if}
            <div class="lane">{@render lane(row, laneWidth)}</div>
          </div>
        {/each}
      </div>
    </div>
    {#if under}<div class="under" style:top={narrow ? null : `${bottom - underHeight}px`}>{@render under()}</div>{/if}
  </div>
</div>

<style>
  .aligned {
    position: relative;
    z-index: 1;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    padding: 0 20px;
    box-sizing: border-box;
    color: var(--c-black);
  }
  .head {
    position: relative;
    flex: none;
    display: flex;
    align-items: center;
    padding-left: var(--names);
    box-sizing: border-box;
  }
  .body {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: hidden;
  }
  .clip {
    overflow: hidden;
  }
  .row {
    display: flex;
  }
  .name {
    flex: none;
    width: var(--names);
    display: flex;
    align-items: center;
    gap: 8px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: var(--text-sm);
  }
  .swatch {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 3px;
  }
  .lane {
    position: relative;
    flex: 1;
    min-width: 0;
    overflow: hidden;
  }
  .under {
    position: absolute;
    left: 0;
    right: 0;
    overflow: hidden;
  }
  .narrow .body {
    overflow-y: auto;
  }
  .narrow .clip {
    overflow: visible;
  }
  /* The scrolling body's thumb strip stays clear of the lanes. */
  .narrow .lane {
    margin-right: 12px;
  }
  .narrow .under {
    position: static;
    padding-top: 10px;
  }
</style>
