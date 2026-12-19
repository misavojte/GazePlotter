<script lang="ts" module>
  /** One branch: a name it is made from, in your file or drawn (it opens Move), or an AOI counted here (it opens that AOI). */
  export interface MadeFromNode {
    kind: 'file' | 'drawn' | 'aoi'
    name: string
    /** Right-aligned, with its unit: "42 fixations", "2 outlines". */
    value: string
    /** An AOI's colour; a name it is made from has none. */
    color?: string | null
    onopen: () => void
    /** What a press does, for assistive tech ("Move Wife-a: its own AOI, or into another"). */
    ariaLabel: string
  }
</script>

<script lang="ts">
  import { useTooltipAttachment } from '$lib/tooltip'
  import ChevronRight from 'lucide-svelte/icons/chevron-right'
  import FileText from 'lucide-svelte/icons/file-text'
  import PenLine from 'lucide-svelte/icons/pen-line'
  import { plural } from '$lib/data/library/format'
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'

  /**
   * What an AOI (or No AOI) is made of, as a tree (layers-panel style): the
   * AOI at the root with its colour and fixations, then one branch per name
   * it is made from (in your file, or drawn under) and per AOI it counts,
   * joined by guide lines. Each branch is one button ending in a chevron: a
   * name opens Move (its own AOI, or into another), an AOI opens its page. Numbers right-aligned in tabular
   * figures with their unit; one optional note under the tree.
   */
  interface Props {
    root: { name: string; color: string; fixations: number }
    nodes: readonly MadeFromNode[]
    note?: string | null
  }

  let { root, nodes, note = null }: Props = $props()
  const tooltip = useTooltipAttachment()
</script>

<PaneSection title="Made from">
  <div class="tree">
    <div class="node root">
      <span class="swatch" style:background={root.color}></span>
      <span class="name">{root.name}</span>
      <span class="num">{plural(root.fixations, 'fixation', 'fixations')}</span>
      <span class="end"></span>
    </div>
    <ul class="branches" aria-label="{root.name} is made from">
      {#each nodes as node (`${node.kind}:${node.name}`)}
        <li class="branch-item"><button type="button" class="node branch" aria-label={node.ariaLabel} onclick={node.onopen}>
          <span class="guide" aria-hidden="true"></span>
          {#if node.kind === 'aoi'}
            <span class="swatch" style:background={node.color ?? 'var(--c-darkgrey)'}></span>
          {:else if node.kind === 'drawn'}
            <PenLine class="file" size={16} strokeWidth={1.5} aria-hidden="true" />
          {:else}
            <FileText class="file" size={16} strokeWidth={1.5} aria-hidden="true" />
          {/if}
          <span class="name" {@attach tooltip({ content: node.name, whenClipped: true })}>{node.name}</span>
          <span class="num">{node.value}</span>
          <ChevronRight class="end" size={14} strokeWidth={1.75} aria-hidden="true" />
        </button></li>
      {/each}
    </ul>
  </div>
  {#if note}<p class="note">{note}</p>{/if}
</PaneSection>

<style>
  /* Reaches 8 px past the column each side, so a branch's tint pads its text and the text stays on the column edge. */
  .tree {
    display: flex;
    flex-direction: column;
    margin: 0 -8px;
  }
  .node {
    display: grid;
    grid-template-columns: auto auto minmax(0, 1fr) auto 14px;
    align-items: center;
    column-gap: 8px;
    min-height: 32px;
    padding: 0 8px;
    font-size: var(--text-md);
    line-height: 20px;
    color: var(--c-black);
  }
  .root {
    grid-template-columns: auto minmax(0, 1fr) auto 14px;
    font-weight: 500;
  }
  .branches {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .branch {
    position: relative;
    width: 100%;
    border: 0;
    border-radius: var(--rounded-md);
    background: none;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background var(--transition-fast) ease;
  }
  .branch:hover {
    background: var(--c-lightgrey);
  }
  .branch:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }
  /* The guide: an elbow from the root's swatch down to this branch; the last branch ends the line. */
  .guide {
    position: relative;
    width: 16px;
    height: 32px;
  }
  .guide::before {
    content: '';
    position: absolute;
    left: 7px;
    top: 0;
    bottom: 0;
    border-left: 1px solid var(--c-midgrey, var(--c-border));
  }
  .guide::after {
    content: '';
    position: absolute;
    left: 7px;
    top: 50%;
    width: 9px;
    border-top: 1px solid var(--c-midgrey, var(--c-border));
  }
  .branch-item:last-child .guide::before {
    bottom: 50%;
  }
  .swatch {
    flex: none;
    width: 16px;
    height: 16px;
    border-radius: var(--rounded);
  }
  .branch :global(.file) {
    color: var(--c-darkgrey);
  }
  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .num {
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .branch :global(.end) {
    color: var(--c-darkgrey);
  }
  .note {
    margin: 4px 0 0;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
  @media (pointer: coarse) {
    .branch {
      min-height: var(--hit-coarse);
    }
    .guide {
      height: var(--hit-coarse);
    }
  }
</style>
