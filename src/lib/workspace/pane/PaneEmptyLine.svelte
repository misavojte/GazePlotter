<script lang="ts">
  /**
   * An empty state: one sentence in the Empty role (13/400 darkgrey) at the
   * content column, the only content of its section body. No illustration,
   * card or heading.
   */
  interface Props {
    text: string
  }

  let { text }: Props = $props()
</script>

<p class="empty">{text}</p>

<style>
  .empty {
    margin: 0;
    padding-block: 8px;
    font-size: var(--text-md);
    line-height: 20px;
    color: var(--c-darkgrey);
  }
</style>
