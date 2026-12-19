<!--
  The one plot host. On the board (a Board in the context) the plot is drawn
  by the board's surface at `rect` in board px, its playback control at
  `strip` under it, and this component is only their mirror: the elements that
  take the pointer, the focus and the playback's keyboard controls, laid over
  what is drawn. Outside a board (the export preview) it brings its own canvas
  and surface at `rect`'s size in CSS px, without playback.
-->
<script lang="ts">
  import type { PlotView } from '$lib/plots/definePlot'
  import { INERT_HOST, type PlotHost } from '../plotHost.svelte'
  import { createBoard, getBoard } from './board.svelte'
  import { usePlotDriver, type Rect } from './plotDriver.svelte'

  interface Props {
    view: PlotView
    /** Board px on the board; CSS px of its own canvas outside one (x and y ignored). */
    rect: Rect
    /** The strip under the sheet, board px, where a plot that plays has its playback; null off a board. */
    strip?: Rect | null
    host?: PlotHost
  }

  let { view, rect, strip = null, host = INERT_HOST }: Props = $props()

  const shared = getBoard()
  const board = shared ?? createBoard()
  const driver = usePlotDriver({
    view: () => view,
    rect: () => (shared ? rect : { x: 0, y: 0, width: rect.width, height: rect.height }),
    strip: () => (shared ? strip : null),
    host: () => host,
    board: () => board,
  })
</script>

{#snippet controls()}
  {#if driver.playback}
    {const control = $derived(driver.playback)}
    <button
      type="button"
      class="playback-control"
      style:left="{control.key.x}px"
      style:top="{control.key.y}px"
      style:width="{control.key.width}px"
      style:height="{control.key.height}px"
      aria-label={control.playing ? 'Pause' : 'Play'}
      aria-pressed={control.playing}
      aria-keyshortcuts="Space"
      disabled={control.disabled}
      onclick={control.toggle}
    ></button>
    <input
      type="range"
      class="playback-control"
      style:left="{control.track.x}px"
      style:top="{control.track.y}px"
      style:width="{control.track.width}px"
      style:height="{control.track.height}px"
      aria-label="Playback time"
      aria-valuetext={control.valueText}
      min={0}
      max={control.length > 0 ? control.length : 1}
      step={100}
      value={control.value}
      disabled={control.disabled}
      oninput={event => control.seek(Number(event.currentTarget.value))}
      onchange={control.commitTime}
      onkeydown={control.keydown}
      onkeyup={control.keyup}
    />
  {/if}
{/snippet}

{#if shared}
  <div class="plot-mirror" role="img" aria-label={driver.label} {@attach driver.mirror}></div>
  {#if strip && driver.playback}
    <div
      class="playback-mirror"
      style:top="{strip.y - rect.y}px"
      style:height="{strip.height}px"
      {@attach driver.stripMirror}
    >
      {@render controls()}
    </div>
  {/if}
{:else}
  <div
    class="plot-own"
    role="img"
    aria-label={driver.label}
    style:width="{rect.width}px"
    style:height="{rect.height}px"
    {@attach driver.mirror}
  >
    <canvas class="plot-canvas" aria-hidden="true" {@attach board.attach}></canvas>
  </div>
{/if}

<style>
  .plot-mirror {
    position: absolute;
    inset: 0;
  }

  /* Under the sheet, as wide: the playback strip. */
  .playback-mirror {
    position: absolute;
    left: 0;
    right: 0;
  }

  .plot-own {
    position: relative;
  }

  .plot-canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    display: block;
  }

  /* Over the drawn controls, unseen: the pointer goes through to the plot's
     hits; the keyboard and assistive technology reach them here. */
  .playback-control {
    position: absolute;
    margin: 0;
    padding: 0;
    border: 0;
    opacity: 0;
    pointer-events: none;
    appearance: none;
    background: transparent;
  }

  .playback-control:focus-visible {
    opacity: 1;
    outline: 2px solid var(--c-info);
    outline-offset: 2px;
    border-radius: 4px;
  }

  /* Only the outline shows: the range's own thumb and track never do. */
  .playback-control::-webkit-slider-thumb {
    appearance: none;
    opacity: 0;
  }

  .playback-control::-moz-range-thumb {
    opacity: 0;
    border: 0;
  }

  .playback-control::-moz-range-track {
    background: transparent;
  }
</style>
