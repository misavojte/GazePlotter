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
    /** The value actually used while the field is empty: shown after the
     *  placeholder as "Auto (42 px)", and kept while typing (compact only). */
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
  // Empty + an auto value: "Auto" (the placeholder) then "(42 px)", the value
  // actually used. Otherwise just the unit, right after the number.
  const showAuto = $derived(compact && shown === '' && !!autoValue && !mixed)
  // The text the field shows, which sizes the input so the unit follows it.
  const sized = $derived(shown !== '' ? shown : ((mixed ? 'Mixed' : placeholder) ?? ''))
</script>

{#snippet field()}
  <input
    id={inputId}
    type="number"
    class={[compact && 'compact']}
    aria-label={compact && !showLabel ? label : undefined}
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
{/snippet}

<InputScaffold
  {label}
  id={inputId}
  compact={compact}
  fill={compact}
  {showLabel}
>
  {#if compact}
    <!-- The well reads left to right like text: the value, then its unit or
         the value Auto stands for. The whole well is the input's label, so a
         click anywhere in it starts typing. -->
    <label class={['well', disabled && 'disabled']} for={inputId}>
      <span class="value">
        <span class="sizer" aria-hidden="true">{sized || ' '}</span>
        {@render field()}
      </span>
      {#if showAuto}
        <span class="suffix" aria-hidden="true">({autoValue}{unit ? ` ${unit}` : ''})</span>
      {:else if unit && shown !== ''}
        <span class="suffix" aria-hidden="true">{unit}</span>
      {/if}
    </label>
  {:else}
    {@render field()}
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
    gap: 4px;
    height: var(--field-height);
    width: 100%;
    box-sizing: border-box;
    padding: 0 10px;
    border-radius: var(--rounded-field);
    background: var(--c-well);
    font-size: var(--text-md);
    font-weight: 500;
    line-height: 16px;
    font-variant-numeric: tabular-nums;
    cursor: text;
    transition:
      background-color var(--transition-fast) var(--ease-standard),
      box-shadow var(--transition-fast) var(--ease-standard);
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

  /* The input takes its text's width, so the unit sits right after the
     number, as text reads. */
  .value {
    position: relative;
    display: inline-flex;
    align-items: center;
    min-width: 0;
    max-width: 100%;
    height: 100%;
  }

  /* The hidden copy of the shown text sizes the box; the input lies over it. */
  .sizer {
    visibility: hidden;
    white-space: pre;
    min-width: 1ch;
    overflow: hidden;
  }


  input.compact {
    position: absolute;
    inset: 0;
    min-width: 0;
    width: 100%;
    height: 100%;
    padding: 0;
    border: 0;
    border-radius: 0;
    background: none;
    outline: none;
    font: inherit;
    color: var(--c-black);
    text-align: left;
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
</style>
