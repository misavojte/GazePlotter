<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { count } from '$lib/data/library/format'
  import { screenTile, seenLine } from './screenTile'
  import Figure from './kit/Figure.svelte'
  import ScreenThumb from './ScreenThumb.svelte'
  import StimulusTile from './StimulusTile.svelte'
  import StimulusTiles from './StimulusTiles.svelte'
  import { allowFileDrag, carriesFiles } from '$lib/workspace/fileDrop.svelte'

  /**
   * The Stimuli library's right side while its list shows: what people saw,
   * every stimulus as a tile in list order. A tile is the screen in the eye
   * tracker's coordinates with the picture or video at its true place and
   * size; on a still picture its fixations, dark on the picture and orange
   * off it (Outside the stimulus). Under the name, one line says what the
   * stimulus is, and a ring fills with the people recorded on it, out of
   * everyone, beside how long each of them saw it. Pointing at a row lights
   * its tile and the other way round (`lit`, `onhover`). A tile opens its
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

  /** The people ring: its radius and stroke, in px. */
  const RING_R = 11
  const RING_C = 2 * Math.PI * RING_R

  const roster = $derived(engine.metadata?.participants.order.length ?? 0)

  /** What each tile shows, read once per data change. */
  const tiles = $derived.by(() => {
    void engine.metadata
    void engine.files.version
    const cells = untrack(() => engine.cells)
    return stimuli.map(({ id, name }) => screenTile(engine, cells, id, name))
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
  <Figure
    title="What people saw"
    lead="Each picture sits where people saw it, in a frame for the screen when the recordings give its size. A dot is a fixation; orange ones fell off the picture and count as Outside the stimulus."
    key="Each ring fills with the people who saw that stimulus, out of all {count(roster)}. People saw some stimuli longer than others, and longer viewing means more fixations."
  >
    <StimulusTiles>
      {#each tiles as tile (tile.id)}
        {@const screen = tile.screen}
        <div class="drop" data-stimulus={tile.id}>
          <StimulusTile
            name={tile.name}
            label={tile.label}
            note={tile.note}
            dark={screen === null}
            chip={tile.chip}
            lit={lit === tile.id}
            onclick={() => onopen(tile.id)}
            onhover={on => onhover(on ? tile.id : null)}
            thumb={screen ? tileScreen : undefined}
            line={tilePeople}
          />
        </div>
        {#snippet tileScreen(width: number, height: number)}
          {#if screen}
            <ScreenThumb
              {width}
              {height}
              screen={screen.size}
              region={screen.region}
              picture={screen.picture ? { blob: engine.files.getBlob(screen.picture.file), kind: screen.picture.kind } : null}
              dots={screen.dots}
            />
          {/if}
        {/snippet}
        {#snippet tilePeople()}
          {@const words = `${count(tile.people.length)} of ${count(roster)} people`}
          <span class="people">
            <svg class="ring" width="30" height="30" viewBox="0 0 30 30" role="img" aria-label="{words} saw it">
              <circle class="track" cx="15" cy="15" r={RING_R} />
              <circle class="fill" cx="15" cy="15" r={RING_R} stroke-dasharray="{roster > 0 ? (tile.people.length / roster) * RING_C : 0} {RING_C}" transform="rotate(-90 15 15)" />
            </svg>
            <span class="words"><span class="who">{words}</span><span>{seenLine(tile.seen)}</span></span>
          </span>
        {/snippet}
      {/each}
    </StimulusTiles>
  </Figure>
</div>

<style>
  .overview {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }

  /* A tile's stimulus for a drop, out of the grid's way. */
  .drop {
    display: contents;
  }

  .people {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .ring {
    flex: none;
  }
  .ring circle {
    fill: none;
    stroke-width: 4;
  }
  .track {
    stroke: var(--c-grey);
  }
  .fill {
    stroke: var(--c-stimuli);
  }
  .words {
    display: flex;
    flex-direction: column;
    min-width: 0;
    line-height: 16px;
  }
  .words > span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .who {
    font-weight: 500;
    color: var(--c-black);
  }
</style>
