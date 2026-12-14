<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import type { AllGridTypes } from '$lib/workspace/grid'
  import { deriveItemView, itemExportProps, itemHighlights } from './view'
  import Plot from '$lib/plots/shared/host/Plot.svelte'
  import { INERT_HOST, type PlotHost } from '$lib/plots/shared/plotHost.svelte'

  /**
   * One figure exactly as it will export, scaled to fit its box: the plot's
   * sheet on a white page with the export margin around it. Drawn on its own
   * canvas at the device pixel ratio (DPI only scales output pixel density,
   * not layout, so this is layout-faithful) and CSS-scaled down to fit the
   * box's width and `maxHeight`.
   */
  interface Props {
    item: AllGridTypes
    margin: number
    maxHeight: number
  }

  let { item, margin, maxHeight }: Props = $props()
  const { engine, grid } = getGazePlotterSession()

  const view = $derived(deriveItemView(engine, item))
  const page = $derived(itemExportProps(item, grid, margin))
  const plot = $derived({ x: 0, y: 0, width: page.width - 2 * page.margin, height: page.height - 2 * page.margin })

  // The highlights the file carries; nothing else of the workspace reaches the preview.
  const host = $derived<PlotHost>({ ...INERT_HOST, highlights: () => itemHighlights(item) })

  let boxWidth = $state(0)
  const scale = $derived(Math.min(1, boxWidth > 0 ? boxWidth / page.width : 1, maxHeight / page.height))
</script>

<!-- Unpadded measure target, so the scaled figure never overflows. -->
<div class="box" bind:clientWidth={boxWidth}>
  {#if view}
    {#if boxWidth > 0}
      <div class="sheet" style:width="{page.width * scale}px" style:height="{page.height * scale}px">
        <div
          class="figure"
          style:width="{page.width}px"
          style:height="{page.height}px"
          style:padding="{page.margin}px"
          style:transform="scale({scale})"
        >
          <svelte:boundary>
            <Plot {view} rect={plot} {host} />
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
    box-sizing: border-box;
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
