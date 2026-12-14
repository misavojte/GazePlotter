<script lang="ts" module>
  import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'

  /** Whether any stimulus of the study has a picture: without one anywhere, no overview shows picture slots at all. */
  export function anyPicture(engine: DataEngine): boolean {
    void engine.mediaVersion
    return engine.metadata?.media.fileLive.includes(1) ?? false
  }
</script>

<script lang="ts">
  import { useTooltipAction } from '$lib/tooltip'
  import { getGazePlotterSession } from '$lib/session'
  import { stimulusMedium } from '$lib/data/engine'
  import ImageOff from 'lucide-svelte/icons/image-off'
  import OutlineThumb from './aoi-library/OutlineThumb.svelte'

  /**
   * A stimulus's picture, small, for a column head: its image, or a video's
   * middle frame under a play badge, cropped to the box; for a stimulus
   * without one a quiet placeholder (shown only where some other stimulus
   * has a picture: see `anyPicture`). The name is the tooltip.
   */
  interface Props {
    stimulus: number
    name: string
    width: number
    height: number
  }

  let { stimulus, name, width, height }: Props = $props()
  const tooltipAction = useTooltipAction()
  const { engine } = getGazePlotterSession()
  const medium = $derived(stimulusMedium(engine, stimulus))
  const media = $derived(medium && medium.kind !== null ? { width: medium.width, height: medium.height, kind: medium.kind } : null)
  const blob = $derived(medium && media ? engine.files.getBlob(medium.file) : null)
</script>

<span class="thumb" style:width="{width}px" style:height="{height}px" use:tooltipAction={{ content: name }}>
  {#if !media}
    <ImageOff size={Math.min(16, height - 8)} strokeWidth={1.5} aria-hidden="true" />
  {:else}
    <OutlineThumb {blob} {media} shapes={[]} color="transparent" dashed={false} {width} {height} wash={false} fill />
  {/if}
</span>

<style>
  .thumb {
    display: grid;
    place-items: center;
    color: var(--c-faint);
    flex: none;
    overflow: hidden;
    border-radius: 4px;
    background: var(--c-grey);
  }
</style>
