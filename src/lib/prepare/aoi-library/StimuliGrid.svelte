<script lang="ts">
  import Check from 'lucide-svelte/icons/check'
  import { shapeAt } from '$lib/data/aois/outlines'
  import { andList, count } from '$lib/data/library/format'
  import { countByWord, hitsWord } from '$lib/data/library/words'
  import Figure from '../kit/Figure.svelte'
  import StimulusTile from '../StimulusTile.svelte'
  import { videoMarks } from '../screenTile'
  import StimulusTiles from '../StimulusTiles.svelte'
  import OutlineThumb, { type ThumbOutline } from './OutlineThumb.svelte'
  import { getLibraryUi } from './ui.svelte'
  import { isOn } from './steps'
  import type { LibraryAoi, LibraryStimulus } from './libraryData'

  /**
   * The AOIs on every stimulus (All stimuli), as tiles: the picture with
   * each AOI's outlines in its colour and its name; a line saying how the
   * AOIs there are defined (drawn on the picture, moving with the video, on
   * each person's video, or the file's marks without an outline); then one
   * square per AOI in its colour, at most eight then "+N". An AOI's colour is
   * its name's, the same on every stimulus. With an AOI open, each tile
   * draws only its outlines (dashed when they do not count), and the last
   * line says what hits it there: a check in its colour, then "Tobii
   * marks", "Outlines" or "Tobii marks & outlines", the check filled when
   * what the AOI counts hits there, hollow when only what it does not count
   * does. While a Join runs, from its first step, each tile draws only
   * the AOIs picked, says which of them are on it, and its last line sums
   * their squares into the one AOI they become (in the colour of the one
   * joined into; hollow while none is chosen). A tile opens the stimulus
   * in the host's picker (one scope); the open screen stays.
   */
  const ui = getLibraryUi()
  const open = $derived(ui.openAoi)
  const join = $derived(ui.join)
  /** The AOIs a running Join picked, in list order. */
  const picked = $derived(join ? ui.items.filter(a => join.picked.includes(a.id)) : [])
  /** The colour of the AOI they become: the one joined into, a new name's neutral ink, or null while none is chosen. */
  const into = $derived(join === null || join.into === null ? null : typeof join.into === 'number' ? (ui.item(join.into)?.color ?? null) : 'var(--c-darkgrey)')
  const NUMBER_WORDS = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']

  /** Squares on one line before "+N": as many as fit a tile with "+NN" beside them. */
  const SQUARES = 8

  interface Tile {
    stimulus: LibraryStimulus
    /** The AOIs on it, in list order. */
    aois: readonly LibraryAoi[]
    outlines: readonly ThumbOutline[]
    /** How its AOIs are defined, in words. */
    how: string
    own: boolean
  }

  /** How the AOIs `aois` are defined on stimulus `s`; in a Join, which of the picked ones are on it. */
  function howOn(s: LibraryStimulus, aois: readonly LibraryAoi[], own: boolean): string {
    if (join) {
      if (picked.length === 0) return 'Pick AOIs in the list'
      if (aois.length === 0) return 'None of them here'
      if (aois.length === picked.length) return picked.length === 2 ? 'Both here' : 'All of them here'
      return `Only ${andList(aois.map(a => a.name))}`
    }
    if (aois.length === 0) return open ? `${open.name} is not on it` : 'No AOIs'
    if (own) return "On each person's video"
    if (aois.some(a => a.outlined.includes(s.id))) return s.media?.kind === 'video' ? 'Moves with the video' : 'Drawn on the picture'
    return 'From the file, no outline'
  }

  const tiles = $derived.by(() => {
    void ui.version
    return ui.stimuli.map((s): Tile => {
      const own = ui.data.screens(s.id).length > 0
      const aois = (join ? picked : open ? [open] : ui.items).filter(a => isOn(a, s.id))
      // A video shows its middle frame, so its outlines are drawn as they stand there.
      const at = s.media?.kind === 'video' ? (s.media.durationUs ?? 0) / 2 : 0
      const outlines: ThumbOutline[] = []
      if (s.media && !own) {
        for (const a of aois) {
          ui.data.outlines(s.id, a.name).forEach((track, i) => outlines.push({ shape: shapeAt(track, at), color: a.color, name: (open && !join) || i > 0 ? undefined : a.name }))
        }
      }
      return { stimulus: s, aois, outlines, how: howOn(s, aois, own), own }
    })
  })

  /** An AOI on two or more stimuli, the one on most: the lead's example of one name across stimuli. */
  const shared = $derived(
    ui.items.reduce<{ name: string; on: number } | null>((best, a) => {
      const on = ui.stimuli.filter(s => isOn(a, s.id)).length
      return on > 1 && (!best || on > best.on) ? { name: a.name, on } : best
    }, null)
  )

  const title = $derived(
    join ? `${NUMBER_WORDS[Math.max(2, picked.length) - 2] ?? count(picked.length)} AOIs become one` : open ? `${open.name} on each stimulus` : 'Your AOIs on each stimulus',
  )
  const lead = $derived(
    join
      ? `Joined, they count as one AOI on every stimulus: a fixation in any of them counts once for it, and plots compare it as one area.${join.keep ? ' They also stay as AOIs of their own.' : ''}`
      : open
      ? `Its outlines on each stimulus it is on. A check says what marks its fixations there: filled when what it counts does, hollow when only what it does not count does.`
      : `An AOI is a part of a stimulus you want to measure. The same name means the same AOI${shared ? `: ${shared.name} is on ${count(shared.on)} stimuli, so plots can compare it there` : ', so plots can compare it across stimuli'}.`
  )
</script>

<Figure
  {title}
  {lead}
  key={join
    ? 'Where only one of them is on a stimulus, the joined AOI there is that one. Pick a stimulus to see their outlines up close.'
    : 'Fixations outside every AOI count as No AOI. Pick a stimulus to draw or change its AOIs.'}
>
  <StimulusTiles>
    {#each tiles as tile (tile.stimulus.id)}
      {const s = $derived(tile.stimulus)}
      {const hits = $derived(open ? ui.openHits?.get(s.id) : undefined)}
      {const word = $derived(hits ? hitsWord(hits, ui.software) : null)}
      {const counted = $derived(open !== null && hits !== undefined && (open.countBy === 'outline' ? hits.outline : hits.file))}
      {const label = $derived(open && word ? `${s.name}, ${word}, counted by ${countByWord(open.countBy, ui.software).toLowerCase()}` : s.name)}
      <StimulusTile
        name={s.name}
        {label}
        thumb={s.media && !tile.own ? picture : undefined}
        note={tile.own ? "Each person's own video" : s.media ? undefined : 'No picture or video'}
        marks={tile.own ? { size: null, video: { own: true, text: '' } } : s.media ? videoMarks(s.media.kind, s.media.durationUs ?? 0) : null}
        dark={tile.own}
        kind={tile.how}
        line={join ? sum : open ? hitsLine : squares}
        onclick={() => ui.showStimulus(s.id)}
      />
      {#snippet picture(width: number, height: number)}
        {#if s.media}
          <OutlineThumb blob={ui.data.media(s.id)} media={s.media} outlines={tile.outlines} dashed={open !== null && open.countBy !== 'outline'} {width} {height} badge={false} />
        {/if}
      {/snippet}
      {#snippet squares()}
        {#each tile.aois.slice(0, SQUARES) as a (a.id)}
          <span class="square" style:background={a.color} title={a.name}></span>
        {/each}
        {#if tile.aois.length > SQUARES}<span class="more">+{count(tile.aois.length - SQUARES)}</span>{/if}
      {/snippet}
      {#snippet sum()}
        {#each tile.aois as a (a.id)}
          <span class="square" style:background={a.color} title={a.name}></span>
        {/each}
        {#if tile.aois.length > 0}
          <span class="equals" aria-hidden="true">=</span>
          <span class={['square', into === null && 'hollow']} style:background={into} title="The AOI they become"></span>
        {/if}
      {/snippet}
      {#snippet hitsLine()}
        {#if open && word}
          <span class={['check', counted && 'counted']} style:--aoi={open.color}><Check size={9} strokeWidth={3.5} /></span>{word}
        {/if}
      {/snippet}
    {/each}
  </StimulusTiles>
</Figure>

<style>
  .square {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 2px;
  }
  .more {
    margin-left: 3px;
  }
  .equals {
    margin: 0 2px;
    font-size: var(--text-sm);
    line-height: 10px;
    color: var(--c-darkgrey);
  }
  .square.hollow {
    box-sizing: border-box;
    border: 1.5px solid var(--c-darkgrey);
  }
  .check {
    display: grid;
    flex: none;
    place-items: center;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    box-sizing: border-box;
    border: 1.5px solid var(--aoi);
    color: var(--aoi);
  }
  .check.counted {
    background: var(--aoi);
    color: var(--c-white);
  }
</style>
