<script lang="ts" module>
  import type { MenuItem } from '$lib/context-menu'

  /** The line above the tiles: what is not known of some pictures' placement, with the menu that answers it, or the way to the Screen page. */
  export type Placing = { text: string; items: MenuItem[] } | { text: string; onscreen: () => void }
</script>

<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { count } from '$lib/data/library/format'
  import { screenTile, seenLine } from './screenTile'
  import Figure from './kit/Figure.svelte'
  import ScreenThumb from './ScreenThumb.svelte'
  import StimulusTile from './StimulusTile.svelte'
  import StimulusTiles from './StimulusTiles.svelte'
  import MenuButton from './kit/MenuButton.svelte'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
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
   * its name says. While it matters how the experiment showed some pictures
   * and nobody has said, one line above the tiles asks, and its menu answers
   * for all of them (`placing`).
   */
  interface Props {
    stimuli: readonly { id: number; name: string }[]
    placing: Placing | null
    lit: number | null
    onhover: (id: number | null) => void
    onopen: (id: number) => void
    /** Files dropped, and the stimulus whose tile took them (null: between the tiles). */
    ondropfiles: (files: File[], stimulus: number | null) => void
  }

  let { stimuli, placing, lit, onhover, onopen, ondropfiles }: Props = $props()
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
    lead="The frame is the screen, when its size is known. A dot is a fixation; orange ones fell off the picture and count as Outside the stimulus."
    key="Each ring fills with the people who saw that stimulus, out of all {count(roster)}. People saw some stimuli longer than others, and longer viewing means more fixations."
  >
    {#if placing}
      <div class="placing">
        <svg class="mark" width="10" height="20" viewBox="0 0 10 20" aria-hidden="true"><circle cx="5" cy="10" r="3.6" /></svg>
        <p>{placing.text}</p>
        <div class="way">
          {#if 'items' in placing}
            <MenuButton label="Choose" items={placing.items} />
          {:else}
            <span class="link"><PaneEditLink flush onclick={placing.onscreen}>Set the screen…</PaneEditLink></span>
          {/if}
        </div>
      </div>
    {/if}
    <StimulusTiles>
      {#each tiles as tile (tile.id)}
        {@const screen = tile.screen}
        <div class="drop" data-stimulus={tile.id}>
          <StimulusTile
            name={tile.name}
            label={tile.label}
            note={tile.note}
            dark={screen === null}
            marks={tile.marks}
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

  .placing {
    display: flex;
    align-items: flex-start;
    gap: 10px;
    margin-bottom: 24px;
    padding: 12px 12px 12px 14px;
    border-radius: var(--rounded-md);
    background: var(--c-white);
  }
  .placing p {
    flex: 1;
    min-width: 0;
    margin: 0;
    padding: 5px 0;
    font-size: var(--text-md);
    line-height: 20px;
  }
  .way {
    flex: none;
  }
  .link {
    display: block;
    padding: 5px 0;
  }
  /* A phone: the action under the text, not beside a narrow column of it. */
  @container library (max-width: 480px) {
    .placing {
      flex-wrap: wrap;
      row-gap: 0;
    }
    .placing p {
      flex-basis: calc(100% - 24px);
    }
    .way {
      margin-left: 20px;
    }
  }
  .mark {
    flex: none;
    margin-top: 5px;
  }
  .mark circle {
    fill: none;
    stroke: var(--c-warning);
    stroke-width: 2;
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
