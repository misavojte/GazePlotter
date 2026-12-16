<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import Figure from './kit/Figure.svelte'
  import { pxPerDegree, screenDegrees } from '$lib/data/media/screens'
  import { screenSummary } from './screenPage'

  /**
   * Beside the Screen page: the screen most recordings were measured on,
   * drawn twice as teaching material. In front, the screen with its size in
   * pixels and millimetres; from the side, the eye at the viewing distance
   * and the screen's width as an angle, with how many pixels one degree
   * spans at its centre. What is unknown is drawn dashed and named, so the
   * figure shows what is still missing for degrees of visual angle.
   */
  const { engine } = getGazePlotterSession()

  const summary = $derived.by(() => {
    void engine.mediaVersion
    const cells = untrack(() => engine.cells)
    return cells ? screenSummary(cells) : null
  })
  const screen = $derived(summary?.groups[0]?.screen ?? null)
  /** With more than one screen, the figure says whose it draws. */
  const whose = $derived(summary && summary.groups.length > 1 ? `The screen most recordings had, ${summary.groups[0].recordings.length} of ${summary.angle.of}` : 'The screen and the eye')

  /** Proportions of the drawing: the screen's own where its mm (else px) are known, else 16:9. */
  const aspect = $derived(screen?.mmFrom ? screen.widthMm / screen.heightMm : screen?.pxFrom ? screen.widthPx / screen.heightPx : 16 / 9)
  const FW = 260
  const fh = $derived(Math.round(FW / aspect))
  /** The side view: the eye left, the screen right, its height drawn to the same scale as the distance where both are known. */
  /** The viewing distance: typed, or the median of the eyes the tracker recorded. */
  const viewing = $derived(screen && screen.distanceMm > 0 ? screen.distanceMm : null)
  const SIDE_W = 300
  const side = $derived.by(() => {
    const eyeX = 24
    const screenX = SIDE_W - 24
    const run = screenX - eyeX
    const half = screen?.mmFrom && viewing ? Math.min(90, ((screen.widthMm / 2) * run) / viewing) : 60
    return { eyeX, screenX, half, cy: 100 }
  })
  const degree = $derived(screen && viewing ? pxPerDegree(screen) : null)
  const width = $derived(screen && viewing ? screenDegrees(screen) : null)

  const sizePx = $derived(screen?.pxFrom ? `${screen.widthPx} × ${screen.heightPx} px` : 'Size in px unknown')
  const sizeMm = $derived(screen?.mmFrom ? `${Math.round(screen.widthMm)} × ${Math.round(screen.heightMm)} mm` : 'Size in mm unknown')
  const distance = $derived(
    screen?.distanceFrom === 'tracker' ? (viewing ? `${Math.round(viewing)} mm, the median the tracker recorded` : 'Distance from the tracker, at every sample') : viewing ? `${Math.round(viewing)} mm` : 'Distance unknown'
  )
  const lead = $derived(
    degree !== null
      ? `${screen?.distanceFrom === 'tracker' ? 'At the median distance the tracker recorded, one' : 'Here one'} degree of visual angle spans about ${Math.round(degree)} px at the screen's centre, and the screen is ${width?.toFixed(1)}° wide. Degrees let you compare symbol sizes and fixation spreads across studies and screens.`
      : screen?.distanceFrom === 'tracker'
        ? 'The tracker recorded where the eyes were at every sample, so angles are measured from there.'
        : 'Degrees of visual angle need the screen size in pixels and millimetres, and the distance from the eyes.'
  )
</script>

<Figure title={whose} {lead} key="Dashed: not known yet. Seen from above, the screen's width makes the angle at the eye.">
  <div class="views">
    <svg class="front" width={FW + 40} height={fh + 56} viewBox="0 0 {FW + 40} {fh + 56}" role="img" aria-label="The screen from the front: {sizePx}, {sizeMm}">
      <rect class="screen" class:unknown={!screen?.pxFrom} x="20.5" y="8.5" width={FW} height={fh} />
      <text class="size" x={20 + FW / 2} y={8 + fh / 2} text-anchor="middle" dominant-baseline="middle">{sizePx}</text>
      <line class="dim" class:unknown={!screen?.mmFrom} x1="20" x2={20 + FW} y1={fh + 24} y2={fh + 24} />
      <line class="tick" x1="20.5" x2="20.5" y1={fh + 19} y2={fh + 29} />
      <line class="tick" x1={20.5 + FW} x2={20.5 + FW} y1={fh + 19} y2={fh + 29} />
      <text class="label" x={20 + FW / 2} y={fh + 44} text-anchor="middle">{sizeMm}</text>
    </svg>

    <svg class="side" width={SIDE_W} height="200" viewBox="0 0 {SIDE_W} 200" role="img" aria-label="Seen from above: the eye, {distance} from the screen{width ? `, which is ${width.toFixed(1)} degrees wide` : ''}">
      <line class="screen-edge" class:unknown={!screen?.mmFrom} x1={side.screenX} x2={side.screenX} y1={side.cy - side.half} y2={side.cy + side.half} />
      <line class="ray" x1={side.eyeX} y1={side.cy} x2={side.screenX} y2={side.cy - side.half} />
      <line class="ray" x1={side.eyeX} y1={side.cy} x2={side.screenX} y2={side.cy + side.half} />
      <line class="dim" class:unknown={!viewing && screen?.distanceFrom !== 'tracker'} x1={side.eyeX} x2={side.screenX} y1={side.cy} y2={side.cy} />
      <circle class="eye" cx={side.eyeX} cy={side.cy} r="7" />
      <circle class="pupil" cx={side.eyeX + 3} cy={side.cy} r="2.5" />
      <text class="label" x={(side.eyeX + side.screenX) / 2} y={side.cy - 8} text-anchor="middle">{distance}</text>
      {#if width}
        <text class="angle" x={side.eyeX + 30} y={side.cy + 24}>{width.toFixed(1)}°</text>
      {/if}
      {#if degree}
        <text class="label" x={side.screenX - 6} y={side.cy + side.half + 18} text-anchor="end">1° ≈ {Math.round(degree)} px</text>
      {/if}
    </svg>
  </div>
</Figure>

<style>
  .views {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 24px 40px;
    padding: 16px 0;
  }
  svg {
    display: block;
    overflow: visible;
  }
  .screen {
    fill: var(--c-white);
    stroke: var(--c-black);
    stroke-width: 1.5;
  }
  .screen-edge {
    stroke: var(--c-black);
    stroke-width: 4;
  }
  .unknown {
    stroke-dasharray: 4 4;
    stroke: var(--c-midgrey);
  }
  .dim,
  .tick {
    stroke: var(--c-darkgrey);
    stroke-width: 1;
  }
  .ray {
    stroke: var(--c-stimuli);
    stroke-width: 1.25;
  }
  .eye {
    fill: var(--c-white);
    stroke: var(--c-black);
    stroke-width: 1.5;
  }
  .pupil {
    fill: var(--c-black);
  }
  .size {
    font-size: var(--text-md);
    font-weight: 600;
    fill: var(--c-black);
  }
  .label {
    font-size: var(--text-sm);
    fill: var(--c-darkgrey);
    font-variant-numeric: tabular-nums;
  }
  .angle {
    font-size: var(--text-sm);
    font-weight: 600;
    fill: var(--c-stimuli);
  }
</style>
