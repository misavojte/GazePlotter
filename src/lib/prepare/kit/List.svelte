<script lang="ts" generics="T extends { id: number; name: string }">
  import type { Snippet } from 'svelte'
  import ChevronDown from 'lucide-svelte/icons/chevron-down'
  import Plus from 'lucide-svelte/icons/plus'
  import Search from 'lucide-svelte/icons/search'
  import InputText from '$lib/shared/components/InputText.svelte'
  import PaneEmptyLine from '$lib/workspace/pane/PaneEmptyLine.svelte'
  import { useContextMenuAction, type MenuItem } from '$lib/context-menu'
  import { count, matches } from '$lib/data/library/format'
  import Screen from './Screen.svelte'
  import MenuButton from './MenuButton.svelte'
  import Rows from './Rows.svelte'
  import type { ListView } from './listView.svelte'
  import type { SavedSelections } from './savedSelections.svelte'

  /**
   * The one list of every library (slice 3b). It holds no selection: a
   * click on a row opens that item's page, nothing else, and the row shown
   * is marked current. Picking several happens only inside a task. The
   * head is a button, "All 13 participants", whose menu holds the saved
   * selections (each with its size and how many plots use it), New
   * selection…, and Find from 8 on. Actions, a labelled button, holds what
   * works on the whole list. Find shows on a long list (`findShown`); an
   * empty list says so in one line. Each row is the library's content, one line or two
   * (`size: 'tall'`). Drag a row to move it (`onreorder`), except while
   * Find narrows the list.
   */
  interface Props {
    rows: readonly T[]
    /** "participant" and "participants". */
    one: string
    many: string
    /** Actions: what works on the whole list. */
    menu: MenuItem[]
    /** The saved selections in the head's menu. */
    selections: SavedSelections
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
    lit?: number | null
    /** The Find text, and whether its field shows; the field going takes its text with it (the library's ui). */
    find: string
    findShown: boolean
    onfind: (text: string) => void
    /** Where the rows are, for a right side drawn row for row with them. */
    listView?: ListView | null
    /** The confirm tint's stamp on a row just changed, or null. */
    stamp?: (id: number) => number | null
    /** Rows just moved by a commit (a sort, a join): they glide to their places. */
    moving?: boolean
    /** A row's right-click menu: its page's links. */
    menuFor?: (id: number) => MenuItem[]
  }

  let { rows, one, many, menu, selections, current, onopen, onreorder, grab, row, size = 'regular', foot, onhover, lit = null, find, findShown, onfind, listView = null, stamp, moving = false, menuFor }: Props = $props()
  const contextMenuAction = useContextMenuAction()

  const FIND_SELECTIONS_FROM = 8

  let headOpen = $state(false)

  const shownRows = $derived(find ? rows.filter(r => matches(r.name, find)) : rows)
  // "All 1 type" reads wrong: one row is just named.
  const allLabel = $derived(rows.length === 1 ? `1 ${one}` : `All ${count(rows.length)} ${many}`)
  const plotsWord = (n: number) => (n === 0 ? 'In no plot' : n === 1 ? 'In 1 plot' : `In ${count(n)} plots`)

  // ── The head: the saved selections ────────────────────────────────────────

  const headItems = $derived.by((): MenuItem[] => {
    const saved = selections.list
    const openId = selections.openId
    return [
      { label: allLabel, value: 'all', isHighlighted: openId === null, onAction: () => selections.close() },
      ...(saved.length > 0 ? [{ isDivider: true as const, label: 'Selections' }] : []),
      ...saved.map(
        (s): MenuItem => ({
          label: s.name,
          value: String(s.id),
          aside: count(s.rows.length),
          detail: plotsWord(selections.plotsUsing(s.id)),
          isHighlighted: s.id === openId,
          onAction: () => selections.show(s.id),
        })
      ),
      { isDivider: true },
      { label: 'New selection…', icon: Plus, onAction: () => selections.startNew() },
    ]
  })
</script>

{#snippet head()}
  <button
    type="button"
    class="scope"
    class:active={headOpen}
    aria-haspopup="menu"
    use:contextMenuAction={{
      items: headItems,
      position: 'bottom',
      horizontalAlign: 'start',
      selectionMode: 'radio',
      width: 280,
      search: selections.list.length >= FIND_SELECTIONS_FROM ? 'Find a selection' : undefined,
      onOpen: () => (headOpen = true),
      onClose: () => (headOpen = false),
    }}
  >
    <h2 class="scope-name">{allLabel}</h2>
    <ChevronDown size={14} />
  </button>
{/snippet}

{#snippet end()}
  <MenuButton label="Actions" items={menu} />
{/snippet}

<Screen current={allLabel} {head} {end} {foot}>
  {#if findShown}
    <div class="find">
      <Search size={14} strokeWidth={1.75} aria-hidden="true" />
      <InputText value={find} oninput={e => onfind(String(e.detail))} label="Find {many}" showLabel={false} placeholder="Find by name" compact />
    </div>
  {/if}
  {#if rows.length === 0}
    <div class="empty"><PaneEmptyLine text="No {many} yet." /></div>
  {:else if shownRows.length === 0}
    <div class="empty"><PaneEmptyLine text="No {one} matches." /></div>
  {/if}
  <Rows rows={shownRows} label={allLabel} {row} {size} {onopen} onreorder={find ? undefined : onreorder} {grab} {current} {onhover} {lit} track={listView?.rows ?? null} {stamp} {moving} {menuFor} />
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
