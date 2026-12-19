<script lang="ts">
  import type { Check, SurfaceGroup } from '$lib/data/library/surfaces'
  import { ANY_SCREEN, pictureShare } from '../placementMark'
  import { originOf } from './coordinatesWords'

  /**
   * What a check is about, drawn small as it is known: the screen in its
   * true proportions, its real width, the eye before it, the pictures where
   * they lay on it (every way they were shown), the point gaze is counted
   * from and the way its axes run. What nobody has said yet is dashed, or a
   * question mark; gaze mapped onto a picture has the picture as its
   * surface. Decorative.
   */
  let { check, group }: { check: Check; group: SurfaceGroup } = $props()

  /** The screen, at most 32 by 22 px, its left edge in line with the words. */
  const screen = $derived.by(() => {
    const on = group.kind === 'picture' ? { width: 32, height: 22 } : (group.px ?? ANY_SCREEN)
    const k = Math.min(32 / on.width, (check.key === 'size' ? 18 : 22) / on.height)
    const width = on.width * k
    const height = on.height * k
    return { x: 4, y: (check.key === 'size' ? 11 : 15) - height / 2, width, height }
  })
  const right = $derived(screen.x + screen.width)
  const bottom = $derived(screen.y + screen.height)
  const middle = $derived({ x: screen.x + screen.width / 2, y: screen.y + screen.height / 2 })

  const pictures = $derived(check.key === 'placement' ? group.placements.flatMap(p => pictureShare(p.fit, p.rect, p.width, p.height, group.px) ?? []) : [])
  const origins = $derived(check.key === 'coordinates' ? group.coordinates.map(originOf) : [])
  const lost = $derived(check.key === 'placement' && check.state === 'unknown')
  const open = $derived(lost || (check.key === 'screen' && group.kind !== 'picture' && group.px === null))
  /** Its real width or the distance not said, or not of every stimulus. */
  const unmeasured = $derived(check.state !== 'known')
  const asks = $derived(lost || (check.key === 'coordinates' && origins.length === 0))
</script>

<svg width="34" height="30" viewBox="3 0 34 30" aria-hidden="true">
  {#if check.key === 'distance'}
    <circle class="ink" cx="9" cy="15" r="5.5" />
    <circle class="dot" cx="11.5" cy="15" r="2.2" />
    <path class={['measure', unmeasured && 'open']} d="M16 15 H34" />
    <path class="ink" d="M36 4 V26" />
  {:else}
    <rect class={['ink', open && 'open', pictures.length > 0 && 'under']} {...screen} rx="1" />
    {#if check.key === 'size'}
      <path class={['measure', unmeasured && 'open']} d="M{screen.x} {bottom + 6} H{right}" />
      <path class="measure" d="M{screen.x} {bottom + 3.5} V{bottom + 8.5} M{right} {bottom + 3.5} V{bottom + 8.5}" />
    {:else if check.key === 'placement'}
      {#each pictures as p, i (i)}
        <rect class={['fill', pictures.length > 1 && 'some']} x={screen.x + p.x * screen.width} y={screen.y + p.y * screen.height} width={p.width * screen.width} height={p.height * screen.height} />
      {/each}
      {#if check.state === 'needed'}
        <rect class="measure open" x={screen.x + screen.width * 0.22} y={screen.y + screen.height * 0.22} width={screen.width * 0.56} height={screen.height * 0.56} />
      {/if}
      <!-- Over a picture that reaches the screen's edge. -->
      {#if pictures.length > 0}<rect class="ink frame" {...screen} rx="1" />{/if}
    {:else if check.key === 'coordinates'}
      {#each origins as o, i (i)}
        {const x = $derived(screen.x + o.x * screen.width)}
        {const y = $derived(screen.y + o.y * screen.height)}
        <path class="axis" d="M{x} {y} H{x + screen.width * 0.36} M{x} {y} V{y + o.down * screen.height * 0.4}" />
        <circle class="dot" cx={x} cy={y} r="2.6" />
      {/each}
    {:else if group.kind === 'picture'}
      <path class="fill" d="M6 24 L15 12 L21 19 L26 14 L34 24 Z" />
    {:else}
      <path class="grid" d="{[0.25, 0.5, 0.75].map(t => `M${screen.x + t * screen.width} ${screen.y} V${bottom}`).join(' ')} {[1 / 3, 2 / 3].map(t => `M${screen.x} ${screen.y + t * screen.height} H${right}`).join(' ')}" />
    {/if}
    {#if asks}<text x={middle.x} y={middle.y + 4.5} text-anchor="middle">?</text>{/if}
  {/if}
</svg>

<style>
  svg {
    flex: none;
    display: block;
    /* The corner's dot reaches past the screen's edge, which lines up with the words. */
    overflow: visible;
    fill: none;
  }
  .ink {
    fill: var(--c-white);
    stroke: var(--c-black);
    stroke-width: 1.25;
  }
  .dot {
    fill: var(--c-black);
  }
  .measure {
    stroke: var(--c-black);
    stroke-width: 1.25;
  }
  /* Heavier than the frame, which it runs along from a corner. */
  .axis {
    stroke: var(--c-black);
    stroke-width: 2.25;
  }
  .grid {
    stroke: var(--c-midgrey);
  }
  .fill {
    fill: var(--c-faint);
  }
  /* Several ways at once: each shows through the others. */
  .fill.some {
    fill-opacity: 0.45;
  }
  /* Not said: as a picture without a place on its tile. */
  .open {
    stroke-dasharray: 3 2;
  }
  /* The frame's line is drawn once, over the pictures. */
  .under {
    stroke: none;
  }
  .frame {
    fill: none;
  }
  text {
    font-size: 13px;
    font-weight: 600;
    fill: var(--c-darkgrey);
  }
</style>
