<script lang="ts" module>
  import type { OutlineShape } from '$lib/data/types'

  /** One outline on the miniature: its shape, its AOI's colour, and the AOI's name written at its top left (none: unnamed). */
  export interface ThumbOutline {
    shape: OutlineShape
    color: string
    name?: string
  }
</script>

<script lang="ts">
  import Play from 'lucide-svelte/icons/play'
  import { INK, NOT_COUNTED_DASH, STAGE, THUMB_FILL_ALPHA, THUMB_WASH, VIDEO_BLANK, WHITE, FOCUS_STROKE, haloStroke } from './paint'
  import { stillOf } from '../stills.svelte'
  import { boundsOf, centreOf, cornerPoints } from '$lib/data/aois/shape'

  /**
   * A miniature of the stimulus picture with outlines drawn on it, each in
   * its AOI's colour: solid when they count, dashed when not, with the
   * AOI's name where one is given. With `crop` it shows the outlines' box
   * and 40 % around it, so a small outline reads. A video shows its middle
   * frame under a play badge.
   */
  interface Props {
    /** The stored picture or video; null when none is. */
    blob: Blob | null
    media: { width: number; height: number; kind: 'image' | 'video' }
    outlines: readonly ThumbOutline[]
    dashed: boolean
    /** Width in CSS pixels; the height follows the picture, at most three quarters of it. */
    width: number
    /** A fixed height (the strip's 68 px tiles); the picture is fitted inside. */
    height?: number | null
    /** Show the outlines' box with 40 % around it instead of the whole picture. */
    crop?: boolean
    /** The white wash that lets outlines read; off for a bare picture. */
    wash?: boolean
    /** Fill the box, cropping the picture (a column head), instead of fitting it whole. */
    fill?: boolean
    /** A video's play badge; off where the tile's corner chip says it (StimulusTile). */
    badge: boolean
  }

  /** The app's type face, for the names. */
  const NAME_FONT = 'Figtree, system-ui, sans-serif'

  let { blob, media, outlines, dashed, width, height = null, crop = false, wash = true, fill = false, badge }: Props = $props()

  /** The part of the picture shown, in medium pixels. */
  const view = $derived.by(() => {
    if (!crop || outlines.length === 0) return { x: 0, y: 0, w: media.width, h: media.height }
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const o of outlines) {
      const b = boundsOf(o.shape)
      x0 = Math.min(x0, b.left)
      x1 = Math.max(x1, b.right)
      y0 = Math.min(y0, b.top)
      y1 = Math.max(y1, b.bottom)
    }
    const w = (x1 - x0) * 1.4
    const h = (y1 - y0) * 1.4
    return { x: (x0 + x1) / 2 - w / 2, y: (y0 + y1) / 2 - h / 2, w, h }
  })

  const W = $derived(width)
  const H = $derived(height ?? Math.round(Math.min(W * 0.75, (W * media.height) / media.width)))
  let canvas = $state<HTMLCanvasElement | null>(null)
  const video = $derived(media.kind === 'video')
  const still = $derived(blob ? stillOf(blob, media.kind) : null)

  $effect(() => {
    const el = canvas
    if (!el) return
    const dpr = window.devicePixelRatio || 1
    el.width = W * dpr
    el.height = H * dpr
    const ctx = el.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    const v = view
    const scale = fill ? Math.max(W / v.w, H / v.h) : Math.min(W / v.w, H / v.h)
    const ox = (W - v.w * scale) / 2 - v.x * scale
    const oy = (H - v.h * scale) / 2 - v.y * scale
    const image = still?.bitmap ?? null
    ctx.fillStyle = video && still?.failed ? VIDEO_BLANK : STAGE
    ctx.fillRect(0, 0, W, H)
    if (image) {
      ctx.drawImage(image, ox, oy, media.width * scale, media.height * scale)
      if (wash) {
        ctx.fillStyle = THUMB_WASH
        ctx.fillRect(0, 0, W, H)
      }
    }
    for (const { shape, color } of outlines) {
      ctx.beginPath()
      if (shape.kind !== 'ellipse') {
        const pts = cornerPoints(shape)
        for (let i = 0; i < pts.length; i += 2) {
          const x = ox + pts[i] * scale
          const y = oy + pts[i + 1] * scale
          if (i === 0) ctx.moveTo(x, y)
          else ctx.lineTo(x, y)
        }
        ctx.closePath()
      } else {
        ctx.save()
        const c = centreOf(shape)
        ctx.translate(ox + c.x * scale, oy + c.y * scale)
        ctx.rotate(shape.angle)
        const w = (shape.u1 - shape.u0) * scale
        const h = (shape.v1 - shape.v0) * scale
        ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2)
        ctx.restore()
      }
      ctx.globalAlpha = THUMB_FILL_ALPHA
      ctx.fillStyle = color
      ctx.fill()
      ctx.globalAlpha = 1
      haloStroke(ctx, color, FOCUS_STROKE, dashed ? NOT_COUNTED_DASH : [])
    }
    // Names last, over every outline, each at its outline's top left on a white halo.
    ctx.font = `500 10px ${NAME_FONT}`
    ctx.textBaseline = 'top'
    ctx.lineJoin = 'round'
    for (const { shape, name } of outlines) {
      if (!name) continue
      const b = boundsOf(shape)
      const x = ox + b.left * scale + 3
      const y = oy + b.top * scale + 3
      ctx.lineWidth = 3
      ctx.strokeStyle = WHITE
      ctx.strokeText(name, x, y)
      ctx.fillStyle = INK
      ctx.fillText(name, x, y)
    }
  })
</script>

<span class="thumb" style:width="{W}px" aria-hidden="true">
  <canvas bind:this={canvas} style:width="{W}px" style:height="{H}px"></canvas>
  {#if video && badge}
    <span class="badge"><Play size={W < 120 ? 9 : 11} fill="currentColor" strokeWidth={0} /></span>
  {/if}
</span>

<style>
  .thumb {
    position: relative;
    display: block;
  }
  canvas {
    display: block;
    border-radius: var(--rounded);
  }
  /* A small dark disc with a play mark: says video without covering the picture. */
  .badge {
    position: absolute;
    left: 4px;
    bottom: 4px;
    display: grid;
    place-items: center;
    width: 18px;
    height: 18px;
    padding-left: 1px;
    box-sizing: border-box;
    border-radius: 50%;
    background: rgb(15 23 42 / 0.7);
    color: var(--c-white);
  }
</style>
