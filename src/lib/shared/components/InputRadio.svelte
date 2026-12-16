<script lang="ts">
  /**
   * One choice of several. The default layout is the settings pane's
   * compact radios. The `list` layout (design system 3.17) makes each option
   * a list row: 32 px (44 on touch), a 16 px ring 24 px into the row, the
   * label 24 px after it (or after an optional swatch), an optional
   * trailing number at the right edge, and an optional description under
   * the label. A disabled option shows its reason in place of its
   * description, in readable text, and is described by it. `figure` draws a
   * small picture of an option before its label in the list layout, 32 by
   * 20 px, decorative: the label says the same.
   */
  import type { Snippet } from 'svelte'
  import { useTooltipAction } from '$lib/tooltip'

  interface Props {
    options: {
      value: string
      label: string
      /** List layout: the option's meaning, under its label (Secondary). */
      description?: string | null
      /** List layout: why it cannot be picked; replaces the description. */
      reason?: string | null
      disabled?: boolean
      /** List layout: a leading 16 px swatch. */
      swatch?: string | null
      /** List layout: a right-aligned number or short word. */
      trailing?: string | null
    }[]
    layout?: 'default' | 'list'
    legend?: string
    ariaLabel?: string
    value?: string
    compact?: boolean
    direction?: 'column' | 'row'
    /** Multi-selection "Mixed": the bound plots disagree on this field. Shows no
     *  option selected; picking one applies it to all (and resolves it). */
    mixed?: boolean
    /** List layout: a 32 by 20 px drawing of the option with this value, before its label. */
    figure?: Snippet<[string]>
    onchange?: (event: CustomEvent<string>) => void
  }

  let {
    options,
    legend = '',
    ariaLabel,
    value = $bindable(options[0].value),
    layout = 'default',
    compact = false,
    direction = 'column',
    mixed = false,
    figure,
    onchange,
  }: Props = $props()

  const tooltipAction = useTooltipAction()
  const uniqueID = crypto.randomUUID()
  const hasLegend = $derived(legend.trim().length > 0)
  const isRow = $derived(direction === 'row')

  const slugify = (str = ''): string =>
    str.toLowerCase().replace(/ /g, '-').replace(/\./g, '')
</script>

<div
  role="radiogroup"
  class="group-container"
  class:compact
  aria-labelledby={hasLegend ? `label-${uniqueID}` : undefined}
  aria-label={hasLegend ? undefined : ariaLabel}
  id={`group-${uniqueID}`}
>
  {#if hasLegend}
    <div class="legend" id={`label-${uniqueID}`}>
      {legend}
    </div>
  {/if}
  {#if layout === 'list'}
    <div class="list">
      {#each options as option (option.value)}
        {@const optionId = `${slugify(ariaLabel ?? legend)}-${slugify(option.value)}-${uniqueID}`}
        {@const words = option.disabled ? (option.reason ?? null) : (option.description ?? null)}
        <div class="list-option" class:disabled={option.disabled} class:swatched={!!option.swatch} class:figured={!!figure}>
          <input
            class="sr-only"
            type="radio"
            id={optionId}
            name={`group-${uniqueID}`}
            value={option.value}
            disabled={option.disabled}
            checked={!mixed && value === option.value}
            onchange={() => {
              value = option.value
              onchange?.(new CustomEvent('change', { detail: option.value }))
            }}
          />
          <label for={optionId} class="list-label">
            <span class="ring" aria-hidden="true"></span>
            {#if option.swatch}<span class="swatch" style:background={option.swatch} aria-hidden="true"></span>{/if}
            {#if figure}<span class="figure" aria-hidden="true">{@render figure(option.value)}</span>{/if}
            <span class="list-text" use:tooltipAction={{ content: option.label, whenClipped: true }}>{option.label}</span>
            {#if option.trailing}<span class="trailing">{option.trailing}</span>{/if}
          </label>
          <!-- The description labels the option too, so clicking it picks the option (and screen readers read it with the name). -->
          {#if words}<label for={optionId} class="description">{words}</label>{/if}
        </div>
      {/each}
    </div>
  {:else}
  <div class="options" class:row={isRow}>
    {#each options as { value: optionValue, label }}
      {@const optionId = `${slugify(ariaLabel ?? legend)}-${slugify(label)}-${uniqueID}`}
      <div class="option">
        <input
          class="sr-only"
          type="radio"
          id={optionId}
          name={`group-${uniqueID}`}
          value={optionValue}
          checked={!mixed && value === optionValue}
          onchange={() => {
            value = optionValue
            onchange?.(new CustomEvent('change', { detail: optionValue }))
          }}
        />
        <label for={optionId}>
          {label}
        </label>
      </div>
    {/each}
  </div>
  {/if}
</div>

<style>
  .group-container {
    --radio-size: 14px;
    --radio-dot-size: 8px;
    --label-padding-left: 24px;
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--spacing-xxs);
  }

  .group-container.compact {
    --radio-size: 12px;
    --radio-dot-size: 6px;
    --label-padding-left: 17px;
    gap: 2px;
    width: 100%;
  }

  .options {
    display: flex;
    flex-direction: column;
    gap: var(--spacing-xxs);
  }

  .group-container.compact .options {
    gap: 3px;
    width: 100%;
  }

  .options.row {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 12px;
  }

  .group-container.compact .options.row {
    gap: 10px;
  }

  .option {
    position: relative;
    width: 100%;
  }

  .options.row .option {
    width: auto;
    flex: 1;
  }

  .group-container.compact .legend {
    font-size: var(--text-xs);
    font-family: var(--font-small);
    font-weight: 400;
    color: var(--c-darkgrey);
    line-height: var(--leading-tight);
    letter-spacing: 0.01em;
    margin-bottom: 2px;
  }

  label {
    user-select: none;
    position: relative;
    display: inline-block;
    padding-left: var(--label-padding-left);
    cursor: pointer;
    line-height: var(--leading-tight);
  }

  .group-container.compact label {
    display: flex;
    align-items: center;
    width: 100%;
    box-sizing: border-box;
    padding-left: 20px;
    font-size: var(--text-xs);
    font-family: var(--font-small);
    font-weight: 400;
    color: var(--c-darkgrey);
    line-height: var(--leading-tight);
    letter-spacing: 0.01em;
    white-space: nowrap;
  }

  .group-container.compact .options.row label {
    width: auto;
  }

  input[type='radio'] + label::before {
    content: '';
    position: absolute;
    left: 0;
    top: 50%;
    width: var(--radio-size);
    height: var(--radio-size);
    transform: translateY(-50%);
    background: var(--c-white);
    border: 1px solid var(--c-midgrey);
    border-radius: 50%;
    box-sizing: border-box;
  }

  input[type='radio'] + label::after {
    content: '';
    position: absolute;
    width: var(--radio-dot-size);
    height: var(--radio-dot-size);
    left: 3px;
    top: 50%;
    transform: translateY(-50%) scale(0);
    background: var(--c-on);
    border: 1px solid var(--c-on);
    border-radius: 50%;
    box-sizing: border-box;
    transition: transform var(--transition-fast) ease-out;
  }

  input[type='radio']:checked + label::before {
    border-color: var(--c-on);
  }

  input[type='radio']:checked + label::after {
    opacity: 1;
    transform: translateY(-50%) scale(1);
  }

  input[type='radio']:focus-visible + label::before {
    box-shadow: 0 0 0 2px var(--c-info);
  }

  /* List layout: each option is a list row (ring at 24 px, label at 48 px, swatch pushes it to 72 px). */
  .list {
    display: flex;
    flex-direction: column;
    width: 100%;
  }
  .list-option {
    position: relative;
    display: flex;
    flex-direction: column;
    border-radius: var(--rounded-field);
  }
  .list-label {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 32px;
    padding: 0 8px 0 24px;
    border-radius: var(--rounded-field);
    font-size: var(--text-md);
    line-height: 20px;
    color: var(--c-black);
    cursor: pointer;
    isolation: isolate;
  }
  .list-label::before,
  .list-label::after {
    display: none;
  }
  .list-label > * {
    position: relative;
  }
  .list-option::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--c-black);
    opacity: 0;
    pointer-events: none;
  }
  .list-option:not(.disabled):hover::after {
    opacity: var(--state-hover);
  }
  .list-option:not(.disabled):active::after {
    opacity: var(--state-pressed);
  }
  .ring {
    display: inline-grid;
    place-items: center;
    flex: none;
    width: 16px;
    height: 16px;
    box-sizing: border-box;
    border: 1.5px solid var(--c-darkgrey);
    border-radius: 50%;
    background: var(--c-white);
  }
  input:checked + .list-label .ring {
    border-color: var(--c-on);
  }
  input:checked + .list-label .ring::after {
    content: '';
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: var(--c-on);
  }
  input:focus-visible + .list-label {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }
  .swatch {
    flex: none;
    width: 16px;
    height: 16px;
    border-radius: var(--rounded);
  }
  .list-text {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .trailing {
    flex: none;
    font-variant-numeric: tabular-nums;
  }
  .description {
    position: relative;
    cursor: pointer;
    padding: 0 8px 8px 48px;
    margin-top: -4px;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
  .swatched .description {
    padding-left: 72px;
  }
  .figure {
    display: inline-flex;
    flex: none;
    width: 32px;
    height: 20px;
  }
  .figured .description {
    padding-left: 88px;
  }
  .disabled .description {
    cursor: default;
  }
  .disabled .list-label {
    color: var(--c-faint);
    cursor: default;
  }
  .disabled .ring {
    border-color: var(--c-faint);
  }
  @media (pointer: coarse) {
    .list-label {
      min-height: 44px;
    }
  }
</style>
