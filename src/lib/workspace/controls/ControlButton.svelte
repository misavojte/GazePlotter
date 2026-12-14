<script lang="ts">
  import type { LucideIconComponent } from '$lib/shared/icon'
  import { useTooltipAction } from '$lib/tooltip'
  import {
    useContextMenuAction,
    type MenuItem,
    useContextMenu,
  } from '$lib/context-menu'
  import { toMenuItem, type ControlAction } from './config'

  const tooltipAction = useTooltipAction()
  const contextMenuAction = useContextMenuAction()
  const contextMenuState = useContextMenu()

  interface Props {
    label: string
    icon?: LucideIconComponent
    actions: ControlAction[]
    disabled?: boolean
    /** Which side tooltips and menus open on (away from the frame edge). */
    side?: 'left' | 'right' | 'top' | 'bottom'
    /** Render the label as text beside the icon instead of a tooltip. */
    showLabel?: boolean
    /** A short visible name beside the icon; the tooltip keeps `label`. */
    caption?: string
    /** Text in place of an icon (e.g. the zoom percentage). */
    text?: string
    /** Menu search box placeholder; no search box when unset. */
    search?: string
    menuWidth?: number
    menuMaxHeight?: number
  }

  let {
    label,
    icon: Icon,
    actions = [],
    disabled = false,
    side = 'right',
    showLabel = false,
    caption,
    text,
    search,
    menuWidth,
    menuMaxHeight,
  }: Props = $props()

  const menuItems = $derived.by((): MenuItem[] => actions.map(toMenuItem))

  // Opens a menu for several entries, or one entry that is itself a submenu.
  const hasMenu = $derived(
    actions.length > 1 ||
      (actions.length === 1 && (actions[0].children?.length ?? 0) > 0)
  )

  function handleClick() {
    if (disabled) return
    if (actions.length === 1 && actions[0].run && !actions[0].children?.length) {
      actions[0].run()
    }
  }

  const isMenuVisible = $derived(contextMenuState.current !== null)
</script>

<button
  type="button"
  class="control"
  class:with-label={showLabel || caption !== undefined}
  class:with-text={text !== undefined}
  onclick={handleClick}
  {disabled}
  aria-label={label}
  use:tooltipAction={{
    content: label,
    position: side,
    disabled: isMenuVisible || showLabel,
  }}
  use:contextMenuAction={{
    items: hasMenu ? menuItems : undefined,
    position: side,
    horizontalAlign: side === 'top' ? 'center' : 'start',
    verticalAlign: side === 'top' ? 'end' : undefined,
    offset: 14,
    slideFrom: side === 'left' || side === 'right' ? 'left' : 'top',
    search,
    width: menuWidth,
    maxHeight: menuMaxHeight,
    disabled: disabled || !hasMenu,
  }}
>
  {#if text !== undefined}
    <span class="control-text">{text}</span>
  {:else if Icon}
    <Icon size={16} strokeWidth={1.75} />
  {/if}
  {#if showLabel || caption !== undefined}
    <span class="control-label">{caption ?? label}</span>
  {/if}
</button>

<style>
  /* One square button of the workspace bar. */
  .control {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    width: 36px;
    height: 36px;
    padding: 0;
    border: none;
    border-radius: var(--rounded-md);
    background: transparent;
    color: var(--c-darkgrey);
    cursor: pointer;
    transition:
      background-color var(--transition-fast) ease,
      color var(--transition-fast) ease;
  }

  .control:hover:not(:disabled),
  .control:focus-visible {
    background-color: var(--c-lightgrey);
    color: var(--c-black);
  }

  .control:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }

  .control:active:not(:disabled) {
    background-color: var(--c-grey);
  }

  .control:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .control.with-label {
    width: auto;
    padding: 0 12px 0 10px;
    color: var(--c-black);
  }

  .control.with-text {
    width: 48px;
  }

  .control-label {
    font-size: var(--text-md);
    font-weight: 500;
    white-space: nowrap;
  }

  .control-text {
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--c-black);
    font-variant-numeric: tabular-nums;
  }
</style>
