<script lang="ts">
  import { cm } from '$lib/data/library/format'

  /**
   * The eye before a screen, seen from the side: the screen in perspective
   * with its size in pixels above and in cm along its edges, the distance on
   * the line of sight, and one degree of view as a spot drawn to the scale
   * of the screen. What is not known is drawn dashed and as a question
   * mark. Drawn at the width it has, so its words never shrink.
   */
  interface Props {
    px: { width: number; height: number } | null
    mm: { width: number; height: number } | null
    distanceMm: number | null
    /** Pixels per degree, where it is known. */
    degree: number | null
    /** The screen's height in the drawing, px; smaller where several are drawn to one scale. */
    height?: number
    /** Written at the spot of one degree. */
    note?: string
    faded?: boolean
  }

  let { px, mm, distanceMm, degree, height = 230, note = '1°, to scale', faded = false }: Props = $props()

  let width = $state(0)
  /** Room kept at the left for the eye and the distance, at the right for the height in cm. */
  const LEFT = 48
  const RIGHT = 76
  const aspect = $derived(mm ? mm.width / mm.height : px ? px.width / px.height : 16 / 9)
  const g = $derived.by(() => {
    const ideal = height * aspect * 0.71
    const room = Math.max(80, width - LEFT - RIGHT - 84)
    const k = Math.min(1, room / ideal)
    const h = height * k
    const w = ideal * k
    const x0 = Math.min(Math.max(LEFT + 84, width * 0.46), width - RIGHT - w)
    const x1 = x0 + w
    const cy = h / 2 + 30
    const near = h / 2
    const far = h * 0.4
    const at = (t: number) => ({ x: x0 + w * t, half: far + (near - far) * t })
    const cx = x0 + w / 2
    return { x0, x1, cx, cy, near, far, at, spot: degree && px ? (degree / px.height) * h * 0.45 : 0, total: h + 74 }
  })
  const screen = $derived(`${g.x0},${g.cy - g.far} ${g.x1},${g.cy - g.near} ${g.x1},${g.cy + g.near} ${g.x0},${g.cy + g.far}`)
  const words = $derived(
    `The eye, ${distanceMm ? `${cm(distanceMm)} cm` : 'at an unknown distance'} from a screen of ${px ? `${px.width} by ${px.height} pixels` : 'unknown size in pixels'}, ${mm ? `${cm(mm.width)} by ${cm(mm.height)} cm` : 'unknown size in cm'}.${degree ? ` One degree of view is ${Math.round(degree)} pixels.` : ''}`
  )
</script>

<div class={['host', faded && 'faded']} bind:clientWidth={width}>
  {#if width > 0}
    <svg {width} height={g.total} role="img" aria-label={words}>
      <polygon class="face" points={screen} />
      {#each [1, 2, 3, 4, 5, 6, 7] as i (i)}
        {const c = $derived(g.at(i / 8))}
        <line class="grid" x1={c.x} x2={c.x} y1={g.cy - c.half} y2={g.cy + c.half} />
      {/each}
      {#each [1, 2, 3, 4, 5] as i (i)}
        <line class="grid" x1={g.x0} x2={g.x1} y1={g.cy - g.far + (2 * g.far * i) / 6} y2={g.cy - g.near + (2 * g.near * i) / 6} />
      {/each}
      <polygon class={['edge', !px && 'unknown']} points={screen} />
      {#if g.spot > 0}
        <path class="wedge" d="M{LEFT} {g.cy} L{g.cx} {g.cy - g.spot} V{g.cy + g.spot} Z" />
        <ellipse class="spot" cx={g.cx} cy={g.cy} rx={Math.max(1.5, g.spot * 0.75)} ry={Math.max(2, g.spot)} />
      {/if}
      <line class={['sight', !distanceMm && 'unknown']} x1={LEFT} x2={g.cx} y1={g.cy} y2={g.cy} />
      <circle class="eye" cx="34" cy={g.cy} r="13" />
      <circle class="pupil" cx="40" cy={g.cy} r="5" />
      <text x={(LEFT + g.x0) / 2} y={g.cy - 14} text-anchor="middle" class={[!distanceMm && 'open']}>{distanceMm ? `${cm(distanceMm)} cm` : '? cm'}</text>
      <text x={g.cx} y={g.cy - g.near - 12} text-anchor="middle" class={[!px && 'open']}>{px ? `${px.width} × ${px.height} px` : '? px'}</text>
      <path class="dim" d="M{g.x0} {g.cy + g.far + 12} L{g.x1} {g.cy + g.near + 12} M{g.x0} {g.cy + g.far + 7} v10 M{g.x1} {g.cy + g.near + 7} v10" />
      <text x={g.cx} y={g.cy + g.near + 34} text-anchor="middle" class={[!mm && 'open']}>{mm ? `${cm(mm.width)} cm` : '? cm'}</text>
      <path class="dim" d="M{g.x1 + 12} {g.cy - g.near} V{g.cy + g.near} M{g.x1 + 7} {g.cy - g.near} h10 M{g.x1 + 7} {g.cy + g.near} h10" />
      <text x={g.x1 + 21} y={g.cy + 5} class={[!mm && 'open']}>{mm ? `${cm(mm.height)} cm` : '? cm'}</text>
      {#if g.spot > 0}
        {#if g.x1 - g.x0 > 170}
          <path class="lead" d="M{g.cx + 3} {g.cy + 5} l14 {g.far * 0.42}" />
          <text class="degree" x={g.cx + 20} y={g.cy + g.far * 0.42 + 14}>{note}</text>
        {:else}
          <!-- No room on a small screen: under the line of sight. -->
          <text class="degree plain" x={(LEFT + g.x0) / 2} y={g.cy + 22} text-anchor="middle">{note}</text>
        {/if}
      {/if}
    </svg>
  {/if}
</div>

<style>
  .host {
    width: 100%;
  }
  .faded {
    opacity: 0.45;
  }
  svg {
    display: block;
  }
  text {
    font-size: var(--text-md);
    font-weight: 600;
    fill: var(--c-black);
    font-variant-numeric: tabular-nums;
  }
  text.open {
    fill: var(--c-darkgrey);
  }
  text.degree {
    fill: var(--c-warning);
    paint-order: stroke;
    stroke: var(--c-white);
    stroke-width: 4px;
  }
  text.plain {
    stroke: none;
  }
  .face {
    fill: var(--c-white);
  }
  .grid {
    stroke: var(--c-grey);
  }
  .edge,
  .eye {
    stroke: var(--c-black);
    stroke-width: 1.5;
  }
  .edge {
    fill: none;
  }
  .eye {
    fill: var(--c-white);
  }
  .pupil {
    fill: var(--c-black);
  }
  .unknown {
    stroke-dasharray: 5 4;
  }
  .dim {
    fill: none;
    stroke: var(--c-black);
  }
  .sight,
  .lead {
    fill: none;
    stroke: var(--c-stimuli);
    stroke-width: 1.5;
  }
  .wedge {
    fill: var(--c-stimuli);
    opacity: 0.3;
  }
  .spot {
    fill: var(--c-stimuli);
  }
</style>
