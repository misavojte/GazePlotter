<script lang="ts">
  import type { CheckState } from '$lib/data/library/surfaces'

  /**
   * How a check stands, as one 14 px mark, the same wherever a check shows:
   * a green tick (known), an orange ring (the user must say it), a grey plus
   * (only degrees of visual angle need it), a grey dash (it cannot be
   * known). Decorative: `CHECK_WORDS` says it beside the label.
   */
  let { state }: { state: CheckState } = $props()
</script>

<svg class={state} width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
  {#if state === 'known'}
    <path d="M2.5 7.5 L5.6 10.5 L11.5 3.8" />
  {:else if state === 'needed'}
    <circle cx="7" cy="7" r="4.5" />
  {:else if state === 'optional'}
    <path d="M7 2.5 V11.5 M2.5 7 H11.5" />
  {:else}
    <path d="M3 7 H11" />
  {/if}
</svg>

<style>
  svg {
    flex: none;
    display: block;
    fill: none;
    stroke: var(--c-darkgrey);
    stroke-width: 1.75;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .known {
    stroke: var(--c-success);
  }
  .needed {
    stroke: var(--c-stimuli);
    stroke-width: 2;
  }
</style>
