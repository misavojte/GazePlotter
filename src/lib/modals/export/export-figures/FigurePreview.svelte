<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import type { AllGridTypes } from '$lib/workspace/grid'
  import { deriveItemView, itemExportProps, itemPlayback } from './view'
  import PlotViewFigure from '$lib/plots/shared/components/PlotViewFigure.svelte'

  /**
   * One figure exactly as it will export, scaled to fit its box: the
   * figure's workspace-derived size with the export margin carved out, on a
   * white sheet. Rendered at device pixel ratio (DPI only scales output
   * pixel density, not layout, so this is layout-faithful) and CSS-scaled
   * down to fit the box's width and `maxHeight`.
   */
  interface Props {
    item: AllGridTypes
    margin: number
    maxHeight: number
  }

  let { item, margin, maxHeight }: Props = $props()
  const { engine, grid } = getGazePlotterSession()

  const view = $derived(deriveItemView(engine, item))
  const exportProps = $derived(itemExportProps(item, grid, null, margin))

  let boxWidth = $state(0)
  const scale = $derived(Math.min(1, boxWidth > 0 ? boxWidth / exportProps.width : 1, maxHeight / exportProps.height))
</script>

<!-- Unpadded measure target, so the scaled figure never overflows. -->
<div class="box" bind:clientWidth={boxWidth}>
  {#if view}
    {#if boxWidth > 0}
      <div class="sheet" style:width="{exportProps.width * scale}px" style:height="{exportProps.height * scale}px">
        <div class="figure" style:width="{exportProps.width}px" style:height="{exportProps.height}px" style:transform="scale({scale})">
          <svelte:boundary>
            <PlotViewFigure {view} playback={itemPlayback(item)} width={exportProps.width} height={exportProps.height} margin={exportProps.margin} />
            {#snippet failed()}
              <p class="message">This figure could not be drawn.</p>
            {/snippet}
          </svelte:boundary>
        </div>
      </div>
    {/if}
  {:else}
    <p class="message">This figure has nothing to draw with its current settings.</p>
  {/if}
</div>

<style>
  .box {
    display: flex;
    justify-content: center;
    width: 100%;
  }
  /* The exported image as a sheet: white, a hairline, a soft M3 level-1 shadow. */
  .sheet {
    overflow: hidden;
    border-radius: 2px;
    background: var(--c-white);
    box-shadow:
      0 0 0 1px var(--c-border),
      0 1px 3px color-mix(in srgb, var(--c-black) 10%, transparent);
  }
  .figure {
    transform-origin: top left;
    background: var(--c-white);
    pointer-events: none;
  }
  .message {
    margin: 0;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
    text-align: center;
  }
</style>
