<script lang="ts">
  import { Section } from '$lib/modals'
  import { Card } from '$lib/shared/components'
  import type { MetadataSection } from './helpers'

  const { sections }: { sections: MetadataSection[] } = $props()
</script>

{#each sections as section (section.title)}
  <Section title={section.title}>
    <div class="blocks">
      {#each section.blocks as block, b (b)}
        <Card padding="sm" gap="8px" class={'rows' in block && block.failure ? 'failure' : ''}>
          {#if 'rows' in block}
            {#each block.rows as row, r (r)}
              <div class="row" class:pre={row.tone === 'pre'}>
                <span class="label">{row.label}</span>
                {#if row.tone === 'pre'}
                  <pre>{row.value}</pre>
                {:else}
                  <span class="value {row.tone ?? ''}">{row.value}</span>
                {/if}
              </div>
            {/each}
          {:else if 'columns' in block}
            <table>
              <thead>
                <tr>{#each block.columns as column, c (c)}<th>{column}</th>{/each}</tr>
              </thead>
              <tbody>
                {#each block.cells as cells, r (r)}
                  <tr>{#each cells as cell, c (c)}<td>{cell}</td>{/each}</tr>
                {/each}
              </tbody>
            </table>
          {:else}
            <p class:warning={block.warning}>{block.note}</p>
          {/if}
        </Card>
      {/each}
    </div>
  </Section>
{/each}

<style>
  .blocks {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .row {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 16px;
  }

  .row.pre {
    flex-direction: column;
    gap: 8px;
  }

  .label {
    font-weight: 500;
    min-width: fit-content;
  }

  .value {
    text-align: right;
    word-break: break-word;
  }

  .value.error {
    color: var(--c-error);
    font-weight: 500;
  }

  .value.mono {
    font-family: monospace;
    font-size: var(--text-lg);
    max-width: 300px;
    word-break: break-all;
  }

  pre {
    margin: 0;
    padding: 12px;
    max-width: 100%;
    overflow-x: auto;
    background: var(--c-lightgrey);
    border: 1px solid var(--c-border);
    border-radius: 4px;
    font-family: 'Courier New', monospace;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
    white-space: pre-wrap;
    word-break: break-all;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    font-size: var(--text-lg);
  }

  th {
    font-weight: 500;
    color: var(--c-darkgrey);
    text-align: right;
    padding: 0 0 4px 12px;
  }

  td {
    text-align: right;
    color: var(--c-darkgrey);
    padding: 2px 0 2px 12px;
    font-variant-numeric: tabular-nums;
  }

  /* The first column names the row (a stimulus, a file). */
  th:first-child,
  td:first-child {
    text-align: left;
    padding-left: 0;
  }

  td:first-child {
    color: var(--c-black);
    font-weight: 500;
    word-break: break-word;
  }

  p {
    margin: 0;
  }

  .warning {
    color: var(--c-warning);
  }

  :global(.card.failure) {
    background: color-mix(in srgb, var(--c-error) 5%, var(--c-white));
    border: 1px solid color-mix(in srgb, var(--c-error) 35%, var(--c-white));
  }
</style>
