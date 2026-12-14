<script lang="ts">
  import { ownVideos } from '$lib/data/library/ownScreens'
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { mediumOfCell, stimulusMedium } from '$lib/data/engine'
  import { mediaWord, plural } from '$lib/data/library/format'
  import { fixationCount, stimulusFixations } from './aoiOutlines'
  import { shareInside } from './stage'
  import StimulusTile from './StimulusTile.svelte'
  import StimulusTiles from './StimulusTiles.svelte'
  import { allowFileDrag, carriesFiles } from '$lib/workspace/fileDrop.svelte'

  /**
   * The Stimuli library's right side while its list shows: every stimulus
   * as a tile, in list order, the same tiles as the AOIs' All stimuli. The
   * thumbnail carries the stimulus's fixations, so a picture missing or
   * placed off its fixations shows without opening each; the second line
   * says how many fixations it has and how many of them land on the
   * picture (the same share its stage shows). A stimulus of each
   * participant's own video is a stack: the first participant with a video
   * in front, with their fixations, and a pill with how many people, or
   * how many videos are missing. Pointing at a row lights its
   * tile and the other way round (`lit`, `onhover`). A tile opens its
   * stimulus. Pictures, videos and AOI files dropped here are added
   * (`ondropfiles`): on a tile, all for its stimulus; elsewhere, each where
   * its name says.
   */
  interface Props {
    stimuli: readonly { id: number; name: string }[]
    lit: number | null
    onhover: (id: number | null) => void
    onopen: (id: number) => void
    /** Files dropped, and the stimulus whose tile took them (null: between the tiles). */
    ondropfiles: (files: File[], stimulus: number | null) => void
  }

  let { stimuli, lit, onhover, onopen, ondropfiles }: Props = $props()
  const { engine } = getGazePlotterSession()

  /** The fixations drawn on a thumbnail: enough to show where they fall. */
  const THUMB_DOTS = 1500

  interface Tile {
    id: number
    name: string
    picture: { file: number; width: number; height: number; kind: 'image' | 'video' } | null
    dots: Float64Array | null
    line: string
    /** What the box says without a picture. */
    empty?: string
    /** Each participant's own video: the tile is a stack, the first participant's video in front. */
    own: { people: number; missing: number } | null
  }

  /** Fixations into a medium's own pixels, which its picture fills in the thumbnail. */
  function inPixels(sample: Float64Array, medium: { width: number; height: number }, region: { x: number; y: number; width: number; height: number }) {
    const sx = medium.width / region.width
    const sy = medium.height / region.height
    const dots = new Float64Array(sample.length)
    for (let i = 0; i < sample.length; i += 2) {
      dots[i] = (sample[i] - region.x) * sx
      dots[i + 1] = (sample[i + 1] - region.y) * sy
    }
    return dots
  }

  /** What each tile shows, read once per data change. */
  const tiles = $derived.by((): Tile[] => {
    void engine.metadata
    const cells = untrack(() => engine.cells)
    return stimuli.map(({ id, name }): Tile => {
      const m = stimulusMedium(engine, id)
      const fixations = cells ? fixationCount(cells, id) : 0
      const words = fixations === 0 ? 'No fixations' : plural(fixations, 'fixation', 'fixations')
      const own = ownVideos(engine, id)
      if (own) {
        // The first participant with a video, with their own fixations.
        const first = own.first === null ? null : mediumOfCell(engine, id, own.first)
        if (!first || first.kind === null || !cells) return { id, name, picture: null, dots: null, line: words, empty: 'No videos yet', own }
        const dots = first.region ? inPixels(stimulusFixations(cells, id, THUMB_DOTS, own.first).points, first, first.region) : null
        return { id, name, picture: { file: first.file, width: first.width, height: first.height, kind: first.kind }, dots, line: words, own }
      }
      const region = m?.region ?? null
      if (!m || m.kind === null || !region || !cells) return { id, name, picture: null, dots: null, line: words, own: null }
      // The share as its stage reads it: the same evenly thinned fixations.
      const share = shareInside(stimulusFixations(cells, id).points, region)
      const dots = inPixels(stimulusFixations(cells, id, THUMB_DOTS).points, m, region)
      const on = share === null ? '' : `, ${Math.round(share * 100)}% on the ${mediaWord([m.kind])}`
      return { id, name, picture: { file: m.file, width: m.width, height: m.height, kind: m.kind }, dots, line: `${words}${on}`, own: null }
    })
  })
</script>

<div
  class="overview"
  role="presentation"
  ondragover={allowFileDrag}
  ondrop={e => {
    if (!carriesFiles(e)) return
    e.preventDefault()
    const files = [...(e.dataTransfer?.files ?? [])]
    const tile = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-stimulus]') : null
    if (files.length > 0) ondropfiles(files, tile ? Number(tile.dataset.stimulus) : null)
  }}
>
  <StimulusTiles>
    {#each tiles as tile (tile.id)}
      <div class="drop" data-stimulus={tile.id}>
      <StimulusTile
        name={tile.name}
        label={tile.own ? `${tile.name}, ${tile.own.missing > 0 ? `${tile.own.missing} of ${tile.own.people} videos missing` : `${tile.own.people} people, each their own video`}` : undefined}
        own={tile.own}
        picture={tile.picture ? { blob: engine.files.getBlob(tile.picture.file), media: tile.picture } : null}
        empty={tile.empty}
        dots={tile.dots}
        lit={lit === tile.id}
        line={tileLine}
        onclick={() => onopen(tile.id)}
        onhover={on => onhover(on ? tile.id : null)}
      />
      </div>
      {#snippet tileLine()}{tile.line}{/snippet}
    {/each}
  </StimulusTiles>
</div>

<style>
  .overview {
    flex: 1;
    min-height: 0;
  }

  /* A tile's stimulus for a drop, out of the grid's way. */
  .drop {
    display: contents;
  }
</style>
