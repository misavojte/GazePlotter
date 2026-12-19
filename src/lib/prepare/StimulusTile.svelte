<script lang="ts">
  import Play from 'lucide-svelte/icons/play'
  import Plus from 'lucide-svelte/icons/plus'
  import UsersRound from 'lucide-svelte/icons/users-round'
  import type { MediaMarks } from './screenTile'
  import { useTooltipAttachment } from '$lib/tooltip'
  import type { Snippet } from 'svelte'

  /**
   * One stimulus in a tile grid (StimulusTiles): a box with what the
   * library draws of it (`thumb`, given the box's size in CSS px), or a
   * plain box, white or dark (`dark`: each person's own video); `note`
   * written in the middle of the box; `marks` in its corners (top left the
   * file's size, bottom left a video's play mark and length, or each
   * person's own video with how many); the name; one fixed-height line
   * (`kind`) and the library's own last line (`line`). The whole tile is
   * one button; without `onclick` it is a picture only (a running Join's
   * tiles). `lit` shows it as hovered when its row is pointed at.
   *
   * Regular tiles fill their grid column, the box at 16 by 10. `small` (an
   * AOI's outlines) is a 90 by 60 box and a 12 px name. The state layer
   * reaches a few px round the tile, so the box starts at the grid's edge.
   * `add` is the Add tile: the box filled quiet grey with a plus.
   */
  interface Props {
    name: string
    label?: string
    /** What the box shows, drawn at its width and height in CSS px. */
    thumb?: Snippet<[number, number]>
    /** Written in the middle of the box. */
    note?: string
    /** In the box's corners: the stored file's size and whether it moves. */
    marks?: MediaMarks | null
    /** Over the box's top right corner: something about this one needs the user. */
    mark?: Snippet
    /** The plain box is dark, as a video: each person's own video. */
    dark?: boolean
    /** One line under the name, one line high whatever it says. */
    kind?: string
    lit?: boolean
    line?: Snippet
    /** Absent, the tile is not a button. */
    onclick?: () => void
    onhover?: (on: boolean) => void
    size?: 'small' | 'regular'
    add?: boolean
  }

  let { name, label, thumb, note, marks = null, mark, dark = false, kind, lit = false, line, onclick, onhover, size = 'regular', add = false }: Props = $props()
  const small = $derived(size === 'small')
  let boxWidth = $state(0)
  const W = $derived(small ? 90 : boxWidth)
  const H = $derived(small ? 60 : Math.round((boxWidth * 10) / 16))
  const tooltip = useTooltipAttachment()
</script>

<svelte:element
  this={onclick ? 'button' : 'div'}
  type={onclick ? 'button' : undefined}
  role={onclick ? undefined : 'group'}
  class={['tile', lit && 'lit', small && 'small', !onclick && 'still']}
  {@attach tooltip({ content: label ?? name, disabled: (label ?? name) === name })}
  aria-label={label ?? name}
  {onclick}
  onpointerenter={() => onhover?.(true)}
  onpointerleave={() => onhover?.(false)}
  onfocus={() => onhover?.(true)}
  onblur={() => onhover?.(false)}
>
  <span class={['box', add && 'add', dark && 'dark', !thumb && !add && 'plain']} bind:clientWidth={boxWidth}>
    {#if add}
      <Plus size={16} />
    {:else if thumb && W > 0}
      {@render thumb(W, H)}
    {/if}
    {#if note}<span class="note">{note}</span>{/if}
    {#if marks?.size}<span class="chip top" data-overlay>{marks.size}</span>{/if}
    {#if mark}<span class="mark" data-overlay>{@render mark()}</span>{/if}
    {#if marks?.video}
      <span class="chip bottom" data-overlay>
        <Play size={10} fill="currentColor" strokeWidth={0} />
        {#if marks.video.own}<UsersRound size={12} strokeWidth={2.25} aria-hidden="true" />{/if}
        {#if marks.video.text}<span>{marks.video.text}</span>{/if}
      </span>
    {/if}
  </span>
  <span class="name" {@attach tooltip({ content: name, whenClipped: true, disabled: (label ?? name) !== name })}>{name}</span>
  {#if kind !== undefined}<span class="kind">{kind}</span>{/if}
  {#if line}<span class="line">{@render line()}</span>{/if}
</svelte:element>

<style>
  .tile {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    padding: 0;
    border: 0;
    border-radius: var(--rounded-md);
    background: transparent;
    font: inherit;
    text-align: left;
    color: var(--c-black);
    cursor: pointer;
    isolation: isolate;
  }
  /* The state layer, a few px round the tile. */
  .tile::after {
    content: '';
    position: absolute;
    inset: -6px;
    border-radius: inherit;
    background: var(--c-black);
    opacity: 0;
    pointer-events: none;
  }
  .tile.still {
    cursor: default;
  }
  .tile:not(.still):hover::after,
  .tile.lit::after {
    opacity: var(--state-hover);
  }
  .tile:not(.still):active::after {
    opacity: var(--state-pressed);
  }
  .tile:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 6px;
  }
  .box {
    position: relative;
    display: block;
    width: 100%;
    aspect-ratio: 16 / 10;
    overflow: hidden;
    border-radius: var(--rounded);
  }
  /* No picture: the bare screen, as the Stimuli tiles draw it (ScreenThumb). */
  .box.plain {
    background: var(--c-lightgrey);
    box-shadow: inset 0 0 0 1px var(--c-faint);
  }
  .box.plain.dark {
    background: var(--c-darkgrey);
    box-shadow: none;
  }
  .box.add {
    display: grid;
    place-items: center;
    background: var(--c-lightgrey);
    color: var(--c-black);
  }
  /* The play badge's dark, as a chip: says what the file is without covering the picture. */
  .chip {
    position: absolute;
    left: 6px;
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 20px;
    padding: 0 7px;
    box-sizing: border-box;
    border-radius: 10px;
    background: rgb(15 23 42 / 0.7);
    color: var(--c-white);
    font-size: 11px;
    line-height: 20px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .chip.top {
    top: 6px;
  }
  .chip.bottom {
    bottom: 6px;
  }
  .mark {
    position: absolute;
    top: 6px;
    right: 6px;
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    border-radius: 50%;
    background: var(--c-white);
  }
  .note {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    padding: 0 8px;
    text-align: center;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .dark .note {
    color: var(--c-grey);
  }
  .name,
  .kind,
  .line {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .name {
    height: 18px;
    font-size: var(--text-md);
    line-height: 18px;
  }
  .kind {
    height: 16px;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
  .line {
    display: flex;
    align-items: center;
    gap: 5px;
    min-height: 16px;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .tile.small {
    gap: 0;
    width: 90px;
    border-radius: var(--rounded-field);
  }
  .tile.small::after {
    inset: -4px;
  }
  .tile.small:focus-visible {
    outline-offset: 4px;
  }
  .small .box {
    width: 90px;
    height: 60px;
    aspect-ratio: auto;
    margin-bottom: 4px;
  }
  .small .box.plain {
    background: var(--c-stage);
  }
  .small .name {
    height: 16px;
    font-size: var(--text-sm);
    line-height: 16px;
  }
  @media (pointer: coarse) {
    .tile.small {
      min-height: var(--hit-coarse);
    }
  }
</style>
