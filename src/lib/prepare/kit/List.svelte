<script lang="ts" generics="T extends { id: number; name: string }">
  import type { Snippet } from 'svelte'
  import ChevronDown from 'lucide-svelte/icons/chevron-down'
  import Plus from 'lucide-svelte/icons/plus'
  import Search from 'lucide-svelte/icons/search'
  import InputText from '$lib/shared/components/InputText.svelte'
  import PaneEmptyLine from '$lib/workspace/pane/PaneEmptyLine.svelte'
  import { useContextMenuAttachment, type MenuItem } from '$lib/context-menu'
  import { count } from '$lib/data/library/format'
  import Screen from './Screen.svelte'
  import MenuButton from './MenuButton.svelte'
  import Rows from './Rows.svelte'
  import type { KitGroups } from './libraryData'
  import { MOST_GROUPS } from '$lib/data/variables/column'
  import type { SavedSelections } from './savedSelections.svelte'

  /**
   * The one list of every library (slice 3b). It holds no selection: a
   * click on a row opens that item's page, nothing else, and the row shown
   * is marked current. Picking several happens only inside a task. The
   * head is a button, "All 13 participants", whose menu holds the saved
   * selections (each with its size and how many plots use it), the values
   * the list can be narrowed to (`groups`; "Group: A, 12" is the head's name
   * then), New selection…, and Find from 8 selections on. Actions, a labelled button, holds what
   * works on the whole list. Find shows on a long list (`findShown`); an
   * empty list says so in one line. Each row is the library's content, one line or two
   * (`size: 'tall'`). Drag a row to move it (`onreorder`), except while
   * Find or a group narrows the list.
   */
  interface Props {
    /** The rows Find and the chosen group leave, of `total`. */
    rows: readonly T[]
    total: number
    /** "participant" and "participants". */
    one: string
    many: string
    /** Actions: what works on the whole list. */
    menu: MenuItem[]
    /** The saved selections in the head's menu. */
    selections: SavedSelections
    groups: readonly KitGroups[]
    /** The value the list is narrowed to; null for all. */
    group: { id: number; label: string; ids: readonly number[] } | null
    ongroup: (id: number | null) => void
    /** The row whose page shows, marked current; null for none. */
    current: number | null
    /** A click on a row: open its page. */
    onopen: (id: number) => void
    /** The rows can move: a drop or an Alt+arrow reports the new order of every id. */
    onreorder?: (ids: number[]) => void
    /** A row drag is a gesture (Undo and Redo off, Esc reverts it via `cancel`) until its drop: the returned end ends it. */
    grab?: (cancel: () => void) => () => void
    /** The row's content. */
    row: Snippet<[T]>
    /** One line (32 px) or two (56 px: a picture, the name and a second line). */
    size?: 'regular' | 'tall'
    /** Under the rows, fixed above the list's end (the AOI buckets and New AOI). */
    foot?: Snippet
    /** The pointer is over a row (null: it left). */
    onhover?: (id: number | null) => void
    lit?: ReadonlySet<number> | null
    /** The Find text, and whether its field shows; the field going takes its text with it (the library's ui). */
    find: string
    findShown: boolean
    onfind: (text: string) => void
    /** The confirm tint's stamp on a row just changed, or null. */
    stamp?: (id: number) => number | null
    /** Rows just moved by a commit (a sort, a join): they glide to their places. */
    moving?: boolean
    /** A row's right-click menu: its page's links. */
    menuFor?: (id: number) => MenuItem[]
  }

  let { rows, total, one, many, menu, selections, groups, group, ongroup, current, onopen, onreorder, grab, row, size = 'regular', foot, onhover, lit = null, find, findShown, onfind, stamp, moving = false, menuFor }: Props = $props()
  const contextMenu = useContextMenuAttachment()

  const FIND_SELECTIONS_FROM = 8

  let headOpen = $state(false)

  // "All 1 type" reads wrong: one row is just named.
  const allLabel = $derived(total === 1 ? `1 ${one}` : `All ${count(total)} ${many}`)
  const headLabel = $derived(group ? `${group.label}, ${count(group.ids.length)}` : allLabel)
  const plotsWord = (n: number) => (n === 0 ? 'In no plot' : n === 1 ? 'In 1 plot' : `In ${count(n)} plots`)

  // ── The head: the saved selections, and the groups ───────────────────────

  const headItems = $derived.by((): MenuItem[] => {
    const saved = selections.list
    const openId = selections.openId
    const tooMany = groups.filter(g => g.entries.length === 0)
    return [
      { label: allLabel, value: 'all', isHighlighted: openId === null && group === null, onAction: () => ongroup(null) },
      ...(saved.length > 0 ? [{ isDivider: true as const, label: 'Selections' }] : []),
      ...saved.map(
        (s): MenuItem => ({
          label: s.name,
          value: String(s.id),
          aside: count(s.rows.length),
          detail: plotsWord(selections.plotsUsing(s.id)),
          isHighlighted: s.id === openId,
          onAction: () => {
            ongroup(null)
            selections.show(s.id)
          },
        })
      ),
      ...groups.flatMap(({ heading, entries }): MenuItem[] =>
        entries.length === 0
          ? []
          : [
              { isDivider: true, label: heading },
              ...entries.map(
                (e): MenuItem => ({
                  label: e.label,
                  value: `group:${e.id}`,
                  aside: count(e.ids.length),
                  isHighlighted: e.id === group?.id,
                  onAction: () => ongroup(e.id),
                })
              ),
            ]
      ),
      ...(tooMany.length > 0 ? [{ isDivider: true as const, label: `More than ${MOST_GROUPS} values, no groups: ${tooMany.map(g => g.heading).join(', ')}` }] : []),
      { isDivider: true },
      { label: 'New selection…', icon: Plus, onAction: () => selections.startNew() },
    ]
  })
</script>

{#snippet head()}
  <button
    type="button"
    class={['scope', headOpen && 'active']}
    aria-haspopup="menu"
    {@attach contextMenu(() => ({
      items: headItems,
      position: 'bottom',
      horizontalAlign: 'start',
      selectionMode: 'radio',
      width: 280,
      search: selections.list.length >= FIND_SELECTIONS_FROM ? 'Find a selection' : undefined,
      onOpen: () => (headOpen = true),
      onClose: () => (headOpen = false),
    }))}
  >
    <h2 class="scope-name">{headLabel}</h2>
    <ChevronDown size={14} />
  </button>
{/snippet}

{#snippet end()}
  <MenuButton label="Actions" items={menu} />
{/snippet}

<Screen current={headLabel} {head} {end} {foot}>
  {#if findShown}
    <div class="find">
      <Search size={14} strokeWidth={1.75} aria-hidden="true" />
      <InputText value={find} oninput={e => onfind(String(e.detail))} label="Find {many}" showLabel={false} placeholder="Find by name" compact />
    </div>
  {/if}
  {#if total === 0}
    <div class="empty"><PaneEmptyLine text="No {many} yet." /></div>
  {:else if rows.length === 0}
    <div class="empty"><PaneEmptyLine text="No {one} matches." /></div>
  {/if}
  <Rows {rows} label={headLabel} {row} {size} {onopen} onreorder={find || group ? undefined : onreorder} {grab} {current} {onhover} {lit} {stamp} {moving} {menuFor} />
</Screen>

<style>
  /* The list head: its name, and the menu of saved selections. */
  /* A button like Actions: bordered, so it reads as one. */
  .scope {
    appearance: none;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 30px;
    padding: 0 8px 0 10px;
    border: 1px solid var(--c-border-overlay);
    border-radius: var(--rounded-md);
    background: var(--c-white);
    color: var(--c-black);
    font: inherit;
    cursor: pointer;
  }
  .scope:hover {
    background: var(--c-lightgrey);
  }
  .scope.active {
    background: var(--c-grey);
  }
  .scope:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }
  .scope-name {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-md);
    font-weight: 600;
  }
  .scope :global(svg) {
    flex: none;
    color: var(--c-darkgrey);
  }
  /* Find spans the rows' surface (x8 to width minus 8); its glass sits in the rows' glyph column at --edge and the text starts with the names. */
  .find {
    position: relative;
    padding: 8px 8px 4px;
    color: var(--c-darkgrey);
  }
  .find :global(svg) {
    position: absolute;
    left: calc(var(--edge) + 1px);
    top: 15px;
    pointer-events: none;
  }
  .find :global(input) {
    padding-left: calc(var(--edge) + 16px);
  }
  .empty {
    padding: 0 var(--edge);
  }
</style>
