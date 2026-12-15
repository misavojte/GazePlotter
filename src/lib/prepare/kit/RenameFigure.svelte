<script lang="ts" generics="I extends KitItem">
  import { andList, count, plural } from '$lib/data/library/format'
  import { namePattern, newNamePattern, readName, type NamePattern, type PatternPiece, type PatternRead } from '$lib/data/library/format'
  import Figure from './Figure.svelte'
  import type { KitItem } from './libraryData'
  import type { RunningRename } from './libraryUi.svelte'

  /**
   * The right side of Rename several, in every library: how the pattern
   * reads each name. The pattern is drawn as fixed text and numbered gaps,
   * the new name from the same gaps; then every name the pattern catches,
   * with the part each gap caught in that gap's colour, now and after.
   * Under the names: the gaps the new name leaves out (what they caught is
   * dropped), the joins and what they change, and the names not caught.
   * Teaches the concept implicitly: a pattern is fixed text with gaps.
   * Before a pattern is typed, a worked example drawn the same way (Map_#*
   * becomes Map $1, on two made-up names), then the library's own names,
   * which the pattern will split.
   */
  interface Props {
    rename: RunningRename<I>
    /** The library's nouns ("stimulus", "stimuli"). */
    words: { one: string; many: string }
  }

  let { rename, words }: Props = $props()

  /** A gap's colour, by its number: a tint behind the caught text and its ink. */
  const TINTS = [
    { bg: '#dedcfd', fg: '#3b38c9' },
    { bg: '#fde4c8', fg: '#a05a00' },
    { bg: '#d3f0e6', fg: '#0b7a58' },
    { bg: '#fbdde8', fg: '#a61e4d' },
  ]
  const tint = (gap: number) => TINTS[(gap - 1) % TINTS.length]

  /** A name split at what each gap caught: plain text, or a gap's caught text. */
  function readParts(name: string, read: PatternRead): { text: string; gap: number | null }[] {
    const out: { text: string; gap: number | null }[] = []
    let at = 0
    read.at.forEach(([start, end], i) => {
      if (start > at) out.push({ text: name.slice(at, start), gap: null })
      if (end > start) out.push({ text: name.slice(start, end), gap: i + 1 })
      at = Math.max(at, end)
    })
    if (at < name.length) out.push({ text: name.slice(at), gap: null })
    return out
  }

  /** The new name built from its pieces, each gap filled with what it caught. */
  function builtParts(pieces: readonly PatternPiece[], read: PatternRead): { text: string; gap: number | null }[] {
    return pieces.map(p => ('text' in p ? { text: p.text, gap: null } : { text: read.caught[p.gap - 1] ?? '', gap: p.gap })).filter(p => p.text !== '')
  }

  /** "Anna, Ben and 3 more" (at most eight names). */
  function namesWord(names: readonly string[]): string {
    return names.length <= 8 ? andList(names) : `${names.slice(0, 8).join(', ')} and ${count(names.length - 8)} more`
  }

  /** The worked example: its pattern, its new name and two made-up names read by them. */
  const EXAMPLE = (() => {
    const pattern = namePattern('Map_#*')
    if (!pattern) return null
    const to = newNamePattern('Map $1', pattern.gaps.length).pieces
    const rows = ['Map_12 final', 'Map_7 draft'].flatMap(name => {
      const read = readName(pattern, name)
      return read ? [{ name, read }] : []
    })
    return { pattern, to, rows }
  })()

  const lead = 'A pattern is fixed text with gaps. Each gap catches a part of the name, and the new name is built from the parts it uses.'
</script>

{#snippet chip(text: string, gap: number | null)}
  {#if gap === null}<span class="plain">{text}</span>{:else}<span class="caught" style:background={tint(gap).bg} style:color={tint(gap).fg}>{text}</span>{/if}
{/snippet}

{#snippet strip(pattern: NamePattern, to: readonly PatternPiece[] | null)}
  <div class="strip" aria-label="The pattern and the new name">
    {#each pattern.pieces as piece, i (i)}
      {#if 'text' in piece}
        <span class="fixed">{piece.text}</span>
      {:else}
        <span class="gap" style:background={tint(piece.gap).bg} style:color={tint(piece.gap).fg}>{pattern.gaps[piece.gap - 1] === 'number' ? '#' : '*'} {piece.gap} {pattern.gaps[piece.gap - 1] === 'number' ? 'a number' : 'any text'}</span>
      {/if}
    {/each}
    {#if to}
      <span class="arrow" aria-hidden="true">becomes</span>
      {#each to as piece, i (i)}
        {#if 'text' in piece}
          <span class="fixed">{piece.text}</span>
        {:else}
          <span class="gap" style:background={tint(piece.gap).bg} style:color={tint(piece.gap).fg}>{piece.gap}</span>
        {/if}
      {/each}
    {/if}
  </div>
{/snippet}

<Figure title="How the pattern reads each name" {lead} key={rename.pattern ? `A coloured part is what a gap caught; it keeps its colour where it lands in the new name.` : undefined}>
  {#if !rename.pattern}
    {#if EXAMPLE}
      <div class="example">
        <span class="label">Example</span>
        {@render strip(EXAMPLE.pattern, EXAMPLE.to)}
        <div class="table" role="table" aria-label="The example: what each name becomes">
          <div class="head" role="row"><span role="columnheader">Now</span><span role="columnheader">After</span></div>
          {#each EXAMPLE.rows as row (row.name)}
            <div class="row" role="row">
              <span class="cell" role="cell">{#each readParts(row.name, row.read) as part, i (i)}{@render chip(part.text, part.gap)}{/each}</span>
              <span class="cell" role="cell"><span class="built">{#each builtParts(EXAMPLE.to, row.read) as part, i (i)}{@render chip(part.text, part.gap)}{/each}</span></span>
            </div>
          {/each}
        </div>
      </div>
    {/if}
    <div class="table yours" role="table" aria-label="Your {words.many}">
      <div class="head" role="row"><span role="columnheader">Your {words.many}</span><span role="columnheader"></span></div>
      {#each rename.uncaught as item (item.id)}
        <div class="row" role="row">
          <span class="cell" role="cell" title={item.name}><span class="clip plain">{item.name}</span></span>
          <span class="cell" role="cell"><span class="faint">Type Names like</span></span>
        </div>
      {/each}
    </div>
  {:else}
    {@render strip(rename.pattern, rename.to)}

    {#if rename.rows.length > 0}
      <div class="table" role="table" aria-label="What each name becomes">
        <div class="head" role="row"><span role="columnheader">Now</span><span role="columnheader">After</span></div>
        {#each rename.rows as row (row.item.id)}
          <div class="row" role="row">
            <span class="cell" role="cell" title={row.item.name}>
              <span class="clip">{#each readParts(row.item.name, row.read) as part, i (i)}{@render chip(part.text, part.gap)}{/each}</span>
            </span>
            <span class="cell" role="cell">
              {#if row.becomes === null}
                <span class="faint">Type Change to</span>
              {:else if row.becomes === row.item.name}
                <span class="faint">Stays the same</span>
              {:else}
                <span class="built clip" title={row.becomes}>{#each builtParts(rename.to ?? [], row.read) as part, i (i)}{@render chip(part.text, part.gap)}{/each}</span>
                {#if row.joins}<span class="note">joins {row.joins}</span>{/if}
              {/if}
            </span>
          </div>
        {/each}
      </div>
    {/if}

    <div class="lines">
      {#if rename.rows.length === 0}
        <p><b>No {words.one} matches the pattern.</b> <span class="muted">It must fit the whole name; capitals do not matter.</span></p>
      {/if}
      {#if rename.unused.length > 0}
        <p>
          <b>The new name does not use {rename.unused.length === 1 ? 'gap' : 'gaps'} {andList(rename.unused.map(String))}.</b>
          <span class="muted">What {rename.unused.length === 1 ? 'it' : 'they'} caught is dropped.</span>
        </p>
      {/if}
      {#if rename.joins > 0}
        <p>
          <b>{count(rename.joins)} {rename.joins === 1 ? 'joins' : 'join'}.</b>
          <span class="muted">{rename.joins === 1 ? 'It lands' : 'They land'} on a name another {words.one} has or gets, so they become one {words.one}.{#each rename.notes as line (line)}{' '}{line}{/each}</span>
        </p>
      {/if}
      {#if rename.uncaught.length > 0}
        <p><b>Not caught: {count(rename.uncaught.length)}</b> <span class="muted">{namesWord(rename.uncaught.map(i => i.name))}</span></p>
      {/if}
    </div>
  {/if}
</Figure>

<style>

  .label {
    display: block;
    margin-bottom: 10px;
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--c-darkgrey);
  }
  .yours {
    margin-top: 28px;
  }
  .strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: var(--text-lg);
  }
  .fixed {
    padding: 4px 8px;
    border: 1px dashed var(--c-faint);
    border-radius: 4px;
    color: var(--c-darkgrey);
    white-space: pre;
  }
  .gap {
    padding: 5px 8px;
    border-radius: 4px;
    font-weight: 600;
    white-space: nowrap;
  }
  .arrow {
    margin: 0 10px;
    font-size: var(--text-sm);
    color: var(--c-faint);
  }
  .table {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    margin-top: 18px;
    font-size: var(--text-lg);
  }
  .head,
  .row {
    display: contents;
  }
  .head span {
    padding-bottom: 8px;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .cell {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 34px;
    min-width: 0;
    padding-right: 16px;
    border-top: 1px solid var(--c-border);
    overflow: hidden;
    white-space: pre;
  }
  .clip {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .built {
    flex: 0 1 auto;
  }
  .note {
    flex: none;
    max-width: 45%;
  }
  .plain {
    color: var(--c-darkgrey);
  }
  .built .plain {
    color: var(--c-black);
  }
  .caught {
    padding: 1px 3px;
    border-radius: 3px;
  }
  .faint {
    color: var(--c-faint);
    font-size: var(--text-md);
  }
  .note {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .lines {
    margin-top: 20px;
    font-size: var(--text-md);
    line-height: 20px;
  }
  .lines p {
    margin: 0 0 6px;
  }
  /* The fact on its own line, what follows from it under it: a wrapped tail never runs back under the fact. */
  .lines b {
    display: block;
    font-weight: 600;
  }
  .muted {
    color: var(--c-darkgrey);
  }
</style>
