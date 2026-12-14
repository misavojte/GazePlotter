<script lang="ts">
  import type { Snippet } from 'svelte'
  import { plural } from '$lib/data/library/format'
  import Swatch from '$lib/shared/components/Swatch.svelte'
  import { useTooltipAction } from '$lib/tooltip'

  /**
   * The text of a list row in every library: a leading mark (a colour
   * swatch, how plots draw it, or the library's own glyph), the name, and
   * one short word at the end: "2 names" when it was joined from several
   * names in your file (its page lists them), or the library's own ("14 of 15 people").
   */
  interface Props {
    name: string
    parts?: number
    swatch?: string | null
    /** A 16 px icon of the library's own, in place of the swatch. */
    glyph?: Snippet
    /** The end word, in place of the names count. */
    word?: string | null
    /** The name greyed: the item is not here. */
    absent?: boolean
    /** The end word faint: it counts nobody. */
    nobody?: boolean
  }

  let { name, parts = 1, swatch = null, glyph, word = null, absent = false, nobody = false }: Props = $props()
  const tooltipAction = useTooltipAction()
  const end = $derived(word ?? (parts > 1 ? plural(parts, 'name', 'names') : null))
</script>

{#if glyph}<span class="glyph">{@render glyph()}</span>{:else if swatch}<Swatch color={swatch} />{/if}
<span class="name" class:absent use:tooltipAction={{ content: name, whenClipped: true }}>{name}</span>
{#if end}<span class="word" class:nobody>{end}</span>{/if}

<style>
  .glyph {
    display: inline-flex;
    flex: none;
    width: 16px;
    height: 16px;
    color: var(--c-darkgrey);
  }
  .name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .absent {
    color: var(--c-darkgrey);
  }
  .word {
    flex: none;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
    font-variant-numeric: tabular-nums;
  }
  .nobody {
    color: var(--c-faint);
  }
</style>
