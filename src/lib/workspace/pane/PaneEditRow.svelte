<script lang="ts">
  import type { Snippet } from 'svelte'

  let { children }: { children: Snippet } = $props()
</script>

<div class="pane-edit-row">{@render children()}</div>

<style>
  /* An action that belongs to no single control (e.g. "Import events…") sits
     in the control column; its text lines up with the controls' text
     (120px label column + 8px gap, less the button's own 8px padding). */
  .pane-edit-row {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
    margin-left: 120px;
  }
</style>
