<script lang="ts">
  import { tick } from 'svelte'
  import Trash2 from 'lucide-svelte/icons/trash-2'
  import { count } from '$lib/data/library/format'
  import { oddValues, valueKey, type ItemColumn, type Level } from '$lib/data/variables/column'
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'
  import ItemPage from '../kit/ItemPage.svelte'
  import NameField from '../kit/NameField.svelte'
  import type { ParticipantLibraryUi } from './participantUi.svelte'

  /**
   * A variable's page where the list was: its name and each of its values,
   * changed in place, and Delete, at once. A value given another's name
   * joins it. Many values are corrected where they are, on each
   * participant's page; the few that keep the variable from being numbers
   * are named with whose they are.
   */
  interface Props {
    ui: ParticipantLibraryUi
    variable: ItemColumn
    back: string
  }

  let { ui, variable, back }: Props = $props()
  const MOST_FIELDS = 12

  const sizes = $derived.by(() => {
    const out = new Map<Level, number>()
    for (const level of variable.of.values()) out.set(level, (out.get(level) ?? 0) + 1)
    return out
  })

  const odd = $derived.by(() => {
    const levels = oddValues(variable)
    return ui.items.flatMap(person => {
      const level = variable.of.get(person.id)
      return level && levels.includes(level) ? [{ person, level }] : []
    })
  })
  const shown = $derived(odd.length <= 4 ? odd : odd.slice(0, 3))

  /** A value that joined another takes its field along: the one it joined has the focus then. */
  let values = $state<HTMLElement | null>(null)
  function rename(level: Level, name: string, via: 'enter' | 'blur') {
    const into = variable.levels.find(other => other !== level && valueKey(other.name) === valueKey(name))
    const result = ui.renameValue(variable.id, level.id, name)
    if (result === 'done' && into && via === 'enter') void tick().then(() => values?.querySelector<HTMLElement>(`[data-level="${into.id}"] input`)?.focus())
    return result
  }
</script>

<ItemPage
  {back}
  onback={() => ui.closeScreen()}
  name={variable.name}
  rename={{ oncommit: name => ui.renameVariable(variable.id, name), stamp: ui.confirmFor('field:name') }}
  links={[{ label: `Delete ${variable.name}`, icon: Trash2, danger: true, onclick: () => ui.deleteVariable(variable.id) }]}
>
  {#if variable.levels.length > 0}
    <PaneSection title="Values">
      {#if variable.levels.length > MOST_FIELDS}
        <p>{count(variable.levels.length)} different values. Correct them on each participant's page.</p>
      {:else}
        <div bind:this={values}>
          {#each variable.levels as level (level.id)}
            <div class="value" data-level={level.id}>
              <div class="field"><NameField value={level.name} label={level.name} showLabel={false} stamp={ui.confirmFor(`level:${level.id}`)} oncommit={(name, via) => rename(level, name, via)} /></div>
              <span class="count">{count(sizes.get(level) ?? 0)}</span>
            </div>
          {/each}
        </div>
      {/if}
      {#if odd.length > 0}
        <p class="odd">
          {odd.length === 1 ? 'Not a number' : 'Not numbers'}: {#each shown as { person, level }, i (person.id)}{i === 0 ? '' : i === odd.length - 1 ? ' and ' : ', '}{level.name} (<button type="button" onclick={() => ui.open(person.id)}>{person.name}</button>){/each}{#if odd.length > shown.length}{' and '}{count(odd.length - shown.length)} more{/if}. Until corrected, {variable.name} counts as words.
        </p>
      {/if}
    </PaneSection>
  {/if}
</ItemPage>

<style>
  .value {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: var(--row-height);
  }
  .field {
    flex: 1;
    min-width: 0;
  }
  .count {
    flex: none;
    min-width: 24px;
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--c-darkgrey);
  }
  p {
    margin: 0;
    line-height: 19px;
    color: var(--c-darkgrey);
  }
  p + p,
  div + p {
    margin-top: 8px;
  }
  .odd {
    color: var(--c-warning);
    overflow-wrap: anywhere;
  }
  .odd button {
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 2px;
    background: none;
    font: inherit;
    color: var(--c-black);
    text-align: left;
    text-decoration: underline;
    text-underline-offset: 3px;
    cursor: pointer;
  }
  .odd button:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 2px;
  }
</style>
