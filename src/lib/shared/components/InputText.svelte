<script lang="ts">
  import InputScaffold from './InputScaffold.svelte'
  import { untrack } from 'svelte'
  interface Props {
    value?: string
    label: string
    id?: string
    compact?: boolean
    placeholder?: string
    fill?: boolean
    showLabel?: boolean
    disabled?: boolean
    ariaLabel?: string
    /** Id of text that describes the field (a trailing reach word, a refusal). */
    describedby?: string
    /** The typed value was refused (a taken name): aria-invalid, no visible line. */
    invalid?: boolean
    oninput?: (event: CustomEvent) => void
  }

  let {
    value = $bindable(''),
    label,
    id,
    compact = false,
    placeholder,
    fill = false,
    showLabel = true,
    disabled = false,
    ariaLabel,
    describedby,
    invalid = false,
    oninput = () => {},
  }: Props = $props()

  function handleInput(event: Event) {
    const target = event.target as HTMLInputElement
    value = target.value
    oninput(new CustomEvent('input', { detail: value }))
  }

  const generatedId = untrack(() => `text-${crypto.randomUUID()}`)
  const inputId = $derived(id ?? generatedId)
</script>

<InputScaffold
  {label}
  id={inputId}
  compact={compact}
  fill={fill || compact}
  {showLabel}
>
  <input
    id={inputId}
    type="text"
    class:compact={compact}
    class:fill
    bind:value
    {disabled}
    aria-label={ariaLabel ?? (!showLabel ? label : undefined)}
    aria-describedby={describedby}
    aria-invalid={invalid ? 'true' : undefined}
    oninput={handleInput}
    {placeholder}
  />
</InputScaffold>

<style>
  /* The regular field: same box as InputNumber and the Select trigger. */
  input {
    height: 34px;
    padding: 4px 8px;
    border: 1px solid var(--c-midgrey);
    border-radius: var(--rounded-md);
    font-size: var(--text-md);
    color: var(--c-black);
    width: 170px;
    box-sizing: border-box;
    margin: 0;
  }

  input.fill {
    width: 100%;
  }

  /* Compact: the dense-panel soft well, as the compact Select and InputNumber. */
  input.compact {
    width: 100%;
    height: var(--field-height);
    padding: 0 10px;
    border: 0;
    border-radius: var(--rounded-field);
    background: var(--c-well);
    font-size: var(--text-md);
    font-family: inherit;
    font-weight: 500;
    color: var(--c-black);
    outline: none;
    transition:
      background-color var(--transition-fast) var(--ease-standard),
      box-shadow var(--transition-fast) var(--ease-standard);
  }

  input.compact:hover:not(:disabled) {
    box-shadow: inset 0 0 0 1px var(--c-well-edge-hover);
  }

  input.compact:focus {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
  }

  input.compact[aria-invalid='true'] {
    color: var(--c-error);
  }

  input:disabled {
    background-color: var(--c-lightgrey);
    cursor: not-allowed;
    opacity: 0.7;
  }
</style>
