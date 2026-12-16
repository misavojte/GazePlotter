<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { andList, count, plural } from '$lib/data/library/format'
  import Figure from './kit/Figure.svelte'
  import ScreenThumb from './ScreenThumb.svelte'
  import StimulusTile from './StimulusTile.svelte'
  import { screenTile, type ScreenTile } from './screenTile'

  /**
   * The Stimuli library's right side for the whole Join, from its first
   * step: the principle drawn, a data fix for one stimulus that the export
   * split under two names. The stimuli picked, each as its overview tile,
   * joined by "+" and "=" into the stimulus they become; an empty slot
   * stands for each not picked yet, so the sum shows before anything is.
   * The result has the name of the one joined into and the picture of the
   * lowest of them (the one a joined stimulus shows), with every source's
   * fixations on it, so those that fall off the kept picture show orange.
   * More than three stay one row: the first two, then how many more.
   * Under it the rule a join must meet, drawn: one square per person,
   * dark when they recorded one of the stimuli, amber when more than one
   * (a person has one recording per stimulus, so that join is refused and
   * the result says so), hollow when none; then who the amber ones are and
   * what the join does to the pictures (`note`, the library's join note).
   */
  interface Props {
    /** The stimuli picked, the one joined into first; empty before any is. */
    ids: readonly number[]
    /** The one they join into; null while none is chosen. */
    into: number | null
    nameOf: (id: number) => string
    /** What the join does beyond the rows (the pictures differ), or null. */
    note: string | null
  }

  let { ids, into, nameOf, note }: Props = $props()
  const { engine } = getGazePlotterSession()

  const NUMBER_WORDS = ['Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine']
  /** Tiles shown before "N more". */
  const SHOWN = 2

  const cells = $derived.by(() => {
    void engine.metadata
    return untrack(() => engine.cells)
  })

  const sources = $derived.by((): ScreenTile[] => {
    void engine.files.version
    return ids.map(id => screenTile(engine, cells, id, nameOf(id)))
  })

  /** Each participant, in order: how many of the picked stimuli they recorded. */
  const people = $derived.by(() => {
    const seen = new Map<number, number>()
    for (const t of sources) for (const p of t.people) seen.set(p, (seen.get(p) ?? 0) + 1)
    const names = engine.metadata?.participants.itemName ?? []
    return Array.from(cells?.participantItems ?? [], p => ({ name: names[p] ?? '', on: seen.get(p) ?? 0 }))
  })
  const twice = $derived(people.filter(p => p.on > 1).map(p => p.name))
  const blocked = $derived(twice.length > 0)

  /** The stimulus they become: its name, the lowest one's picture, everyone's fixations on it. */
  const result = $derived.by(() => {
    if (sources.length < 2) return null
    const lead = sources.reduce((low, t) => (t.id < low.id ? t : low))
    const recorded = new Set(sources.flatMap(t => t.people))
    const recordings = sources.reduce((n, t) => n + t.people.length, 0)
    const screen = lead.screen
    const dots = screen?.dots ? concat(sources.map(t => t.screen?.dots ?? null)) : null
    return {
      name: into === null ? 'Not chosen yet' : nameOf(into),
      marks: lead.marks,
      screen: screen ? { ...screen, dots } : null,
      note: boxNote(lead),
      people: recorded.size,
      recordings,
    }
  })

  const shown = $derived(sources.length > SHOWN + 1 ? sources.slice(0, SHOWN) : sources)
  const more = $derived(sources.slice(shown.length))
  /** Empty slots, so the sum always has two stimuli before its "=". */
  const empty = $derived(Math.max(0, 2 - sources.length))
  const title = $derived(`${NUMBER_WORDS[Math.max(2, sources.length) - 2] ?? count(sources.length)} stimuli become one`)

  /** What a box says: the overview's "Drop a picture here" does not apply while joining, so a box without a picture says it has none. */
  const boxNote = (t: ScreenTile): string | undefined => (t.screen && !t.screen.picture ? 'No picture or video' : t.note)

  function concat(parts: readonly (Float64Array | null)[]): Float64Array {
    const out = new Float64Array(parts.reduce((n, p) => n + (p?.length ?? 0), 0))
    let at = 0
    for (const p of parts) {
      if (!p) continue
      out.set(p, at)
      at += p.length
    }
    return out
  }

  /** "Anna, Ben and 3 more" (at most eight names). */
  function names(list: readonly string[]): string {
    return list.length <= 8 ? andList(list) : `${list.slice(0, 8).join(', ')} and ${count(list.length - 8)} more`
  }
</script>

{#snippet thumb(screen: NonNullable<ScreenTile['screen']>, width: number, height: number)}
  <ScreenThumb
    {width}
    {height}
    screen={screen.size}
    region={screen.region}
    picture={screen.picture ? { blob: engine.files.getBlob(screen.picture.file), kind: screen.picture.kind } : null}
    dots={screen.dots}
  />
{/snippet}

<Figure
  {title}
  lead="Joining fixes data: one stimulus that the export split under two names, such as a file renamed during the study. Their recordings then count as one in every plot and metric."
  key="Each person has one recording per stimulus, so stimuli join only when nobody recorded more than one of them."
>
  <div class="fit">
    <div class="row" style:--tiles={shown.length + empty + (more.length > 0 ? 1 : 0) + 1}>
      {#each shown as tile, i (tile.id)}
        {@const screen = tile.screen}
        {#if i > 0}<span class="op" aria-hidden="true">+</span>{/if}
        <StimulusTile name={tile.name} label={tile.label} note={boxNote(tile)} marks={tile.marks} dark={screen === null} kind={plural(tile.people.length, 'person', 'people')} thumb={screen ? sourceThumb : undefined} />
        {#snippet sourceThumb(width: number, height: number)}
          {#if screen}{@render thumb(screen, width, height)}{/if}
        {/snippet}
      {/each}
      {#each { length: empty } as _, i (i)}
        {#if shown.length + i > 0}<span class="op" aria-hidden="true">+</span>{/if}
        <div class="slot"><StimulusTile name="Pick a stimulus" note={shown.length + i === 0 ? 'One name' : 'The same, another name'} /></div>
      {/each}
      {#if more.length > 0}
        <span class="op" aria-hidden="true">+</span>
        <div class="more">
          <span class="count">{count(more.length)} more</span>
          <span class="names">{names(more.map(t => t.name))}</span>
        </div>
      {/if}
      <span class="op" class:blocked aria-hidden="true">{blocked ? '≠' : '='}</span>
      {#if result && !blocked}
        {@const screen = result.screen}
        <StimulusTile
          name={result.name}
          note={result.note}
          dark={screen === null}
          kind={result.recordings === result.people ? plural(result.people, 'person', 'people') : `${plural(result.people, 'person', 'people')}, ${plural(result.recordings, 'recording', 'recordings')}`}
          marks={result.marks}
          thumb={screen ? resultThumb : undefined}
        />
        {#snippet resultThumb(width: number, height: number)}
          {#if screen}{@render thumb(screen, width, height)}{/if}
        {/snippet}
      {:else}
        <div class="slot" class:blocked>
          <StimulusTile name={blocked ? 'Cannot join' : 'One stimulus'} note={blocked ? 'Someone recorded more than one' : 'Their recordings together'} />
        </div>
      {/if}
    </div>
  </div>

  <div class="who">
    <span class="who-head">{sources.length < 2 ? `Who recorded them, each of the ${count(people.length)} people a square` : `Who recorded them: ${count(people.length)} people`}</span>
    <div class="squares" role="img" aria-label={blocked ? `${plural(twice.length, 'person', 'people')} recorded more than one of them` : 'Nobody recorded more than one of them'}>
      {#each people as person, i (i)}
        <span class="sq" class:one={person.on === 1} class:many={person.on > 1} title={person.name}></span>
      {/each}
    </div>
    <div class="legend">
      <span><span class="sq one"></span>Recorded one of them</span>
      <span><span class="sq many"></span>More than one: cannot join</span>
      <span><span class="sq"></span>Neither</span>
    </div>
  </div>

  {#if blocked || note}
    <div class="facts">
      {#if blocked}
        <p>
          <span class="warn">{plural(twice.length, 'person', 'people')} {sources.length === 2 ? 'recorded both' : 'recorded more than one of them'}</span>
          <span class="quiet">{names(twice)}. These are different stimuli, not one split in two.</span>
        </p>
      {/if}
      {#if note}
        <p><span class="warn">The pictures differ</span> <span class="quiet">{note}</span></p>
      {/if}
    </div>
  {/if}
</Figure>

<style>
  /* The row's width, so a sign sits at the middle of the tiles' boxes whatever their size. */
  .fit {
    container-type: inline-size;
  }
  .row {
    --op: 28px;
    --box: calc((100cqi - var(--op) * (var(--tiles) - 1)) / var(--tiles) * 10 / 16);
    display: grid;
    grid-template-columns: minmax(0, 1fr) repeat(calc(var(--tiles) - 1), var(--op) minmax(0, 1fr));
    align-items: start;
  }
  .op {
    padding-top: calc(var(--box) / 2 - 12px);
    font-size: 20px;
    line-height: 24px;
    text-align: center;
    color: var(--c-darkgrey);
  }
  .more {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 4px;
    min-width: 0;
    height: var(--box);
  }
  .count {
    font-size: var(--text-md);
    line-height: 18px;
    font-weight: 500;
  }
  .names {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
  /* Not picked yet: a quiet slot. What cannot be is not quiet. */
  .slot {
    min-width: 0;
    opacity: 0.6;
  }
  .slot.blocked {
    opacity: 1;
  }
  .op.blocked {
    font-weight: 600;
    color: var(--c-warning);
  }
  .who {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 24px;
  }
  .who-head {
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
  .squares {
    display: flex;
    flex-wrap: wrap;
    gap: 3px;
  }
  .sq {
    display: inline-block;
    flex: none;
    width: 12px;
    height: 12px;
    border-radius: 2px;
    box-sizing: border-box;
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--c-darkgrey) 55%, transparent);
  }
  .sq.one {
    background: var(--c-darkgrey);
    box-shadow: none;
  }
  .sq.many {
    background: var(--c-warning);
    box-shadow: none;
  }
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 20px;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
  .legend > span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .facts {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 22px;
  }
  .facts p {
    margin: 0;
    font-size: var(--text-md);
    line-height: 20px;
  }
  /* The finding on its own line, what it means under it. */
  .warn {
    display: block;
    font-weight: 600;
    color: var(--c-warning);
  }
  .quiet {
    display: block;
    color: var(--c-darkgrey);
  }
</style>
