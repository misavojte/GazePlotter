<script lang="ts">
  import ChevronDown from 'lucide-svelte/icons/chevron-down'
  import Pencil from 'lucide-svelte/icons/pencil'
  import { useTooltipAttachment } from '$lib/tooltip'
  import { untrack } from 'svelte'
  import { useContextMenuAttachment } from '$lib/context-menu'

  const contextMenu = useContextMenuAttachment()
  import type {
    MenuActionItem,
    MenuItem,
  } from '$lib/context-menu'
  import InputScaffold from './InputScaffold.svelte'
  import { inPaneRow } from './paneRow'
  import {
    createSelectChangeEvent,
    createSelectMenuItems,
    getSelectLabel,
    isSelectionEmpty,
    createTypeAhead,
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
    /** One sentence defining the label's concept, on its hover. */
    definition?: string
    /** A CSS background shown as a small swatch before the label (a colour scale). */
    swatch?: string
    /** Placeholder of the menu's search box ("Search events"); unset, no box. */
    search?: string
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
    definition,
    swatch,
    search,
    onchange = () => {},
  }: Props = $props()

  // The app's tooltip: the whole value when the trigger cuts it off, and what the pencil edits.
  const tooltip = useTooltipAttachment()
  // In a panel's row the whole value is said beside the panel, as every
  // tooltip there; elsewhere above the field.
  const valueTip = inPaneRow() ? ({ position: 'right', beside: '[data-pane]' } as const) : ({ position: 'top' } as const)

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
      ? (placeholder ?? 'Mixed')
      : getSelectLabel(currentSelection, options, placeholder)
  )

  // "Mixed" is a state of the selection, said in ink as a value is; only
  // an empty field's prompt recedes.
  const showPlaceholder = $derived(
    !mixed && Boolean(placeholder) && isSelectionEmpty(currentSelection, options)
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

  const typeAhead = createTypeAhead()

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
    const match = typedSelectOption(options, String(currentSelection), typeAhead(event.key))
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
    search,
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
  <div bind:this={wrapperEl} class={['select-wrapper', compact && 'compact']} {@attach contextMenu(() => menuConfig)}>
    <button
      type="button"
      id={triggerId}
      class={['trigger', compact && 'compact', disabled && 'disabled', isOpen && 'open']}
      {disabled}
      aria-label={ariaLabel}
      aria-expanded={isOpen}
      aria-haspopup="listbox"
      onkeydown={handleTriggerKeydown}
    >
      <span class="trigger-content">
        {#if swatch}<span class="swatch" style:background={swatch} aria-hidden="true"></span>{/if}
        <span class={['label', showPlaceholder && 'placeholder']} {@attach tooltip({ content: triggerLabel, whenClipped: true, ...valueTip })}>{triggerLabel}</span>
        <div class={['svg-wrap', isOpen && 'open']}>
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

<InputScaffold {label} id={triggerId} compact={compact} showLabel={!!label} {definition}>
  {#if editAction}
    <div class="with-edit">
      {@render trigger()}
      <button
        type="button"
        class="edit"
        aria-label="{editAction.label}…"
        {@attach tooltip({ content: `${editAction.label}…`, position: 'right', beside: '[data-pane]' })}
        onclick={editAction.onclick}
      >
        <Pencil size={16} strokeWidth={1.75} aria-hidden="true" />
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
    font-family: inherit;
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

  /* A colour scale's swatch before its name: long enough to read the ramp,
     short enough to leave the name whole. */
  .swatch {
    flex: 0 0 32px;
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
    height: var(--field-height);
    border: 0;
    border-radius: var(--rounded-field);
    background: var(--c-well);
    font-size: var(--text-md);
    font-weight: 500;
    line-height: 16px;
    letter-spacing: 0;
    padding-left: 10px;
    padding-right: 28px;
    transition: box-shadow var(--transition-fast) var(--ease-standard);
  }

  /* A prompt is lighter than a value: what is set stands out down the column. */
  .compact .label.placeholder {
    font-weight: 400;
  }

  /* Hover is the wells' one hover, a hairline (InputNumber, InputColor);
     open keeps a firmer one while its menu is out. */
  .select-wrapper.compact:not(:has(.trigger:disabled)):hover .trigger {
    background: var(--c-well);
    box-shadow: inset 0 0 0 1px var(--c-well-edge-hover);
  }

  .compact .trigger.open {
    background: var(--c-well);
    box-shadow: inset 0 0 0 1px var(--c-well-edge-strong);
  }

  /* Disabled is the wells' one dimming, as InputNumber's. */
  .compact .trigger:disabled {
    background: var(--c-well);
    color: var(--c-black);
    opacity: 0.6;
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
    right: 10px;
    width: 12px;
    color: var(--c-darkgrey);
    transition: transform var(--transition-fast) var(--ease-standard);
  }

  .compact .svg-wrap.open {
    transform: rotate(180deg);
  }

  /* The pencil stands beside the field, its own button with a gap between:
     picking a value and editing the list are two targets that never
     overlap, so neither is hit for the other. */
  /* Level with the field, not with the field and the line under it. */
  .with-edit {
    display: flex;
    align-items: flex-start;
    gap: 4px;
    min-width: 0;
  }

  .with-edit > .select-wrapper {
    flex: 1 1 auto;
    min-width: 0;
  }

  /* In the workspace panel its glyph, not its box, ends on the content's
     edge (--icon-trail, set by the panel). */
  .edit {
    flex: none;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--field-height);
    height: var(--field-height);
    margin-right: calc(-1 * var(--icon-trail, 0px));
    padding: 0;
    border: 0;
    border-radius: var(--rounded-field);
    background: none;
    color: var(--c-darkgrey);
    cursor: pointer;
    transition:
      background-color var(--transition-fast) var(--ease-standard),
      color var(--transition-fast) var(--ease-standard);
  }

  .edit:hover {
    color: var(--c-black);
    background: var(--c-well);
  }

  .edit:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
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
    /* Wraps: the line is read whole, never cut. */
    overflow-wrap: anywhere;
    padding-left: 2px;
    box-sizing: border-box;
  }

  /* Under a well, the line starts where the value does. */
  .compact .sub-label {
    margin-top: 4px;
    padding-left: 10px;
  }

  * {
    box-sizing: border-box;
  }

  @media (prefers-reduced-motion: reduce) {
    .trigger,
    .svg-wrap,
    .edit {
      transition: none;
    }
  }

  :focus {
    outline: none;
  }
</style>
