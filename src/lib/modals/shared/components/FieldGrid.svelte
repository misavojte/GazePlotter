<script lang="ts">
  import type { Snippet } from 'svelte'

  /** The field grid of modal forms: two columns side by side where the dialog
   *  is wide enough (fields come in pairs: delimiter and decimal separator, a
   *  bound's source and its time), one column in a narrow dialog. The columns
   *  take their fields' own width, so a pair reads as one line. */
  interface Props {
    children: Snippet
  }

  let { children }: Props = $props()
</script>

<div class="field-grid-host">
  <div class="field-grid">
    {@render children()}
  </div>
</div>

<style>
  /* The dialog's width decides, not the screen's. */
  .field-grid-host {
    container-type: inline-size;
  }
  .field-grid {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 12px 24px;
  }
  .field-grid > :global(*) {
    min-width: 0;
  }
  @container (min-width: 440px) {
    .field-grid {
      grid-template-columns: repeat(2, minmax(200px, max-content));
    }
  }
</style>
