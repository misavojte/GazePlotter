<script lang="ts">
  import ChevronDown from 'lucide-svelte/icons/chevron-down'
  import Pencil from 'lucide-svelte/icons/pencil'
  import { useTooltipAction } from '$lib/tooltip'
  import { untrack } from 'svelte'
  import { useContextMenuAction } from '$lib/context-menu'

  const contextMenuAction = useContextMenuAction()
  import type {
    MenuActionItem,
    MenuItem,
  } from '$lib/context-menu'
  import InputScaffold from './InputScaffold.svelte'
  import {
    createSelectChangeEvent,
    createSelectMenuItems,
    getSelectLabel,
    isSelectionEmpty,
    steppedSelectOption,
    typedSelectOption,
    type SelectOption,
  } from './select'

  interface Props {
    options?: readonly SelectOption[]
    disabled?: boolean
    label?: string
    /** Accessible name for the trigger when no visible label is rendered. */
    ariaLabel?: string
    value?: string | string[]
    multiple?: boolean
    compact?: boolean
    placeholder?: string
    /** Optional secondary line rendered below the trigger (e.g. parameter readout). */
    subLabel?: string
    /** Message rendered as a disabled item when `options` is empty. */
    emptyMessage?: string
    /** Multi-selection "Mixed": the bound plots disagree on this field. Shows a
     *  neutral "varies" trigger with nothing highlighted; picking an option
     *  still applies normally (and resolves the divergence). */
    mixed?: boolean
    /** "Edit…" beside the trigger, opening the library this select picks from.
     *  `label` names what it edits, for its tooltip and accessible name. */
    editAction?: { label: string; onclick: () => void }
    /** A CSS background shown as a small swatch before the label (a colour scale). */
    swatch?: string
    onchange?: (event: CustomEvent<string | string[]>) => void
  }

  let {
    options = [],
    disabled = false,
    label = '',
    ariaLabel,
    multiple = false,
    value = $bindable<string | string[]>(multiple ? [] : (options[0]?.value ?? '')),
    compact = false,
    placeholder,
    subLabel,
    emptyMessage,
    mixed = false,
    editAction,
    swatch,
    onchange = () => {},
  }: Props = $props()

  // The app's tooltip names what the pencil edits. Resolved only for a
  // select that has one: plain selects also render outside the session.
  const tooltipAction = untrack(() => editAction) ? useTooltipAction() : undefined

  let isOpen = $state(false)
  let wrapperEl = $state<HTMLDivElement | null>(null)
  let wrapperWidth = $state<number | undefined>(undefined)

  // In a pane row the menu reaches from the trigger to the row's right edge,
  // so a narrow trigger (a time range's event source) still lists its
  // options on one line each, and the menu stays anchored to its trigger.
  let rowSpan = $state<number | undefined>(undefined)

  $effect(() => {
    if (!wrapperEl) return
    const body = wrapperEl.closest<HTMLElement>('[data-pane-body]')
    const measure = () => {
      wrapperWidth = wrapperEl!.getBoundingClientRect().width
      if (!body) return
      const right = body.getBoundingClientRect().right - parseFloat(getComputedStyle(body).paddingRight)
      rowSpan = right - wrapperEl!.getBoundingClientRect().left
    }
    const ro = new ResizeObserver(measure)
    ro.observe(wrapperEl)
    if (body) ro.observe(body)
    return () => ro.disconnect()
  })

  const triggerId = untrack(() => `select-${crypto.randomUUID()}`)

  const currentSelection = $derived(
    mixed
      ? (multiple ? [] : '')
      : multiple
        ? (Array.isArray(value) ? value : [])
        : value
  )

  const triggerLabel = $derived(
    mixed
      ? (placeholder ?? 'Mixed (varies)')
      : getSelectLabel(currentSelection, options, placeholder)
  )

  const showPlaceholder = $derived(
    mixed || (Boolean(placeholder) && isSelectionEmpty(currentSelection, options))
  )

  function handleSelectionChange(nextValue: string) {
    if (multiple) {
      const arr = Array.isArray(value) ? value : []
      const next = arr.includes(nextValue)
        ? arr.filter(v => v !== nextValue)
        : [...arr, nextValue]
      try {
        value = next
      } catch (e) {
        // Safe safeguard: ignore read-only mutation crashes in Svelte 5 when passed a derived prop
      }
      onchange(createSelectChangeEvent(next))
    } else {
      try {
        value = nextValue
      } catch (e) {
        // Safe safeguard: ignore read-only mutation crashes in Svelte 5 when passed a derived prop
      }
      onchange(createSelectChangeEvent(nextValue))
    }
  }

  // Keys typed within TYPE_AHEAD_MS spell one prefix, as in the open menu.
  const TYPE_AHEAD_MS = 600
  let typed = ''
  let typedAt = 0

  function pick(option: SelectOption) {
    handleSelectionChange(option.value)
    option.onAction?.(option.value)
  }

  // On the closed trigger, Up/Down steps the value, Home/End jump to the ends
  // and typing jumps to an option, as a native select does. A typed key
  // nothing matches passes on.
  function handleTriggerKeydown(event: KeyboardEvent) {
    if (multiple || isOpen || disabled) return
    if (event.altKey || event.ctrlKey || event.metaKey) return
    const direction = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
    if (direction !== 0) {
      if (event.shiftKey) return
      event.preventDefault()
      const next = steppedSelectOption(options, String(currentSelection), direction)
      if (next) pick(next)
      return
    }
    if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      // From no current option, the stepper enters at the first or the last.
      const end = steppedSelectOption(options, '', event.key === 'Home' ? 1 : -1)
      if (end && end.value !== currentSelection) pick(end)
      return
    }
    if (event.key.length !== 1 || event.key === ' ') return
    const now = Date.now()
    typed = (now - typedAt < TYPE_AHEAD_MS ? typed : '') + event.key.toLowerCase()
    typedAt = now
    const match = typedSelectOption(options, String(currentSelection), typed)
    if (!match) return
    event.preventDefault()
    if (match.value !== currentSelection) pick(match)
  }

  const optionItems = $derived(
    createSelectMenuItems(options, currentSelection, handleSelectionChange)
  )

  const menuItems = $derived.by<MenuItem[]>(() => {
    const out: MenuItem[] = [...optionItems]
    if (optionItems.length === 0 && emptyMessage) {
      const empty: MenuActionItem = {
        label: emptyMessage,
        disabled: true,
        closeOnAction: false,
      }
      out.push(empty)
    }
    return out
  })

  const menuConfig = $derived({
    items: menuItems,
    position: 'bottom' as const,
    horizontalAlign: 'start' as const,
    offset: 4,
    selectionMode: (multiple ? 'checkbox' : 'radio') as 'radio' | 'checkbox',
    // Options with a swatch need room for it beside the name.
    width: options.some(o => 'thumbnail' in o && o.thumbnail)
      ? Math.max(rowSpan ?? wrapperWidth ?? 0, 248)
      : Math.max(rowSpan ?? 0, wrapperWidth ?? 0) || undefined,
    disabled,
    onOpen: () => {
      isOpen = true
    },
    onClose: () => {
      isOpen = false
    },
  })
</script>

{#snippet trigger()}
  <div bind:this={wrapperEl} class="select-wrapper" class:compact={compact} use:contextMenuAction={menuConfig}>
    <button
      type="button"
      id={triggerId}
      class="trigger"
      class:compact={compact}
      class:disabled
      class:open={isOpen}
      {disabled}
      aria-label={ariaLabel}
      aria-expanded={isOpen}
      aria-haspopup="listbox"
      onkeydown={handleTriggerKeydown}
    >
      <span class="trigger-content">
        {#if swatch}<span class="swatch" style:background={swatch} aria-hidden="true"></span>{/if}
        <span class="label" class:placeholder={showPlaceholder} title={triggerLabel}>{triggerLabel}</span>
        <div class="svg-wrap" class:open={isOpen}>
          {#if compact}
            <!-- The pane's one caret: a 12px chevron, the same stroke as every pane arrow. -->
            <svg class="caret" viewBox="0 0 12 12" aria-hidden="true"><path d="M3.5 4.75 L6 7.25 L8.5 4.75" /></svg>
          {:else}
            <ChevronDown strokeWidth={1} />
          {/if}
        </div>
      </span>
    </button>
    {#if subLabel}
      <div class="sub-label">{subLabel}</div>
    {/if}
  </div>
{/snippet}

<InputScaffold {label} id={triggerId} compact={compact} showLabel={!!label}>
  {#if editAction && tooltipAction}
    <div class="with-edit">
      {@render trigger()}
      <button
        type="button"
        class="edit"
        aria-label="{editAction.label}…"
        use:tooltipAction={{ content: `${editAction.label}…`, position: 'bottom', horizontalAlign: 'end' }}
        onclick={editAction.onclick}
      >
        <Pencil size={13} strokeWidth={1.75} aria-hidden="true" />
      </button>
    </div>
  {:else}
    {@render trigger()}
  {/if}
</InputScaffold>

<style>
  .select-wrapper {
    position: relative;
    width: 170px;
    font-family: var(--font-sans);
    --gp-field-bg: var(--c-white);
    user-select: none;
  }

  .select-wrapper.compact {
    display: flex;
    flex-direction: column;
    /* Fills the container in dense UI surfaces (panes, sidesheets) — replaces
       the old `.body :global(.select-wrapper) { width: 100% }` override. */
    width: 100%;
    margin-bottom: 0;
    gap: 4px;
  }

  .select-wrapper:not(:has(.trigger:disabled)):hover,
  .select-wrapper:has(.trigger.open) {
    --gp-field-bg: var(--c-lightgrey);
  }

  .select-wrapper:has(.trigger:disabled) {
    --gp-field-bg: var(--c-lightgrey);
  }

  .trigger {
    background: var(--c-white);
    border: 1px solid var(--c-midgrey);
    border-radius: var(--rounded-md);
    height: 34px;
    padding: 0.25em 0.5em;
    padding-right: 22px;
    font-size: var(--text-md);
    color: var(--c-black);
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    position: relative;
    transition: all var(--transition-normal) ease;
    font-weight: 400;
    line-height: 24px;
    letter-spacing: 0.00938em;
    width: 100%;
    box-sizing: border-box;
  }

  .trigger:disabled {
    border-color: var(--c-border);
    background-color: var(--c-lightgrey);
    color: var(--c-darkgrey);
    cursor: not-allowed;
  }

  /* Hover and open are neutral: a tint and a firmer edge, never a colour change. */
  .select-wrapper:not(:has(.trigger:disabled)):hover .trigger,
  .trigger.open {
    background: var(--c-lightgrey);
    border-color: var(--c-darkgrey);
  }

  .trigger:not(.disabled):focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
  }

  .trigger-content {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
    min-width: 0;
  }

  .trigger-content > .label {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  /* A colour scale's swatch before its name. */
  .swatch {
    flex: 0 0 48px;
    height: 12px;
    margin-right: 8px;
    border-radius: 3px;
    box-shadow: inset 0 0 0 1px var(--c-border);
  }

  .trigger-content:has(.swatch) {
    justify-content: flex-start;
  }

  .label.placeholder {
    color: var(--c-darkgrey);
  }

  /* Compact = the dense-panel soft well, shared with InputNumber, InputColor and
     SegmentedControl: one height, radius, fill, edge and text inset. */
  .compact .trigger,
  .trigger.compact {
    height: 28px;
    border: 0;
    border-radius: var(--rounded-field);
    background: var(--c-well);
    box-shadow: inset 0 0 0 1px var(--c-well-edge);
    font-size: var(--text-sm);
    font-family: var(--font-small);
    line-height: 16px;
    letter-spacing: 0;
    padding-left: 8px;
    padding-right: 24px;
    transition: box-shadow var(--transition-fast) var(--ease-standard);
  }

  .select-wrapper.compact:not(:has(.trigger:disabled)):hover .trigger,
  .compact .trigger.open {
    background: var(--c-well);
    border-color: transparent;
    box-shadow: inset 0 0 0 1px var(--c-well-edge-hover);
  }

  .caret {
    width: 12px;
    height: 12px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.25;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .compact .svg-wrap {
    right: 8px;
    width: 12px;
  }

  .with-edit {
    display: flex;
    gap: 4px;
    min-width: 0;
  }

  .with-edit > :global(.select-wrapper) {
    flex: 1 1 auto;
    min-width: 0;
  }

  /* The pencil opens the library the select picks from: a 28px square in the
     fields' well (same height, radius, fill and hairline), so the row ends
     on the same right edge as every control. Named by the app tooltip. */
  .edit {
    position: relative;
    flex: 0 0 28px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: var(--rounded-field);
    background: var(--c-well);
    box-shadow: inset 0 0 0 1px var(--c-well-edge);
    color: var(--c-darkgrey);
    cursor: pointer;
    transition:
      box-shadow var(--transition-fast) var(--ease-standard),
      color var(--transition-fast) var(--ease-standard);
  }

  .edit:hover {
    color: var(--c-black);
    box-shadow: inset 0 0 0 1px var(--c-well-edge-hover);
  }

  .edit::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--c-black);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--transition-fast) var(--ease-standard);
  }

  .edit:active::after {
    opacity: var(--state-pressed);
  }

  .edit:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
  }

  .svg-wrap {
    position: absolute;
    right: 3px;
    top: 0;
    height: 100%;
    width: 15px;
    pointer-events: none;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--c-darkgrey);
    transition:
      transform var(--transition-normal) ease,
      color var(--transition-normal) ease;
  }

  .select-wrapper:not(:has(.trigger:disabled)):hover .svg-wrap,
  .trigger:not(.disabled):focus-visible .svg-wrap,
  .trigger.open .svg-wrap {
    color: var(--c-black);
  }

  .svg-wrap.open {
    transform: rotate(180deg);
  }

  .sub-label {
    color: var(--c-darkgrey);
    font-size: var(--text-xs);
    font-family: var(--font-small);
    line-height: var(--leading-tight);
    letter-spacing: 0.01em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    padding-left: 2px;
    box-sizing: border-box;
  }

  * {
    box-sizing: border-box;
  }

  :focus {
    outline: none;
  }
</style>
