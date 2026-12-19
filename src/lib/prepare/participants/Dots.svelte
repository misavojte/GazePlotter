<script lang="ts">
  import { CATEGORICAL_PALETTE } from '$lib/color/palettes'
  import type { Drawing } from './variableFigure'

  /**
   * One drawing of the Participants figures: a dot for each participant on
   * its line or scale, in the participants' colour or a group's. While some
   * people are marked the others fade. A dot says who it is on hover; it is
   * no tab stop, as the row it stands in names its people (`data-person`
   * tells that row which dot the pointer is on).
   */
  interface Props {
    drawing: Drawing
    /** The place of the group's colour; null: the participants' own. */
    group?: number | null
    marks: ReadonlySet<number> | null
  }

  let { drawing, group = null, marks }: Props = $props()
  const marked = $derived(marks ? drawing.dots.filter(d => marks.has(d.id)) : [])
</script>

{#snippet circles(dots: Drawing['dots'])}
  {#each dots as d, i (i)}
    <circle class={[d.ring && 'ring']} data-person={d.id} cx={d.x} cy={d.y} r={d.ring ? drawing.radius - 0.5 : drawing.radius}><title>{d.title}</title></circle>
  {/each}
{/snippet}

<svg width={drawing.width} height={drawing.height} style:--dot={group === null ? 'var(--c-participants)' : CATEGORICAL_PALETTE[group % CATEGORICAL_PALETTE.length]} aria-hidden="true">
  {#each drawing.lines as l, i (i)}<line class={l.kind} x1={l.x1} x2={l.x2} y1={l.y1} y2={l.y2} />{/each}
  <g class={[marks !== null && 'faded']}>{@render circles(drawing.dots)}</g>
  {#if marked.length > 0}<g>{@render circles(marked)}</g>{/if}
  {#each drawing.words as w, i (i)}<text class={[w.quiet && 'quiet']} x={w.x} y={w.y} text-anchor={w.anchor}>{w.text}</text>{/each}
</svg>

<style>
  svg {
    display: block;
    overflow: visible;
  }
  circle {
    fill: var(--dot);
    cursor: pointer;
  }
  .ring {
    fill: var(--c-canvas);
    stroke: color-mix(in srgb, var(--c-faint) 60%, var(--c-darkgrey));
  }
  g {
    transition: opacity var(--transition-fast) var(--ease-standard);
  }
  .faded {
    opacity: 0.2;
  }
  .base,
  .tick {
    stroke: var(--c-faint);
  }
  .median {
    stroke: var(--c-black);
    stroke-width: 2;
  }
  /* A word that crosses a line from its place to a lower word stays readable. */
  text {
    font-size: var(--text-sm);
    fill: var(--c-black);
    font-variant-numeric: tabular-nums;
    paint-order: stroke;
    stroke: var(--c-canvas);
    stroke-width: 5px;
    stroke-linejoin: round;
    pointer-events: none;
  }
  .quiet {
    fill: var(--c-darkgrey);
  }
</style>
