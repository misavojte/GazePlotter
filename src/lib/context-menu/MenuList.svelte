<script lang="ts">
  import { useTooltipAction } from '$lib/tooltip'
  import Check from 'lucide-svelte/icons/check'
  import CircleAlert from 'lucide-svelte/icons/circle-alert'
  import ChevronRight from 'lucide-svelte/icons/chevron-right'
  import { highlightMenuItem, shouldCloseMenuOnAction } from './behavior'
  import { useContextMenu } from './contextMenuState.svelte'
  import {
    type MenuInteractiveItem,
    type MenuItem,
    isMenuComponentItem,
    isMenuDivider,
    isMenuFlyoutItem,
  } from './types'
  import { MENU_MAX_HEIGHT } from './const'
  import { flyoutPlacement } from './layout'
  import MenuList from './MenuList.svelte'
  import MenuPanel from './MenuPanel.svelte'

  /**
   * One menu level's item list: dividers, action items, and flyout rows, which
   * open the next level (a nested list or a component) in its own panel.
   * Shared by the main menu and every submenu, so items render and behave
   * identically at every depth. Enter/Space need no handling here: the items
   * are native buttons, which activate on those keys by themselves.
   */
  interface Props {
    items: MenuItem[]
    /** z-index of the menu level hosting this list; flyouts open one above. */
    parentZIndex: number
    /** When set, value-bearing items render a leading radio/checkbox indicator. */
    selectionMode?: 'radio' | 'checkbox'
    /** The list element (the main menu binds it for arrow-key navigation). */
    list?: HTMLUListElement | null
  }

  let {
    items,
    parentZIndex,
    selectionMode = undefined,
    list = $bindable(null),
  }: Props = $props()
  const tooltipAction = useTooltipAction()

  const contextMenuState = useContextMenu()

  // The open flyout on this level, placed when its row was clicked.
  let open = $state<{ label: string; x: number; y: number; width: number } | null>(null)

  // Reset when a new menu session opens, so a fresh menu doesn't inherit the
  // previous session's open flyout during the fade transition.
  $effect(() => {
    if (contextMenuState.current) {
      open = null
    }
  })

  const close = () => contextMenuState.reset()

  const handleItemClick = (it: MenuInteractiveItem, row: HTMLElement) => {
    if (it.disabled) return

    if (it.value !== undefined) {
      it.onAction?.(it.value)
    } else {
      it.onAction?.()
    }

    if (selectionMode === 'checkbox') {
      it.isHighlighted = !it.isHighlighted
    } else {
      highlightMenuItem(items, it.label)
    }

    if (isMenuFlyoutItem(it)) {
      open =
        open?.label === it.label || it.label === undefined
          ? null
          : { label: it.label, ...flyoutPlacement(it, (row.closest('li') ?? row).getBoundingClientRect()) }
    } else if (shouldCloseMenuOnAction(it)) {
      close()
    }
  }
</script>

<ul bind:this={list}>
  {#each items as it}
    {#if isMenuDivider(it)}
      {#if it.label}
        <li class="heading" role="presentation">{it.label}</li>
      {:else}
        <li class="divider" role="presentation"></li>
      {/if}
    {:else}
      {@const showIndicator =
        selectionMode !== undefined && it.value !== undefined}
      {@const flyout = isMenuFlyoutItem(it) ? it : null}
      {@const isOpen = flyout !== null && open !== null && open.label === it.label}
      <li class:has-secondary={!!it.secondaryAction}>
        <!-- data-label: what type-ahead matches, the label alone (never the detail or the aside). -->
        <button
          role="menuitem"
          data-label={it.label}
          aria-haspopup={flyout ? 'true' : undefined}
          aria-expanded={flyout ? isOpen : undefined}
          class:active={isOpen}
          class:selected={it.isHighlighted}
          class:has-secondary={!!it.secondaryAction}
          disabled={it.disabled}
          onclick={e => {
            e.stopPropagation()
            handleItemClick(it, e.currentTarget)
          }}
        >
          {#if showIndicator}
            <span
              class={`indicator ${selectionMode}`}
              class:checked={it.isHighlighted}
            >
              {#if selectionMode === 'checkbox' && it.isHighlighted}
                <Check size={10} strokeWidth={2.5} />
              {/if}
            </span>
          {/if}
          {#if it.thumbnail}
            <!-- SVG built by our own code (plot glyphs, palette swatches from
                 hex-validated colours), never free user text. A select shows it
                 beside its radio. -->
            <span class="thumbnail" aria-hidden="true">{@html it.thumbnail}</span>
          {:else if !showIndicator && it.icon}
            {@const Icon = it.icon}
            <Icon size={'1em'} strokeWidth={1} />
          {/if}
          {#if it.disabled && it.disabledReason}
            <span class="item-body">
              <span class="item-label" use:tooltipAction={{ content: it.label ?? '', whenClipped: true }}>{it.label}</span>
              <span class="item-detail reason">
                <CircleAlert size={11} strokeWidth={2} aria-hidden="true" />{it.disabledReason}
              </span>
            </span>
          {:else if it.detail}
            <span class="item-body">
              <span class="item-label" use:tooltipAction={{ content: it.label ?? '', whenClipped: true }}>{it.label}</span>
              <span class="item-detail" use:tooltipAction={{ content: it.detail, whenClipped: true }}>{it.detail}</span>
            </span>
          {:else}
            {it.label}
          {/if}
          {#if it.aside}
            <span class="item-aside">{it.aside}</span>
          {/if}
          {#if flyout}
            <ChevronRight class="arrow" size={14} strokeWidth={2} aria-hidden="true" />
          {/if}
        </button>
        {#if flyout && open && isOpen}
          <MenuPanel
            host="gp-context-menu-portal-host"
            x={open.x}
            y={open.y}
            zIndex={parentZIndex + 1}
            width={open.width}
            maxHeight={`${MENU_MAX_HEIGHT}px`}
          >
            {#if isMenuComponentItem(flyout)}
              {@const Flyout = flyout.component}
              <div
                class="custom"
                onclick={e => e.stopPropagation()}
                onkeydown={e => e.stopPropagation()}
                role="presentation"
              >
                <Flyout {...flyout.componentProps} {close} />
              </div>
            {:else}
              <MenuList items={flyout.children} parentZIndex={parentZIndex + 1} />
            {/if}
          </MenuPanel>
        {/if}
        {#if it.secondaryAction}
          {@const SecIcon = it.secondaryAction.icon}
          <button
            type="button"
            class="secondary-action"
            aria-label={it.secondaryAction.label}
            use:tooltipAction={{ content: it.secondaryAction.label }}
            onclick={ev => {
              ev.stopPropagation()
              it.secondaryAction!.onAction()
              close()
            }}
          >
            <SecIcon size={13} strokeWidth={1.5} />
          </button>
        {/if}
      </li>
    {/if}
  {/each}
</ul>

<style>
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  li.divider {
    height: 1px;
    background: var(--c-border);
    margin: 4px 0;
  }

  /* A labelled divider: the heading of the items below it. */
  li.heading {
    padding: 8px 12px 4px;
    font-size: var(--text-xs);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--c-darkgrey);
  }

  li.heading:first-child {
    padding-top: 4px;
  }

  .thumbnail {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    width: 48px;
    height: 32px;
    border-radius: var(--rounded);
    background: var(--c-white);
    box-shadow: inset 0 0 0 1px var(--c-border);
    overflow: hidden;
  }

  /* A colour-scale swatch is its own shape: no card around it. */
  .thumbnail:has(> :global(svg[height='12'])) {
    height: 12px;
    background: none;
    box-shadow: none;
  }

  button:disabled .thumbnail {
    opacity: 0.5;
    filter: grayscale(1);
  }

  .item-detail.reason {
    display: flex;
    align-items: center;
    gap: 4px;
    color: var(--c-warning);
  }

  button:has(.thumbnail) {
    gap: 10px;
    padding: 4px 8px;
  }

  button[role='menuitem'] {
    background: none;
    border: none;
    padding: 6px 12px;
    font-size: var(--text-md);
    color: var(--c-black);
    cursor: pointer;
    text-align: left;
    display: flex;
    align-items: center;
    gap: 8px;
    transition: background var(--transition-fast) ease;
    border-radius: var(--rounded-md);
    margin: 0 4px;
    width: calc(100% - 8px);
  }

  button[role='menuitem']:focus-visible {
    outline: 2px solid var(--c-brand);
    outline-offset: -2px;
  }

  button:hover:not(:disabled),
  button.active {
    background: var(--c-lightgrey);
    color: var(--c-black);
  }

  /* A disabled row (a taken option, an empty-state note) reads as unavailable. */
  button:disabled {
    color: var(--c-darkgrey);
    cursor: default;
  }

  button.selected {
    background: color-mix(in srgb, var(--c-brand) 6%, var(--c-white));
  }

  button.selected:hover,
  button.selected.active {
    background: color-mix(in srgb, var(--c-brand) 10%, var(--c-white));
  }

  button.selected:not(:has(.indicator)) {
    color: var(--c-brand);
    font-weight: 500;
  }

  .indicator {
    flex-shrink: 0;
    width: 10px;
    height: 10px;
    border: 1.5px solid var(--c-midgrey);
    transition:
      background var(--transition-fast),
      border-color var(--transition-fast);
  }

  .indicator.radio {
    border-radius: 50%;
    position: relative;
  }

  .indicator.radio.checked {
    border-color: var(--c-brand);
  }

  .indicator.radio.checked::after {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: var(--c-brand);
  }

  .indicator.checkbox {
    border-radius: 2px;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--c-white);
    background: var(--c-white);
  }

  .indicator.checkbox.checked {
    background: var(--c-brand);
    border-color: var(--c-brand);
  }

  .item-body {
    display: flex;
    flex-direction: column;
    gap: 1px;
    min-width: 0;
    flex: 1;
  }

  .item-label {
    line-height: var(--leading-tight);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* A flyout row's chevron, at the row's end. */
  button :global(.arrow) {
    margin-left: auto;
    flex-shrink: 0;
    color: var(--c-darkgrey);
  }

  .custom {
    padding: 8px 12px;
  }

  .item-aside {
    margin-left: auto;
    padding-left: 12px;
    font-size: var(--text-2xs);
    color: var(--c-darkgrey);
    white-space: nowrap;
  }

  .item-detail {
    font-size: var(--text-2xs);
    font-family: var(--font-small);
    color: var(--c-darkgrey);
    line-height: var(--leading-tight);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  button.selected .item-detail {
    color: color-mix(in srgb, var(--c-brand) 70%, var(--c-darkgrey));
  }

  li.has-secondary {
    position: relative;
  }

  button[role='menuitem'].has-secondary {
    padding-right: 32px;
  }

  .secondary-action {
    position: absolute;
    right: 10px;
    top: 50%;
    transform: translateY(-50%);
    opacity: 0;
    pointer-events: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: transparent;
    border: none;
    border-radius: var(--rounded);
    padding: 4px;
    color: var(--c-darkgrey);
    cursor: pointer;
    transition:
      opacity var(--transition-fast) ease,
      background var(--transition-fast) ease,
      color var(--transition-fast) ease;
  }

  li.has-secondary:hover .secondary-action,
  li.has-secondary:focus-within .secondary-action {
    opacity: 1;
    pointer-events: auto;
  }

  .secondary-action:hover {
    background: var(--c-grey);
    color: var(--c-brand);
  }

  .secondary-action:focus-visible {
    outline: 2px solid var(--c-brand);
    outline-offset: -2px;
    opacity: 1;
    pointer-events: auto;
  }
</style>
