<script lang="ts">
  import type { Snippet } from 'svelte'
  import { useTooltipAction } from '$lib/tooltip'

  interface Props {
    /** The question the rows answer. */
    description: string
    fileNames: string[]
    /** Whether row i is set to be skipped: it fades. */
    skipped: (i: number) => boolean
    /** The choices for row i, under its file name. */
    choices: Snippet<[number]>
  }

  const { description, fileNames, skipped, choices }: Props = $props()
  const tooltipAction = useTooltipAction()
</script>

<div class="content">
  <p class="description">{description}</p>

  <div class="file-list">
    {#each fileNames as fileName, i}
      <div class="file-row" class:ignored={skipped(i)}>
        <span class="file-name" use:tooltipAction={{ content: fileName, whenClipped: true }}>{fileName}</span>
        {@render choices(i)}
      </div>
    {/each}
  </div>
</div>

<style>
  .content {
    margin-bottom: 24px;
  }

  .description {
    margin-bottom: 16px;
    color: var(--c-black);
    font-size: var(--text-lg);
    line-height: var(--leading-normal);
    text-wrap: pretty;
  }

  .file-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .file-row {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px 16px;
    background: var(--c-lightgrey);
    border: 1px solid var(--c-border);
    border-radius: var(--rounded);
    transition: opacity var(--transition-normal) ease;

    &.ignored {
      opacity: 0.5;
    }
  }

  .file-name {
    font-size: var(--text-lg);
    font-weight: 500;
    color: var(--c-black);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
</style>
