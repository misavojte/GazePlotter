<script lang="ts" module>
  /** A finding in a few words, what it means or whom it is about, and whether it needs a look. */
  export interface Fact {
    text: string
    more?: string
    warn?: boolean
  }
</script>

<script lang="ts">
  /** What a figure found, under it: each finding on its own line, what follows from it under that. Nothing without findings. */
  let { facts }: { facts: readonly Fact[] } = $props()
</script>

{#if facts.length > 0}
  <div class="facts">
    {#each facts as fact, i (i)}
      <p><b class={[fact.warn && 'warn']}>{fact.text}</b>{fact.more}</p>
    {/each}
  </div>
{/if}

<style>
  .facts {
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-width: 720px;
    margin-top: 22px;
  }
  p {
    margin: 0;
    font-size: var(--text-md);
    line-height: 20px;
    color: var(--c-darkgrey);
    overflow-wrap: anywhere;
  }
  b {
    display: block;
    font-weight: 600;
    color: var(--c-black);
  }
  .warn {
    color: var(--c-warning);
  }
</style>
