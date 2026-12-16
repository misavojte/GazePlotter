<script lang="ts">
  import { STAGE } from './aoi-library/paint'
  import { stillOf } from './stills.svelte'
  import { OFF_RGB, ON_RGB } from './stage'
  import type { ScreenPx } from '$lib/data/media/placement'
  import type { Rect } from './aoiOutlines'

  /** The screen's fill (--c-lightgrey) and edge. */
  const SCREEN_FILL = '#f4f4f8'
  const SCREEN_EDGE = '#b9bbc6'
  const DOT_R = 1.5
  const DOT_ALPHA = 0.75

  /**
   * A stimulus on a Stimuli tile: the screen it was shown on, in gaze
   * units, with the picture or video where people saw it, at its true
   * place and size. On a still picture `dots`, its fixations in gaze units,
   * are dark where they fall on the picture and orange where they fall off
   * it (Outside the stimulus). The screen is drawn only where its size is
   * known; elsewhere the picture and its fixations stand alone. A picture
   * whose placement nobody has said (`open`) is drawn dashed at its assumed
   * place, with every fixation dark: on or off it is not known yet.
   * Everything drawn is fitted together into the box, centred; with `clip`
   * the screen fills the box and what is beyond it is cut off.
   */
  interface Props {
    width: number
    height: number
    /** The screen, from 0 to its size; null where its size is unknown. */
    screen: ScreenPx | null
    /** Where the picture sat on the screen; null without one. */
    region: Rect | null
    /** The stored picture or video; null when none is. */
    picture: { blob: Blob | null; kind: 'image' | 'video' } | null
    dots: Float64Array | null
    open?: boolean
    clip?: boolean
  }

  let { width, height, screen, region, picture, dots, open = false, clip = false }: Props = $props()
  let canvas = $state<HTMLCanvasElement | null>(null)
  const still = $derived(picture?.blob ? stillOf(picture.blob, picture.kind) : null)

  /** The screen frame: the recordings' screen; with nothing else to draw, an empty 16 by 10 one. */
  const frame = $derived(screen ? screen : !region && !(dots && dots.length > 0) ? { width: 16, height: 10 } : null)

  /** What the box spans, in gaze units: the frame, the picture and, without a frame, the fixations. */
  const world = $derived.by(() => {
    let x0 = frame ? 0 : Infinity
    let y0 = frame ? 0 : Infinity
    let x1 = frame ? frame.width : -Infinity
    let y1 = frame ? frame.height : -Infinity
    if (region && !(clip && frame)) {
      x0 = Math.min(x0, region.x)
      y0 = Math.min(y0, region.y)
      x1 = Math.max(x1, region.x + region.width)
      y1 = Math.max(y1, region.y + region.height)
    }
    if (!frame && dots && dots.length > 0) {
      // Round a picture, at most a quarter of its size beyond each edge: one stray fixation does not shrink it.
      const lx = region ? region.x - region.width / 4 : -Infinity
      const hx = region ? region.x + (region.width * 5) / 4 : Infinity
      const ly = region ? region.y - region.height / 4 : -Infinity
      const hy = region ? region.y + (region.height * 5) / 4 : Infinity
      for (let i = 0; i < dots.length; i += 2) {
        x0 = Math.min(x0, Math.max(lx, dots[i]))
        x1 = Math.max(x1, Math.min(hx, dots[i]))
        y0 = Math.min(y0, Math.max(ly, dots[i + 1]))
        y1 = Math.max(y1, Math.min(hy, dots[i + 1]))
      }
    }
    return { x: x0, y: y0, width: Math.max(1e-9, x1 - x0), height: Math.max(1e-9, y1 - y0) }
  })

  $effect(() => {
    const el = canvas
    if (!el || width <= 0 || height <= 0) return
    const dpr = window.devicePixelRatio || 1
    el.width = Math.round(width * dpr)
    el.height = Math.round(height * dpr)
    const ctx = el.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    const w = world
    // Clear of the box's edges, so the screen's edge and the outermost dots show whole.
    const pad = frame ? 1 : DOT_R + 1
    const k = Math.min((width - 2 * pad) / w.width, (height - 2 * pad) / w.height)
    // Centred in the box: the corner marks sit over its corners, whatever the shape.
    const ox = (width - w.width * k) / 2 - w.x * k
    const oy = (height - w.height * k) / 2 - w.y * k
    if (frame) {
      const sw = frame.width
      const sh = frame.height
      ctx.fillStyle = SCREEN_FILL
      ctx.fillRect(ox, oy, sw * k, sh * k)
      ctx.strokeStyle = SCREEN_EDGE
      ctx.lineWidth = 1
      ctx.strokeRect(Math.round(ox) + 0.5, Math.round(oy) + 0.5, Math.round(sw * k) - 1, Math.round(sh * k) - 1)
    }
    if (region && picture) {
      const rx = ox + region.x * k
      const ry = oy + region.y * k
      const image = still?.bitmap ?? null
      if (image) ctx.drawImage(image, rx, ry, region.width * k, region.height * k)
      else {
        ctx.fillStyle = STAGE
        ctx.fillRect(rx, ry, region.width * k, region.height * k)
      }
    }
    if (region && open) {
      ctx.setLineDash([4, 3])
      ctx.strokeStyle = `rgb(${ON_RGB.join(', ')})`
      ctx.strokeRect(ox + region.x * k + 0.5, oy + region.y * k + 0.5, region.width * k - 1, region.height * k - 1)
      ctx.setLineDash([])
    }
    if (!dots || dots.length === 0) return
    const x1 = region ? region.x + region.width : -Infinity
    const y1 = region ? region.y + region.height : -Infinity
    const on = new Path2D()
    const off = new Path2D()
    for (let i = 0; i < dots.length; i += 2) {
      const gx = dots[i]
      const gy = dots[i + 1]
      const inside = open || region === null || (gx >= region.x && gx <= x1 && gy >= region.y && gy <= y1)
      const path = inside ? on : off
      const x = ox + gx * k
      const y = oy + gy * k
      path.moveTo(x + DOT_R, y)
      path.arc(x, y, DOT_R, 0, Math.PI * 2)
    }
    ctx.fillStyle = `rgba(${ON_RGB.join(', ')}, ${DOT_ALPHA})`
    ctx.fill(on)
    ctx.fillStyle = `rgba(${OFF_RGB.join(', ')}, ${DOT_ALPHA})`
    ctx.fill(off)
  })
</script>

<canvas bind:this={canvas} style:width="{width}px" style:height="{height}px" aria-hidden="true"></canvas>

<style>
  canvas {
    display: block;
  }
</style>
