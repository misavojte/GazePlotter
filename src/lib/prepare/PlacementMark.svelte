<script lang="ts">
  import type { Fit, ScreenPx } from '$lib/data/media/placement'
  import type { Rect } from '$lib/data/media/mediaAlignment'
  import { ANY_SCREEN, pictureShare } from './placementMark'

  /**
   * A placement rule drawn true to size, 72 by 40 px: the screen as a frame,
   * the picture where the rule puts this picture on this screen
   * (`pictureShare`), so a tall picture leaves room at the sides under Fit;
   * `unknown` is a dashed screen with a question mark. Decorative: the
   * option's label says it.
   */
  interface Props {
    fit: Fit
    /** The picture's size in its own pixels. */
    width: number
    height: number
    screen: ScreenPx | null
    /** The custom rule's rectangle, where one is set. */
    rect: Rect | null
  }

  let { fit, width, height, screen, rect }: Props = $props()

  const W = 72
  const H = 40
  const on = $derived(screen ?? ANY_SCREEN)
  /** The screen fitted into the mark, with one px of room for the frame's line. */
  const k = $derived(Math.min((W - 2) / on.width, (H - 2) / on.height))
  const sx = $derived((W - on.width * k) / 2)
  const sy = $derived((H - on.height * k) / 2)
  const picture = $derived(pictureShare(fit, rect, width, height, screen))
</script>

<svg width={W} height={H} viewBox="0 0 {W} {H}" aria-hidden="true">
  <rect class={['screen', fit === 'unknown' && 'open']} x={sx + 0.5} y={sy + 0.5} width={on.width * k - 1} height={on.height * k - 1} />
  {#if picture}
    <rect class="picture" x={sx + picture.x * on.width * k} y={sy + picture.y * on.height * k} width={picture.width * on.width * k} height={picture.height * on.height * k} />
  {:else if fit === 'unknown'}
    <text x={W / 2} y={H / 2 + 6} text-anchor="middle">?</text>
  {/if}
</svg>

<style>
  .screen {
    fill: var(--c-white);
    stroke: var(--c-faint);
  }
  .open {
    stroke-dasharray: 4 3;
  }
  text {
    font-size: 18px;
    font-weight: 600;
    fill: var(--c-darkgrey);
  }
  .picture {
    fill: var(--c-faint);
  }
</style>
