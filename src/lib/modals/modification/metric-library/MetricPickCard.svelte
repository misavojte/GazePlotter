<script lang="ts">
  interface Props {
    title: string
    description?: string
    /** Shown, not pickable: a metric the data cannot feed. */
    disabled?: boolean
    /** Without it, a disabled card. */
    onclick?: () => void
    /** A card that opens or closes the rows below it. */
    expanded?: boolean
  }

  let { title, description, disabled = false, onclick, expanded }: Props = $props()
</script>

<button type="button" class="pick-card" {onclick} {disabled} aria-expanded={expanded}>
  <span class="pick-card-title">{title}</span>
  {#if description}<p class="pick-card-desc">{description}</p>{/if}
</button>

<style>
  .pick-card {
    display: flex;
    flex-direction: column;
    gap: 4px;
    width: 100%;
    padding: 12px;
    border: 1px solid var(--c-border);
    border-radius: var(--rounded-md);
    background: var(--c-lightgrey);
    cursor: pointer;
    transition: all var(--transition-normal) ease;
    text-align: left;
    outline: none;
  }
  .pick-card:hover:enabled {
    border-color: var(--c-brand);
    background: var(--c-white);
  }
  .pick-card:disabled {
    cursor: default;
    background: none;
  }
  .pick-card:disabled .pick-card-title {
    color: var(--c-darkgrey);
  }
  /* A ring, so keyboard focus differs from the hover border. */
  .pick-card:focus-visible {
    border-color: var(--c-brand);
    outline: 2px solid var(--c-brand);
    outline-offset: 2px;
  }

  .pick-card-title {
    font-size: var(--text-md);
    font-weight: 500;
    color: var(--c-black);
    text-wrap: balance;
  }

  .pick-card-desc {
    font-size: var(--text-xs);
    font-family: var(--font-small);
    color: var(--c-darkgrey);
    margin: 0;
    line-height: var(--leading-normal);
    text-wrap: pretty;
  }
</style>
