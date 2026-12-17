<script lang="ts">
  import { useContextMenu } from './contextMenuState.svelte'
  import { MENU_MAX_HEIGHT, MENU_WIDTH, SEARCH_HEIGHT } from './const'
  import { listMaxHeight } from './layout'
  import { portal } from '$lib/shared/placement'
  import MenuList from './MenuList.svelte'
  import MenuPanel from './MenuPanel.svelte'
  import { filterMenuItems } from './search'
  import { createTypeAhead, typeAheadMatch } from '$lib/shared/components/select'
  import Search from 'lucide-svelte/icons/search'

  const contextMenuState = useContextMenu()

  const onClose = () => contextMenuState.reset()

  let container: HTMLUListElement | null = $state(null)
  let menuElement: HTMLDivElement | null = $state(null)
  let searchInput: HTMLInputElement | null = $state(null)

  // The search box's text, cleared whenever a different menu opens.
  let query = $state('')
  let queryOwner: symbol | null = null
  $effect(() => {
    const owner = contextMenuState.current?.ownerId ?? null
    if (owner !== queryOwner) query = ''
    queryOwner = owner
  })
  const shownItems = $derived.by(() => {
    const menu = contextMenuState.current
    if (!menu?.items) return []
    return menu.search ? filterMenuItems(menu.items, query) : menu.items
  })

  // Focus the search box once the menu is up, except on touch screens,
  // where focus would raise the keyboard over the list.
  const focusSearch = (node: HTMLInputElement) => {
    if (!window.matchMedia('(pointer: fine)').matches) return
    requestAnimationFrame(() => node.focus({ preventScroll: true }))
  }

  // Enter in the search box adds the first match.
  const onSearchKeydown = (ev: KeyboardEvent) => {
    if (ev.key !== 'Enter') return
    ev.preventDefault()
    menuButtons()[0]?.click()
  }

  // What had focus when the menu opened: Escape from inside hands focus back.
  let opener: HTMLElement | null = null
  $effect(() => {
    if (!contextMenuState.current) opener = null
    else opener ??= document.activeElement as HTMLElement | null
  })

  // Escape closes an open menu and nothing else: taken before any other
  // listener sees it, so the page or the dialog under the menu stays.
  const onEscape = (ev: KeyboardEvent) => {
    if (ev.key !== 'Escape' || !contextMenuState.current) return
    ev.preventDefault()
    ev.stopImmediatePropagation()
    const back = menuElement?.contains(document.activeElement) ? opener : null
    onClose()
    if (back?.isConnected) back.focus({ preventScroll: true })
  }

  // Arrows and type-ahead. Enter/Space need no handling: menu
  // items are native buttons, which activate on those keys by themselves.
  const onKeydown = (ev: KeyboardEvent) => {
    if (ev.key === 'ArrowDown' && container) {
      ev.preventDefault()
      focusNext(1)
    }
    if (ev.key === 'ArrowUp' && container) {
      ev.preventDefault()
      focusNext(-1)
    }
    const target = ev.target as HTMLElement | null
    const inField = !!target && (/^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName) || target.isContentEditable === true)
    const printable = ev.key.length === 1 && ev.key !== ' ' && !inField
    if (printable && container && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
      // With a search box, typing goes there (the key lands in the box).
      if (searchInput) searchInput.focus()
      else focusTyped(ev.key)
    }
  }

  // Type-ahead: typed keys spell one prefix ("P4"), and the first item whose label it starts goes into focus.
  const typeAhead = createTypeAhead()

  const focusTyped = (key: string) => {
    const buttons = menuButtons()
    const idx = buttons.findIndex(b => b === document.activeElement)
    typeAheadMatch(buttons, idx, typeAhead(key), b => b.dataset.label ?? '')?.focus()
  }

  const menuButtons = (): HTMLButtonElement[] =>
    container
      ? (Array.from(
          container.querySelectorAll('button[role="menuitem"]:not(:disabled)')
        ) as HTMLButtonElement[])
      : []

  const focusNext = (delta: number) => {
    if (!container) return
    const buttons = menuButtons()
    if (buttons.length === 0) return
    const idx = buttons.findIndex(
      b => b === (document.activeElement as HTMLButtonElement)
    )
    const next =
      ((idx >= 0 ? idx : -1) + delta + buttons.length) % buttons.length
    buttons[next].focus()
  }

  $effect(() => {
    window.addEventListener('keydown', onEscape, true)
    window.addEventListener('keydown', onKeydown)
    return () => {
      window.removeEventListener('keydown', onEscape, true)
      window.removeEventListener('keydown', onKeydown)
    }
  })
</script>

<!-- Stable Portal Host: Never unmounts, stays as a child of document.body -->
<div class="gp-context-menu-portal-root" use:portal>
  {#if contextMenuState.current}
    {@const menu = contextMenuState.current}
    <!-- Transition Unit: Contains main menu AND submenus, fades as one unit.
         A deliberate overlay over the page (data-overlay, for the layout check). -->
    <div class="context-menu-transition-unit" data-overlay>
      <MenuPanel
        x={menu.x}
        y={menu.y}
        rises={menu.rises}
        zIndex={menu.zIndex}
        width={menu.width ?? MENU_WIDTH}
        maxHeight={listMaxHeight(menu.maxHeight ?? MENU_MAX_HEIGHT, menu.y, menu.rises, menu.search ? SEARCH_HEIGHT : 0)}
        bind:element={menuElement}
      >
        {#snippet header()}
          {#if menu.search}
            <div class="search">
              <Search size={16} strokeWidth={1.75} aria-hidden="true" />
              <input
                type="text"
                bind:value={query}
                bind:this={searchInput}
                placeholder={menu.search}
                aria-label={menu.search}
                autocomplete="off"
                spellcheck="false"
                use:focusSearch
                onkeydown={onSearchKeydown}
              />
            </div>
          {/if}
        {/snippet}
        {#if shownItems.length}
          <MenuList
            items={shownItems}
            parentZIndex={menu.zIndex}
            selectionMode={menu.selectionMode}
            bind:list={container}
          />
        {:else if menu.search && query}
          <p class="no-match">Nothing matches "{query}"</p>
        {/if}
      </MenuPanel>

      <!-- Submenus portal into this container, sharing the parent's fade -->
      <div id="gp-context-menu-portal-host"></div>
    </div>
  {/if}
</div>

<style>
  .gp-context-menu-portal-root {
    position: fixed;
    top: 0;
    left: 0;
    width: 0;
    height: 0;
    z-index: 9999;
    pointer-events: none;
  }

  .context-menu-transition-unit {
    pointer-events: none;
  }

  .search {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 0 16px;
    height: 40px;
    border-bottom: 1px solid var(--c-border);
    color: var(--c-darkgrey);
  }

  .search input {
    flex: 1;
    min-width: 0;
    border: none;
    outline: none;
    background: transparent;
    font: inherit;
    font-size: var(--text-md);
    color: var(--c-black);
  }

  .search input::placeholder {
    color: var(--c-darkgrey);
    opacity: 1;
  }

  .no-match {
    margin: 0;
    padding: 12px 16px;
    font-size: var(--text-md);
    color: var(--c-darkgrey);
  }
</style>
