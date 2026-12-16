<script lang="ts">
  import { placedRegion, type Fit, type ScreenPx } from '$lib/data/media/placement'
  import type { Rect } from '$lib/data/media/mediaAlignment'

  /**
   * A placement rule drawn true to size, 72 by 40 px: the screen as a frame,
   * the picture where the rule puts this picture on this screen, so a tall
   * picture leaves room at the sides under Fit, and one larger than the
   * screen spills past it at its own size (clipped to the frame). Without a
   * known screen, a 16:9 one with the picture at its own proportions and
   * half the screen's height at its own size, so the rules still look apart;
   * the custom rule draws its rectangle, else a picture shifted off the
   * corner; `unknown` is a dashed screen with a question mark. Decorative:
   * the option's label says it.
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
  const on = $derived(screen ?? { width: 1920, height: 1080 })
  /** The screen fitted into the mark, with one px of room for the frame's line. */
  const k = $derived(Math.min((W - 2) / on.width, (H - 2) / on.height))
  const sx = $derived((W - on.width * k) / 2)
  const sy = $derived((H - on.height * k) / 2)
  const picture = $derived.by((): Rect | null => {
    if (fit === 'custom') return rect ?? { x: on.width * 0.18, y: on.height * 0.12, width: on.width * 0.5, height: on.height * 0.6 }
    if (screen) return placedRegion(fit, null, width, height, on)
    const h = on.height * 0.5
    return placedRegion(fit, null, (width / height) * h, h, on)
  })
  const clip = `mark-${crypto.randomUUID()}`
</script>

<svg width={W} height={H} viewBox="0 0 {W} {H}" aria-hidden="true">
  <defs>
    <clipPath id={clip}><rect x={sx} y={sy} width={on.width * k} height={on.height * k} /></clipPath>
  </defs>
  <rect class="screen" class:open={fit === 'unknown'} x={sx + 0.5} y={sy + 0.5} width={on.width * k - 1} height={on.height * k - 1} />
  {#if picture}
    <rect class="picture" clip-path="url(#{clip})" x={sx + picture.x * k} y={sy + picture.y * k} width={picture.width * k} height={picture.height * k} />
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
