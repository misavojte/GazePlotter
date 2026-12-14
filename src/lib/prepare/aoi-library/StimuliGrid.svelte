<script lang="ts">
  import Check from 'lucide-svelte/icons/check'
  import { shapeAt } from '$lib/data/aois/outlines'
  import { countByWord, hitsWord } from '$lib/data/library/words'
  import StimulusTile from '../StimulusTile.svelte'
  import StimulusTiles from '../StimulusTiles.svelte'
  import { getLibraryUi } from './ui.svelte'
  import { ownVideos } from '$lib/data/library/ownScreens'
  import { getGazePlotterSession } from '$lib/session'

  /**
   * Under All stimuli the picture side is the stimuli, each captioned by its
   * name; a stimulus that is not a picture says so inside its tile. With an
   * AOI open, each tile draws that AOI's outlines, and a second line says
   * what hits the AOI there: a check in the AOI's colour, then "Tobii marks",
   * "Outlines" or "Tobii marks & outlines". The check is filled when what the AOI counts hits
   * there, hollow when only what it does not count does (as the dashed
   * outline). No hits, no line. A tile opens the stimulus in the host's
   * picker (one scope); the open screen stays.
   */
  const ui = getLibraryUi()
  const { engine } = getGazePlotterSession()
  const open = $derived(ui.openAoi)
</script>

<StimulusTiles>
  {#each ui.stimuli as s (s.id)}
    {@const shapes = open && s.media ? ui.data.outlines(s.id, open.name).map(p => shapeAt(p, s.media?.kind === 'video' ? (s.media.durationUs ?? 0) / 2 : 0)) : []}
    {@const hits = open ? ui.openHits?.get(s.id) : undefined}
    {@const word = hits ? hitsWord(hits, ui.software) : null}
    {@const counted = open !== null && hits !== undefined && (open.countBy === 'outline' ? hits.outline : hits.file)}
    {@const own = ownVideos(engine, s.id)}
    {@const label = open && word ? `${s.name}, ${word}, counted by ${countByWord(open.countBy, ui.software).toLowerCase()}` : s.name}
    <StimulusTile
      name={s.name}
      {label}
      picture={s.media ? { blob: ui.data.media(s.id), media: s.media } : null}
      {own}
      empty={own ? 'No videos yet' : undefined}
      {shapes}
      color={open?.color ?? 'transparent'}
      dashed={open?.countBy !== 'outline'}
      line={open ? hitsLine : undefined}
      onclick={() => ui.showStimulus(s.id)}
    />
    {#snippet hitsLine()}
      {#if open && word}
        <span class="check" class:counted style:--aoi={open.color}><Check size={9} strokeWidth={3.5} /></span>{word}
      {/if}
    {/snippet}
  {/each}
</StimulusTiles>

<style>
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
