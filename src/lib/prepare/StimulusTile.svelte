<script lang="ts">
  import Plus from 'lucide-svelte/icons/plus'
  import Users from 'lucide-svelte/icons/users'
  import { useTooltipAction } from '$lib/tooltip'
  import type { Snippet } from 'svelte'
  import type { OutlineShape } from '$lib/data/types'
  import OutlineThumb from './aoi-library/OutlineThumb.svelte'

  /**
   * One stimulus in a tile grid (StimulusTiles): its thumbnail (a video's
   * middle frame under a play badge), or `empty` inside the box; its
   * name; then the library's own second line. The whole tile is one
   * button. `lit` shows it as hovered when its row is pointed at. A
   * stimulus of each participant's own video (`own`) is a stack: one
   * participant's video in front, and a pill with how many people it
   * holds, or how many of their videos are missing.
   *
   * `small` (an AOI's outlines): a 90 x 60 picture cropped to its outlines'
   * box, so a small outline reads, a 12 px name and the state layer 4 px
   * around the tile. `add` is the Add tile: the box filled quiet grey with
   * a plus.
   */
  interface Props {
    name: string
    label?: string
    /** The picture's address and size, or null for a stimulus without one. */
    picture: { blob: Blob | null; media: { width: number; height: number; kind: 'image' | 'video' } } | null
    /** What the box says without a picture. */
    empty?: string
    shapes?: readonly OutlineShape[]
    color?: string
    dashed?: boolean
    /** Fixations in the picture's pixels. */
    dots?: Float64Array | null
    lit?: boolean
    line?: Snippet
    onclick: () => void
    onhover?: (on: boolean) => void
    /** Each participant's own video: how many people were recorded on it, and how many of them have no video to show. */
    own?: { people: number; missing: number } | null
    size?: 'small' | 'regular'
    add?: boolean
  }

  let { name, label, picture, empty = 'No picture or video', shapes = [], color = 'transparent', dashed = false, dots = null, lit = false, line, onclick, onhover, own = null, size = 'regular', add = false }: Props = $props()
  const small = $derived(size === 'small')
  // A stack's front card leaves room for the two edges behind it.
  const W = $derived(small ? 90 : own ? 144 : 150)
  const H = $derived(small ? 60 : own ? 88 : 94)
  const tooltipAction = useTooltipAction()
</script>

<button
  type="button"
  class="tile"
  class:lit
  class:small
  use:tooltipAction={{ content: label ?? name, disabled: (label ?? name) === name }}
  aria-label={label ?? name}
  {onclick}
  onpointerenter={() => onhover?.(true)}
  onpointerleave={() => onhover?.(false)}
  onfocus={() => onhover?.(true)}
  onblur={() => onhover?.(false)}
>
  <span class="stimulus-thumb" class:stack={own !== null}>
    {#if own}<span class="edge back"></span><span class="edge"></span>{/if}
    <span class="front" class:add>
      {#if add}
        <Plus size={16} />
      {:else if picture}
        <OutlineThumb blob={picture.blob} media={picture.media} {shapes} {color} {dashed} {dots} width={W} height={H} crop={small} />
      {:else}
        <span class="kind">{empty}</span>
      {/if}
      {#if own && picture}
        <span class="pill">
          {#if own.missing > 0}
            {own.missing === 1 ? '1 video missing' : `${own.missing} videos missing`}
          {:else}
            <Users size={11} strokeWidth={2.5} />{own.people}
          {/if}
        </span>
      {/if}
    </span>
  </span>
  <span class="name" use:tooltipAction={{ content: name, whenClipped: true, disabled: (label ?? name) !== name }}>{name}</span>
  {#if line}<span class="line">{@render line()}</span>{/if}
</button>

<style>
  .tile {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    padding: 6px;
    border: 0;
    border-radius: var(--rounded-md);
    background: transparent;
    font: inherit;
    text-align: left;
    color: var(--c-black);
    cursor: pointer;
  }
  .tile:hover,
  .tile.lit {
    background: color-mix(in srgb, var(--c-black) 5%, transparent);
  }
  .tile:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }
  .stimulus-thumb {
    position: relative;
    display: block;
    width: 150px;
    height: 94px;
    margin-bottom: 4px;
  }
  .front {
    position: absolute;
    inset: 0;
    overflow: hidden;
    border-radius: 6px;
    background: var(--c-white);
  }
  /* Each participant's own video: a front card on two plain edges, up and to the right. */
  .stack .front {
    inset: 6px 6px 0 0;
    box-shadow: 0 0 0 1px rgb(15 23 42 / 0.12);
  }
  .edge {
    position: absolute;
    inset: 3px 3px 3px 3px;
    border-radius: 6px;
    background: var(--c-white);
    box-shadow: 0 0 0 1px rgb(15 23 42 / 0.18);
  }
  .edge.back {
    inset: 0 0 6px 6px;
  }
  /* How many people the stack holds, beside the play badge and in its ink. */
  .pill {
    position: absolute;
    right: 4px;
    bottom: 4px;
    display: flex;
    align-items: center;
    gap: 3px;
    height: 18px;
    padding: 0 6px;
    border-radius: 9px;
    background: rgb(15 23 42 / 0.7);
    color: var(--c-white);
    font-size: var(--text-xs);
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }
  .name {
    min-width: 0;
    padding: 0 2px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-md);
  }
  .line {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    min-height: 16px;
    padding: 0 2px;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .front.add {
    display: grid;
    place-items: center;
    background: var(--c-lightgrey);
    color: var(--c-black);
  }
  /* Small: no padding, so the picture starts at the grid's edge; the state layer reaches 4 px around instead. */
  .tile.small {
    position: relative;
    gap: 0;
    width: 90px;
    padding: 0;
    border-radius: var(--rounded-field);
    isolation: isolate;
  }
  .tile.small:hover,
  .tile.small.lit {
    background: transparent;
  }
  .tile.small::after {
    content: '';
    position: absolute;
    inset: -4px;
    border-radius: inherit;
    background: var(--c-black);
    opacity: 0;
    pointer-events: none;
  }
  .tile.small:hover::after,
  .tile.small.lit::after {
    opacity: var(--state-hover);
  }
  .tile.small:active::after {
    opacity: var(--state-pressed);
  }
  .tile.small:focus-visible {
    outline-offset: 4px;
  }
  .small .stimulus-thumb {
    width: 90px;
    height: 60px;
  }
  .small .front {
    border-radius: var(--rounded);
  }
  .small .front:not(.add) {
    background: var(--c-stage);
  }
  .small .name,
  .small .line {
    padding: 0;
  }
  .small .name {
    min-height: 16px;
    font-size: var(--text-sm);
    line-height: 16px;
  }
  @media (pointer: coarse) {
    .tile.small {
      min-height: var(--hit-coarse);
    }
  }
  .kind {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
</style>
