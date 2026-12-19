<script lang="ts" module>
  /** One stimulus's tile: a ring of people out of a count, and two lines in words. */
  export interface EventTile {
    id: number
    name: string
    /** People the ring fills with, out of `of`. */
    have: number
    of: number
    /** The first line, in the ink of the text (or the warning's, `warn`). */
    first: string
    second: string
    /** Nothing here: the picture and the words recede. */
    faded: boolean
    warn?: boolean
  }
</script>

<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import { mediumOfCell, stimulusMedium } from '$lib/data/engine'
  import { ownVideos } from '$lib/data/library/ownScreens'
  import StimulusTile from '../StimulusTile.svelte'
  import { videoMarks, type MediaMarks } from '../screenTile'
  import StimulusTiles from '../StimulusTiles.svelte'
  import OutlineThumb from '../aoi-library/OutlineThumb.svelte'

  /**
   * Events across stimuli (E2, E4, and the pairing task without a
   * stimulus): every stimulus as the libraries' tile, under it a ring of
   * people and two lines saying who and how often. A tile opens its
   * stimulus. Inside the kit's Figure: the words are the caller's.
   */
  interface Props {
    tiles: readonly EventTile[]
    /** The rings' colour: one event's own, else the Events colour. */
    color: string
    onopen: (stimulus: number) => void
  }

  let { tiles, color, onopen }: Props = $props()
  const { engine } = getGazePlotterSession()

  const OWN: MediaMarks = { size: null, video: { own: true, text: '' } }

  /** A tile's picture: the stimulus's own, or the first participant's video of a stimulus of own videos; `own` a stimulus of own videos. */
  function pictureOf(stimulus: number) {
    const videos = ownVideos(engine, stimulus)
    const own = videos !== null
    const m = videos ? (videos.first === null ? null : mediumOfCell(engine, stimulus, videos.first)) : stimulusMedium(engine, stimulus)
    if (!m || m.kind === null) return { own, picture: null, marks: own ? OWN : null }
    return { own, picture: { blob: engine.files.getBlob(m.file), media: { width: m.width, height: m.height, kind: m.kind } }, marks: own ? OWN : videoMarks(m.kind, m.lengthUs) }
  }
</script>

<StimulusTiles>
  {#each tiles as tile (tile.id)}
    {const shown = $derived(pictureOf(tile.id))}
    <div class={['tile', tile.faded && 'faded']}>
      <StimulusTile
        name={tile.name}
        label="{tile.name}: {tile.first}, {tile.second}"
        thumb={shown.picture ? thumb : undefined}
        note={shown.picture ? undefined : shown.own ? 'No videos yet' : 'No picture or video'}
        marks={shown.marks}
        dark={shown.own && !shown.picture}
        line={ring}
        onclick={() => onopen(tile.id)}
      />
    </div>
    {#snippet thumb(width: number, height: number)}
      {#if shown.picture}<OutlineThumb blob={shown.picture.blob} media={shown.picture.media} outlines={[]} dashed={false} {width} {height} wash={false} fill badge={false} />{/if}
    {/snippet}
    {#snippet ring()}
      <svg class="ring" width="30" height="30" aria-hidden="true">
        <circle cx="15" cy="15" r="11" fill="none" stroke="var(--c-grey)" stroke-width="4" />
        {#if tile.have > 0 && tile.of > 0}
          <circle cx="15" cy="15" r="11" fill="none" stroke={color} stroke-width="4" pathLength="100" stroke-dasharray="{(Math.min(1, tile.have / tile.of) * 100).toFixed(2)} 100" transform="rotate(-90 15 15)" />
        {/if}
      </svg>
      <span class="words">
        <span class={['first', tile.warn && 'warn']}>{tile.first}</span>
        <span class="second">{tile.second}</span>
      </span>
    {/snippet}
  {/each}
</StimulusTiles>

<style>
  .tile {
    display: grid;
    min-width: 0;
  }
  /* Nothing here: the whole tile recedes, keeping its place. */
  .tile.faded {
    opacity: 0.5;
  }
  .ring {
    flex: none;
  }
  .words {
    display: flex;
    flex-direction: column;
    min-width: 0;
    line-height: 16px;
  }
  .first,
  .second {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .first {
    font-weight: 500;
    color: var(--c-black);
  }
  .first.warn {
    color: var(--c-warning);
  }
  .second {
    color: var(--c-darkgrey);
  }
</style>
