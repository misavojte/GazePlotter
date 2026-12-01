<script lang="ts">
  import { untrack } from 'svelte'
  import InputScaffold from './InputScaffold.svelte'
  import {
    formatInputNumberValue,
    resolveInputNumberCommit,
  } from './numberInput'

  interface Props {
    value?: number
    min?: number
    max?: number
    label: string
    compact?: boolean
    onValueChange?: (value: number | undefined) => void
    disabled?: boolean
    step?: number | string
    placeholder?: string
    allowEmpty?: boolean
    /** Multi-selection "Mixed": the bound plots disagree on this field. Shows an
     *  empty field with a "Mixed" placeholder; typing a value commits it (and
     *  resolves the divergence across the set). */
    mixed?: boolean
    id?: string
    /** Fires after focus leaves the input (the typed draft stops displaying). */
    onBlur?: () => void
    /** Unit shown inside the field after the value (compact only), e.g. "ms". */
    unit?: string
    /** The value actually used while the field is empty ("Auto"): shown after
     *  the placeholder as "· 42 px", and kept while typing (compact only). */
    autoValue?: string
    /** False when the field shares a row whose label is already shown;
     *  `label` then becomes the input's accessible name. */
    showLabel?: boolean
  }

  let {
    value = $bindable(),
    min = 0,
    max,
    label,
    compact = false,
    onValueChange = () => {},
    disabled = false,
    step = 1,
    placeholder,
    allowEmpty = false,
    mixed = false,
    id,
    onBlur,
    unit,
    autoValue,
    showLabel = true,
  }: Props = $props()

  let inputValue = $state('')
  let isFocused = $state(false)

  function commitValue(nextValue: number | undefined) {
    value = nextValue
    onValueChange(nextValue)
  }

  function handleInput(event: Event) {
    const target = event.currentTarget as HTMLInputElement
    inputValue = target.value
    const nextCommit = resolveInputNumberCommit(target.value, allowEmpty)

    if (nextCommit.shouldCommit && nextCommit.value !== value) {
      commitValue(nextCommit.value)
    }
  }

  function handleFocus() {
    isFocused = true
    inputValue = mixed ? '' : formatInputNumberValue(value)
  }

  function handleBlur() {
    isFocused = false
    onBlur?.()
  }

  const generatedId = untrack(() => `number-${crypto.randomUUID()}`)
  const inputId = $derived(id ?? generatedId)

  const shown = $derived(isFocused ? inputValue : mixed ? '' : formatInputNumberValue(value))
  // Empty + an auto value: "Auto" (the placeholder) then "· 42 px", the value
  // actually used in ink. Otherwise just the unit.
  const showAuto = $derived(compact && shown === '' && !!autoValue && !mixed)
</script>

<InputScaffold
  {label}
  id={inputId}
  compact={compact}
  fill={compact}
  {showLabel}
>
  {#if compact}
    <!-- The well holds the value and its unit as one right-aligned cluster. -->
    <span class="well" class:disabled>
      <input
        id={inputId}
        type="number"
        class="compact"
        aria-label={showLabel ? undefined : label}
        {min}
        {max}
        {disabled}
        {step}
        placeholder={mixed ? 'Mixed' : placeholder}
        oninput={handleInput}
        onfocus={handleFocus}
        onblur={handleBlur}
        value={shown}
      />
      {#if showAuto}
        <span class="suffix" aria-hidden="true">· <span class="used">{autoValue}</span>{unit ? ` ${unit}` : ''}</span>
      {:else if unit && shown !== ''}
        <span class="suffix" aria-hidden="true">{unit}</span>
      {/if}
    </span>
  {:else}
    <input
      id={inputId}
      type="number"
      {min}
      {max}
      {disabled}
      {step}
      placeholder={mixed ? 'Mixed' : placeholder}
      oninput={handleInput}
      onfocus={handleFocus}
      onblur={handleBlur}
      value={shown}
    />
  {/if}
</InputScaffold>

<style>
  input {
    height: 34px;
    padding: 0.25em 0.5em;
    border: 1px solid var(--c-midgrey);
    border-radius: var(--rounded-md);
    font-size: var(--text-md);
    font-weight: 400;
    color: var(--c-black);
    width: 170px;
    box-sizing: border-box;
  }

  input:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
  }

  input:disabled {
    background-color: var(--c-lightgrey);
    cursor: not-allowed;
    opacity: 0.7;
  }

  /* Compact: the dense-panel soft well (see Select). */
  .well {
    display: flex;
    align-items: center;
    gap: 3px;
    height: 28px;
    width: 100%;
    box-sizing: border-box;
    padding: 0 8px;
    border-radius: var(--rounded-field);
    background: var(--c-well);
    box-shadow: inset 0 0 0 1px var(--c-well-edge);
    font-size: var(--text-sm);
    font-family: var(--font-small);
    line-height: 16px;
    font-variant-numeric: tabular-nums;
    cursor: text;
    transition: box-shadow var(--transition-fast) var(--ease-standard);
  }

  .well:hover {
    box-shadow: inset 0 0 0 1px var(--c-well-edge-hover);
  }

  .well:focus-within {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
  }

  .well.disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  input.compact {
    flex: 1 1 auto;
    min-width: 0;
    width: auto;
    height: 100%;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    outline: none;
    font: inherit;
    color: var(--c-black);
    text-align: right;
    -moz-appearance: textfield;
    appearance: textfield;
  }

  input.compact::-webkit-outer-spin-button,
  input.compact::-webkit-inner-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }

  input.compact::placeholder {
    color: var(--c-darkgrey);
    opacity: 1;
  }

  .suffix {
    flex: 0 0 auto;
    color: var(--c-darkgrey);
    white-space: nowrap;
  }

  .used {
    color: var(--c-black);
  }
</style>
