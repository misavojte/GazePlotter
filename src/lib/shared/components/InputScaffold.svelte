<script lang="ts">
  /**
   * The label + control frame every input component shares.
   *
   * In a settings pane (`inPaneRow`) a labelled control is one row: the label
   * in the 120px column, the control beside it, on one 32px band. Elsewhere
   * the label sits above the control.
   */
  import { inPaneRow } from './paneRow'
  import { useTooltipAttachment } from '$lib/tooltip'

  interface Props {
    /** The text label for the input field */
    label: string
    /** The unique identifier for the input field */
    id: string
    /** Hides the visible label for dense layouts while keeping wrapper structure */
    showLabel?: boolean
    /** Removes the default bottom margin for dense inline layouts */
    compact?: boolean
    /** Allows the scaffold wrapper to grow within flex layouts */
    fill?: boolean
    /** One sentence defining the label's concept, on its hover: novices learn
     *  the vocabulary where they meet it, experts never see it. */
    definition?: string
    /** The input element(s) to be wrapped by the scaffold */
    children?: import('svelte').Snippet
  }

  let {
    label,
    id,
    showLabel = true,
    compact = false,
    fill = false,
    definition,
    children,
  }: Props = $props()

  const row = inPaneRow()
  const tooltip = useTooltipAttachment()
</script>

<div class={['input', compact && 'compact', fill && 'fill', !showLabel && 'noLabel', row && showLabel && 'row']}>
  {#if showLabel}
    <label
      class={[compact && 'compact-label']}
      for={id}
      {@attach tooltip({ content: definition ?? '', disabled: !definition, width: 240, ...(row ? { position: 'right', beside: '[data-pane]' } : { position: 'bottom', horizontalAlign: 'start' }) })}
    >{label}</label>
  {/if}
  {@render children?.()}
</div>

<style>
  .input {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .input.compact {
    margin-bottom: 0;
    gap: 2px;
  }

  .input.noLabel {
    gap: 0;
  }

  .input.fill {
    width: 100%;
    flex: 1;
  }

  /* Pane row: label column + control column, the control 176px from the pane
     edge (fields at 48 + 120 + 8). One --row-height band per row (a
     --field-height control and 2px above and below). Top-aligned, with the
     label centred on the control: a control that carries a line under
     it (a metric's parameters) keeps its label level. No row hover: only the
     control responds to a click, so only the control shows hover. */
  .input.row {
    display: grid;
    grid-template-columns: 120px minmax(0, 1fr);
    column-gap: 8px;
    align-items: start;
    min-height: var(--row-height);
    padding-block: 2px;
    box-sizing: border-box;
  }

  label {
    font-size: var(--text-sm);
    font-family: var(--font-small);
    color: var(--c-darkgrey);
    font-weight: 400;
    line-height: var(--leading-tight);
    letter-spacing: 0.01em;
  }

  label.compact-label {
    font-size: var(--text-xs);
    font-family: var(--font-small);
  }

  .row > label {
    padding-block: 8px;
    font-size: var(--text-md);
    font-family: inherit;
    line-height: 16px;
    letter-spacing: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    cursor: pointer;
  }
</style>
