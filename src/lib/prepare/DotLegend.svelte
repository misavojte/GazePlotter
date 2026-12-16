<script lang="ts">
  /** What the dots over a stimulus are, at the end of a figure's title: a fixation, and with `off` one that fell off the picture. */
  let { off = true }: { off?: boolean } = $props()
</script>

<span class="legend">
  <span><i></i>Fixation</span>
  {#if off}<span><i class="off"></i>Off the picture</span>{/if}
</span>

<style>
  .legend,
  .legend span {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-sm);
    white-space: nowrap;
    color: var(--c-darkgrey);
  }
  .legend {
    gap: 14px;
  }
  i {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--c-black);
  }
  .off {
    background: var(--c-stimuli);
  }
</style>
