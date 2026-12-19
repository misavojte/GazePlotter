<script lang="ts">
  import Swatch from './Swatch.svelte'

  interface Props {
    label: string
    sublabel?: string
    /** A short note at the row's end ("12 occurrences"), inside the label so clicking it toggles too. */
    end?: string
    /** The item's colour, its swatch before its name. */
    swatch?: string
    checked?: boolean
    compact?: boolean
    id?: string
    ariaLabel?: string
    disabled?: boolean
    /** Greyed like a disabled box, still tickable (a row set apart). */
    greyed?: boolean
    /** Multi-selection "Mixed": the bound plots disagree on this field. Renders
     *  the indeterminate (tri-state) box; the first click resolves it to a
     *  concrete value applied to all. */
    mixed?: boolean
    onchange?: (event: CustomEvent) => void
  }
  import { untrack } from 'svelte'
  import { inPaneRow } from './paneRow'

  let {
    label,
    sublabel,
    end,
    swatch,
    checked = $bindable(false),
    compact = false,
    id,
    ariaLabel,
    disabled = false,
    greyed = false,
    mixed = false,
    onchange = () => {},
  }: Props = $props()

  // Pane row: the label takes the label column and the box sits where every
  // other control starts.
  const paneRow = inPaneRow()
  const row = $derived(paneRow && compact)

  const generatedId = untrack(() => `check-${crypto.randomUUID()}`)
  const inputId = $derived(id ?? generatedId)

  const hasLabel = $derived(!!label || !!sublabel)

  const displayChecked = $derived(mixed ? false : !!checked)

  function handleChange(event: Event) {
    const target = event.currentTarget as HTMLInputElement
    checked = target.checked
    onchange(new CustomEvent('change', { detail: target.checked }))
  }
</script>

<label class={[!hasLabel && 'noLabel', compact && 'compact', disabled && 'disabled', (disabled || greyed) && 'greyed', row && 'row']}>
  <span class={['check-wrap', compact && 'size-xs', compact && 'compact']}>
    <input
      type="checkbox"
      class="check"
      id={inputId}
      checked={displayChecked}
      indeterminate={mixed}
      aria-label={ariaLabel}
      disabled={disabled}
      onchange={handleChange}
    />
    <svg
      class="check-icon"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <path pathLength="1" d="M2.85 8.2L6.3 11.45L13.15 4.65" />
    </svg>
    <svg
      class="dash-icon"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3.5 8 L12.5 8" />
    </svg>
  </span>
  {#if hasLabel}
    <div class="label-content">
      <span class={['main-label', !!swatch && 'swatched']}>{#if swatch}<Swatch color={swatch} />{/if}{label}</span>
      {#if sublabel}
        <span class="sub-label">{sublabel}</span>
      {/if}
    </div>
  {/if}
  {#if end}<span class="end">{end}</span>{/if}
</label>

<style>
  label {
    display: flex;
    align-items: flex-start;
    cursor: pointer;
    gap: 8px;
    padding: 4px 0;
  }

  .main-label.swatched {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .end {
    flex: none;
    margin-left: auto;
    padding-left: 8px;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
    font-variant-numeric: tabular-nums;
  }

  label.greyed {
    opacity: 0.55;
  }

  label.disabled {
    cursor: not-allowed;
  }

  label.disabled .check {
    cursor: not-allowed;
  }

  label.noLabel {
    padding: 0;
    gap: 0;
  }

  label.compact {
    align-items: center;
    gap: 8px;
    padding: 2px 0;
  }

  .check-wrap {
    --check-size: 16px;
    --check-icon-size: 10px;
    --check-stroke: 2.2px;
    position: relative;
    display: inline-flex;
    width: var(--check-size);
    height: var(--check-size);
    margin-top: 1px;
    flex-shrink: 0;
  }

  .check-wrap.compact,
  label.noLabel .check-wrap {
    margin-top: 0;
  }

  .check-wrap.size-xs {
    --check-size: 14px;
    --check-icon-size: 9px;
    --check-stroke: 2px;
  }

  .check {
    appearance: none;
    cursor: pointer;
    width: 100%;
    height: 100%;
    margin: 0;
    background: var(--c-white);
    border: 1px solid var(--c-border);
    border-radius: var(--rounded);
    box-sizing: border-box;
    transition:
      background-color var(--transition-fast) ease,
      border-color var(--transition-fast) ease,
      box-shadow var(--transition-fast) ease,
      transform var(--transition-fast) ease;
  }

  .check:hover:not(:disabled) {
    border-color: var(--c-midgrey);
  }

  /* Indeterminate = "Mixed" across a multi-selection: filled box with a dash.
     Checked is the one "on" colour. */
  .check:checked,
  .check:indeterminate {
    background: var(--c-on);
    border-color: var(--c-on);
  }

  .check:active {
    transform: scale(0.96);
  }

  .check:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 2px;
  }

  /* Compact: the dense-panel well at 16px. An empty box has no value text to
     identify it, so its hairline sits one step firmer than a field's. */
  .check-wrap.compact {
    --check-size: 16px;
    --check-icon-size: 10px;
  }

  .compact .check {
    border: 0;
    background: var(--c-well);
    box-shadow: inset 0 0 0 1px var(--c-well-edge-hover);
  }

  .compact .check:hover:not(:disabled) {
    box-shadow: inset 0 0 0 1px var(--c-well-edge-strong);
  }

  .compact .check:checked,
  .compact .check:indeterminate {
    background: var(--c-on);
    box-shadow: none;
  }

  .compact .check:focus-visible {
    outline-offset: 1px;
  }

  /* Pane row: a setting like the others, its name in the label column and
     a switch where every control starts. A yes or no among fields reads as
     one more row, never as a stray box under them. */
  label.row {
    display: grid;
    grid-template-columns: 120px auto;
    column-gap: 8px;
    align-items: center;
    justify-content: start;
    min-height: var(--row-height);
    padding: 0;
  }

  label.row .label-content {
    grid-column: 1;
    grid-row: 1;
    min-width: 0;
  }

  label.row .check-wrap {
    grid-column: 2;
    grid-row: 1;
    width: 32px;
    height: 18px;
    margin-left: 2px;
  }

  label.row .check {
    border: 0;
    border-radius: 9px;
    background: var(--c-midgrey);
    box-shadow: none;
    transition: background-color 160ms var(--ease-standard);
  }

  label.row .check:hover:not(:disabled) {
    box-shadow: none;
    background: var(--c-faint);
  }

  /* On is the one "on" colour, the same as a ticked box. */
  label.row .check:checked,
  label.row .check:checked:hover:not(:disabled) {
    background: var(--c-on);
  }

  label.row .check:indeterminate {
    background: var(--c-faint);
  }

  label.row .check:active {
    transform: none;
  }

  /* The knob: slides to the on side; stays in the middle while the selected
     plots disagree. */
  label.row .check-wrap::after {
    content: '';
    position: absolute;
    top: 2px;
    left: 2px;
    width: 14px;
    height: 14px;
    border-radius: 50%;
    background: var(--c-white);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--c-black) 30%, transparent);
    pointer-events: none;
    transition: transform 160ms var(--ease-standard);
  }

  label.row .check-wrap:has(.check:checked)::after {
    transform: translateX(14px);
  }

  label.row .check-wrap:has(.check:indeterminate)::after {
    transform: translateX(7px);
  }

  label.row .check-icon,
  label.row .dash-icon {
    display: none;
  }

  label.row.compact .main-label {
    color: var(--c-darkgrey);
    font-weight: 400;
    font-family: inherit;
  }

  label.row.compact .main-label {
    font-size: var(--text-md);
    line-height: 16px;
    letter-spacing: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .check-icon,
  .dash-icon {
    position: absolute;
    top: 50%;
    left: 50%;
    width: var(--check-icon-size);
    height: var(--check-icon-size);
    pointer-events: none;
    opacity: 0;
    transform: translate(-50%, -50%);
  }

  .check-icon path,
  .dash-icon path {
    fill: none;
    stroke: var(--c-white);
    stroke-width: var(--check-stroke);
    stroke-linecap: round;
  }

  .check-icon path {
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }

  .check:checked + .check-icon,
  .check:indeterminate ~ .dash-icon {
    opacity: 1;
  }

  .label-content {
    display: flex;
    flex-direction: column;
    gap: 2px;
    flex: 1;
  }

  .main-label {
    font-weight: 500;
    color: var(--c-black);
    line-height: var(--leading-normal);
  }

  label.compact .main-label {
    font-size: var(--text-xs);
    font-family: var(--font-small);
    color: var(--c-darkgrey);
    font-weight: 400;
    line-height: var(--leading-tight);
    letter-spacing: 0.01em;
  }

  .sub-label {
    font-size: var(--text-md);
    color: var(--c-darkgrey);
    line-height: var(--leading-normal);
    margin-top: 2px;
  }

  label.compact .label-content {
    gap: 1px;
  }

  label.compact .sub-label {
    margin-top: 0;
    font-size: var(--text-2xs);
    font-family: var(--font-small);
    line-height: var(--leading-tight);
  }

  @media (prefers-reduced-motion: reduce) {
    .check,
    label.row .check,
    label.row .check-wrap::after {
      transition: none;
    }
  }
</style>
