<script lang="ts" module>
  import type { KitOutcome, NamedLibraryData } from './libraryData'
  import type { NamedCommand, NamedItem } from '$lib/data/library/namedItems'
  import type { LibraryUi, ScreenValue } from './libraryUi.svelte'
  import type { PageLink } from './PageLinks.svelte'
  import type { PaneTableRow } from '$lib/workspace/pane/PaneTable.svelte'
  import { plural } from '$lib/data/library/format'

  /** The name changed in place: what NameField commits through. */
  export interface PageRename {
    oncommit: (name: string, via: 'enter' | 'blur') => 'done' | 'keep' | 'revert'
    stamp: number | null
    /** The name cannot change here (Fixation); the field shows it, greyed. */
    disabled?: boolean
  }

  /** "Made from N names in your file" (or the AOIs it counts): what was joined here, each with its own action. */
  export interface MadeFrom {
    /** The fact ("3 names in your file"). */
    line: string
    /** The table's label ("Names in your file joined here"), one per table: its open state follows it. */
    title: string
    /** The table's first column ("Name in your file"). */
    first: string
    /** The table's second column ("Stimuli recorded", "Marked"). */
    column: string
    rows: readonly PaneTableRow[]
    note?: string | null
  }

  /**
   * A name-joined library's page props for one item: the name renamed in
   * place (a taken name offers Join), its parts with Make it its own, and
   * Join into another before the library's own links. The name tints
   * after a rename, and on the item a part was just made into. A locked item
   * (Fixation) keeps its name; a link that can never apply to it is left
   * off the page (the row's right-click still says why).
   */
  export function namedPage<X extends { kind: string }, T extends { kind: string }>(
    ui: LibraryUi<NamedItem, NamedCommand | X, T, KitOutcome, number, NamedLibraryData<X>, ScreenValue>,
    item: NamedItem,
    back: string,
    links: readonly PageLink[] = [],
  ) {
    void ui.version
    const locked = ui.data.lockedReason(item)
    const words = ui.data.words
    return {
      back,
      onback: () => ui.closePage(),
      name: item.name,
      rename: { oncommit: (to: string, via: 'enter' | 'blur') => ui.rename(item.id, to, via), stamp: ui.confirmFor('field:name') ?? ui.confirmFor(`row:${item.id}`), disabled: locked !== null },
      madeFrom:
        item.parts.length > 1
          ? [
              {
                line: `${plural(item.parts.length, 'name', 'names')} in your file`,
                title: 'Names in your file joined here',
                first: 'Name in your file',
                column: ui.data.partColumn,
                rows: item.parts.map(p => ({
                  cells: [p.originalName, ui.data.partValue(p.id)],
                  action: { label: 'Make it its own', ariaLabel: `Make ${p.originalName} its own ${words.one}`, onclick: () => ui.run({ kind: 'own', part: p.id }) },
                })),
              },
            ]
          : [],
      links: [...ui.itemLinks(item).filter(l => locked === null || l.reason !== locked), ...links],
    }
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte'
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'
  import PaneFactRow from '$lib/workspace/pane/PaneFactRow.svelte'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import PaneTable from '$lib/workspace/pane/PaneTable.svelte'
  import Screen from './Screen.svelte'
  import NameField from './NameField.svelte'
  import ColourField from './ColourField.svelte'
  import PageLinks from './PageLinks.svelte'

  /**
   * One item's page where the list was, in every library (slice 3b): the
   * panel's head names where back lands and holds the item's name as its
   * title; a Name row and a Colour row change them in place, as in a plot's
   * settings (a row is left off where it cannot change); the fact
   * rows the library adds; "Made from N
   * names in your file" when it was joined, opening its names, each with
   * its own action; the library's own sections; then what else can be
   * done, as visible links (a removal last, in red). How the item looks in
   * the data is on the right, not here.
   */
  interface Props {
    /** Where back lands ("Participants", "AOIs on Shelf 11"). */
    back: string
    onback: () => void
    name: string
    /** The name changed in place; null: a fixed title (Outside the stimulus). */
    rename?: PageRename | null
    /** The item's colour, the row under its name. */
    colour?: { color: string; swatches: readonly { color: string }[]; oncommit: (color: string) => void; onpreview?: (color: string | null) => void; stamp?: number | null } | null
    /** More fields under the name, each changed in place (what is known about a participant). */
    fields?: Snippet
    /** Fact rows after the name. */
    facts?: Snippet
    madeFrom?: readonly MadeFrom[]
    /** The library's own sections, after the facts. */
    children?: Snippet
    links?: readonly PageLink[]
    foot?: Snippet
  }

  let { back, onback, name, rename = null, colour = null, fields, facts, madeFrom = [], children, links = [], foot }: Props = $props()
  /** Which Made from tables are open, by title, so a table appearing or leaving opens no other. */
  let partsOpen = $state<Record<string, boolean>>({})
</script>

<Screen back={{ label: back, onselect: onback }} current={name} {foot}>
  {#if rename || colour}
    <PaneSection>
      {#if rename}<NameField value={name} label="Name" disabled={rename.disabled} stamp={rename.stamp} oncommit={rename.oncommit} />{/if}
      {#if colour}<ColourField color={colour.color} swatches={colour.swatches} oncommit={colour.oncommit} onpreview={colour.onpreview} stamp={colour.stamp ?? null} />{/if}
      {@render fields?.()}
    </PaneSection>
  {/if}
  <PaneSection>
    {@render facts?.()}
    {#each madeFrom as made (made.title)}
      <PaneFactRow label="Made from" lines={[made.line]}>
        {#snippet door()}<PaneEditLink onclick={() => (partsOpen[made.title] = !partsOpen[made.title])}>{partsOpen[made.title] ? 'Hide' : 'Show'}</PaneEditLink>{/snippet}
      </PaneFactRow>
    {/each}
  </PaneSection>
  {#each madeFrom as made (made.title)}
    {#if partsOpen[made.title]}
      <PaneSection>
        <PaneTable label={made.title} columns={[made.first, made.column]} groups={[{ rows: made.rows }]} note={made.note} />
      </PaneSection>
    {/if}
  {/each}
  {@render children?.()}
  <PageLinks {links} />
</Screen>
