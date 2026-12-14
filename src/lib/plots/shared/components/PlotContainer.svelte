<script lang="ts" generics="K extends PlotType">
  import { getGazePlotterSession } from '$lib/session'
  import { usePlotHost } from '$lib/plots/shared/plotHost.svelte'
  import Plot from '$lib/plots/shared/host/Plot.svelte'
  import type { Rect } from '$lib/plots/shared/host/plotDriver.svelte'
  import type { Camera } from '$lib/shared/camera/camera.svelte'
  import type { GridItemMap, PlotType } from '$lib/workspace/grid/types'

  interface Props {
    item: GridItemMap[K]
    /** The plot's sheet on the board, board px: where the board draws it. */
    sheet: Rect
    /** The strip under the sheet, board px: where a plot that plays has its playback. */
    strip: Rect
    /** The board's camera, which a plot moves to bring itself into view. */
    camera: Camera
  }

  let { item, sheet, strip, camera }: Props = $props()
  const { engine, workspace } = getGazePlotterSession()

  // svelte-ignore state_referenced_locally
  const plot = usePlotHost({ item: () => item, engine, workspace, camera })
  // The input with the values synced plots share over it.
  const view = $derived(plot.view && plot.input && plot.view.hasData !== false ? { ...plot.view, input: plot.input } : null)
</script>

{#if view}
  <Plot {view} rect={sheet} {strip} host={plot.host} />
{/if}
