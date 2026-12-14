<script lang="ts">
  /** An item's colour, as plots draw it: a solid rounded square. Every list row that names an item by colour shows this one. */
  let { color }: { color: string } = $props()
</script>

<span class="swatch" style:--c={color} aria-hidden="true"></span>

<style>
  .swatch {
    display: inline-block;
    flex: none;
    width: 16px;
    height: 16px;
    border-radius: 4px;
    vertical-align: middle;
    background: var(--c);
  }
</style>
