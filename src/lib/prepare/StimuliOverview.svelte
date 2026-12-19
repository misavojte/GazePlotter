<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { count } from '$lib/data/library/format'
  import { screenTile, seenLine } from './screenTile'
  import Figure from './kit/Figure.svelte'
  import MarkKey from './kit/MarkKey.svelte'
  import ScreenThumb from './ScreenThumb.svelte'
  import StimulusTile from './StimulusTile.svelte'
  import StimulusTiles from './StimulusTiles.svelte'
  import CheckBand from './surfaces/CheckBand.svelte'
  import CheckMark from './surfaces/CheckMark.svelte'
  import { groupTitle, sharesStimuli } from './surfaces/surfaceWords'
  import Button from '$lib/shared/components/Button.svelte'
  import type { Check, SurfaceGroup } from '$lib/data/library/surfaces'
  import { allowFileDrag, carriesFiles } from '$lib/workspace/fileDrop.svelte'

  /**
   * The Stimuli library's right side while its list shows: what people saw,
   * every stimulus as a tile in list order, under the surface it was shown
   * on. Over each surface's tiles stand its checks (`CheckBand`): what is
   * known of the screen, the eyes and the placement, and what is not. One
   * screen for all needs no heading; several say what is on each, and where
   * the same stimuli were on several screens the checks come first and the
   * tiles once.
   * A tile is the screen with the picture or video at its true place and
   * size; on a still picture its fixations, dark on the picture and orange
   * off it (Outside the stimulus). An orange ring marks one whose placement
   * nobody has said. Under the name, a ring fills with the people recorded
   * on it, out of everyone, beside how long each of them saw it. Pointing at a row lights
   * its tile and the other way round, and pointing at a check lights the
   * stimuli it is still open on (`lit`, `onpoint`). A tile opens its
   * stimulus. Pictures, videos and AOI files dropped here are added
   * (`ondropfiles`): on a tile, all for its stimulus; elsewhere, each where
   * its name says.
   */
  interface Props {
    stimuli: readonly { id: number; name: string }[]
    groups: readonly SurfaceGroup[]
    /** The stimuli whose placement nobody has said. */
    unplaced: ReadonlySet<number>
    oncheck?: (group: SurfaceGroup, check: Check) => void
    lit: ReadonlySet<number> | null
    onpoint: (ids: readonly number[] | null) => void
    onopen: (id: number) => void
    /** Files dropped, and the stimulus whose tile took them (null: between the tiles). */
    ondropfiles: (files: File[], stimulus: number | null) => void
  }

  let { stimuli, groups, unplaced, oncheck = () => undefined, lit, onpoint, onopen, ondropfiles }: Props = $props()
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

  /** More tiles than this fold under a surface that is one of several. */
  const FOLD_OVER = 8
  const FOLDED = 4
  let unfolded = $state.raw<ReadonlySet<string>>(new Set())

  /** The tiles by surface, in list order; those of no surface last. Where surfaces share stimuli, all their tiles stand once, after every surface's checks. */
  const sections = $derived.by(() => {
    if (groups.length < 2 || sharesStimuli(groups)) return [...groups.map(group => ({ key: group.key, group, tiles: [] as typeof tiles })), { key: 'all', group: null, tiles }]
    const placed = new Set(groups.flatMap(g => g.stimuli))
    const rest = tiles.filter(t => !placed.has(t.id))
    return [
      ...groups.map(group => ({ key: group.key, group, tiles: tiles.filter(t => group.stimuli.includes(t.id)) })),
      ...(rest.length > 0 ? [{ key: 'rest', group: null, tiles: rest }] : []),
    ]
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
  <Figure title="What people saw" lead="Each tile is one stimulus with its fixations over it.{tiles.some(t => unplaced.has(t.id)) ? ' Dashed: its place on the screen is not known.' : ''} Pick one to open it.">
    {#snippet control()}{#if tiles.some(t => t.screen?.dots?.length)}<MarkKey keys={[{ shape: 'dot', label: 'Fixation' }, { shape: 'dot', colour: 'var(--c-stimuli)', label: 'Off the picture' }]} />{/if}{/snippet}
    {#each sections as { key, group, tiles }, i (key)}
      {const folded = $derived(group !== null && tiles.length > FOLD_OVER && !unfolded.has(key))}
      <section class={[i > 0 && (group !== null || key === 'rest') && 'next']}>
        {#if group}
          {#if groups.length > 1}<h3>{groupTitle(group, groups)}</h3>{/if}
          <CheckBand {group} onopen={check => oncheck(group, check)} onpoint={check => onpoint(check?.stimuli ?? null)} />
        {/if}
        {#if tiles.length > 0}
          <div class="tiles">{@render grid(folded ? tiles.slice(0, FOLDED) : tiles)}</div>
          {#if folded}<div class="all"><Button size="sm" onclick={() => (unfolded = new Set([...unfolded, key]))}>Show all {count(tiles.length)}</Button></div>{/if}
        {/if}
      </section>
    {/each}
  </Figure>
</div>

{#snippet openMark()}<CheckMark state="needed" />{/snippet}

{#snippet grid(shown: typeof tiles)}
  <StimulusTiles>
    {#each shown as tile (tile.id)}
      {const screen = $derived(tile.screen)}
      <div class="drop" data-stimulus={tile.id}>
        <StimulusTile
          name={tile.name}
          label={tile.label}
          note={tile.note}
          dark={screen === null}
          marks={tile.marks}
          lit={lit?.has(tile.id)}
          onclick={() => onopen(tile.id)}
          onhover={on => onpoint(on ? [tile.id] : null)}
          thumb={screen ? tileScreen : undefined}
          line={tilePeople}
          mark={unplaced.has(tile.id) ? openMark : undefined}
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
            open={unplaced.has(tile.id)}
          />
        {/if}
      {/snippet}
      {#snippet tilePeople()}
        {const words = $derived(`${count(tile.people.length)} of ${count(roster)} people`)}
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
{/snippet}

<style>
  .overview {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-height: 0;
  }

  /* Between surfaces: a rule and room, so each one's checks go with its own tiles. */
  .next {
    margin-top: 32px;
    padding-top: 24px;
    border-top: 1px solid var(--c-border);
  }
  h3 {
    margin: 0 0 12px;
    font-size: var(--text-md);
    font-weight: 600;
    line-height: 20px;
  }
  .tiles {
    margin-top: 24px;
  }
  .all {
    margin-top: 16px;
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
    stroke: var(--c-darkgrey);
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
