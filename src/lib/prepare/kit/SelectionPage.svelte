<script lang="ts">
  import Trash2 from 'lucide-svelte/icons/trash-2'
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'
  import Swatch from '$lib/shared/components/Swatch.svelte'
  import PaneEmptyLine from '$lib/workspace/pane/PaneEmptyLine.svelte'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import { plural } from '$lib/data/library/format'
  import { NOT_IN_STUDY, takenWords } from '$lib/data/library/words'
  import Screen from './Screen.svelte'
  import NameField from './NameField.svelte'
  import PageLinks from './PageLinks.svelte'
  import type { KitSelection } from './libraryData'
  import type { PickItem } from '$lib/shared/components/steps/pick'
  import type { SavedSelections } from './savedSelections.svelte'

  /**
   * A saved selection's page, in the kit's page frame (slice 3b), opened
   * from the list head: back to the list, its name as the page's title,
   * changed in place (one undo step; a name another selection has is
   * refused), the members it holds, then the names it keeps that are not
   * in the study (greyed, never counted), Change members… (a task), and
   * Delete last, in red, at once (Undo names it).
   */
  interface Props {
    selections: SavedSelections
    selection: KitSelection
    /** Every item of the library, in list order: the members are named from it. */
    items: readonly PickItem<number>[]
    one: string
    many: string
    /** A refusal said in the app's Toaster. */
    onwarn: (text: string) => void
  }

  let { selections, selection, items, one, many, onwarn }: Props = $props()

  const members = $derived.by(() => {
    const on = new Set(selection.rows)
    return items.filter(i => on.has(i.key))
  })
  const allLabel = $derived(`All ${many}`)


  function rename(to: string): 'done' | 'keep' | 'revert' {
    const result = selections.rename(selection.id, to)
    if (result === 'keep') onwarn(takenWords(to))
    return result
  }
</script>

<Screen trail={[{ label: allLabel, onselect: () => selections.close() }]} current={selection.name} showTitle={false}>
  <div class="sheet">
    <PaneSection>
      <NameField title value={selection.name} label="Name" oncommit={to => rename(to)} />
    </PaneSection>
    <PaneSection title={plural(members.length, one, many)} body="list">
      {#if members.length === 0 && selection.absent.length === 0}
        <div class="empty"><PaneEmptyLine text="No {many} in it." /></div>
      {:else}
        <ul class="members">
          {#each members as m (m.key)}
            <li class="member">
              {#if m.swatch}<Swatch color={m.swatch} />{/if}
              <span class="name">{m.name}</span>
            </li>
          {/each}
          {#each selection.absent as name (name)}
            <li class="member greyed">
              <span class="name">{name}</span>
              <span class="note">{NOT_IN_STUDY}</span>
            </li>
          {/each}
        </ul>
      {/if}
      <div class="act">
        <PaneEditLink flush onclick={() => selections.startMembers(selection.id)}>Change members…</PaneEditLink>
      </div>
    </PaneSection>
  </div>
  <PageLinks links={[{ label: `Delete ${selection.name}`, icon: Trash2, danger: true, onclick: () => selections.remove(selection.id) }]} />
</Screen>

<style>
  .sheet {
    max-width: 640px;
  }
  .members {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .member {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    padding: 0 var(--edge);
    font-size: var(--text-md);
  }
  /* A name not in the study: greyed as a pick row set apart is. */
  .member.greyed {
    opacity: 0.55;
  }
  .note {
    flex: none;
    margin-left: auto;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .empty {
    padding: 0 var(--edge);
  }
  .act {
    padding: 4px 16px 0;
  }
</style>
