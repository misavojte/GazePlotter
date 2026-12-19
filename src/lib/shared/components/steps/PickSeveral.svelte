<script lang="ts" generics="K extends string | number">
  import InputCheck from '../InputCheck.svelte'
  import InputText from '../InputText.svelte'
  import { pickToggle, pickView, selectionOn, selectionToggle, type PickItem, type PickSelection } from './pick'

  /**
   * The one "pick several" control (Prepare tasks, exports): Find above 12
   * items, saved selections as chips (tap: pick them all, again: unpick),
   * "All" over what is shown (mixed when some), the count, then one row per
   * item with its tick, an optional colour, name, second line and end note.
   * An item that cannot be picked is greyed with its reason; one set apart
   * (faded) is greyed the same way but stays tickable. Picks keep the items'
   * order. `shown` marks the row whose data the view beside shows.
   */
  interface Props {
    items: readonly PickItem<K>[]
    picked: readonly K[]
    /** "participants": names Find and the empty line. */
    many: string
    selections?: readonly PickSelection<K>[]
    /** The row whose data shows beside the list, marked. */
    shown?: K | null
    onchange: (next: K[]) => void
  }

  let { items, picked, many, selections = [], shown = null, onchange }: Props = $props()

  let find = $state('')
  const view = $derived(pickView(items, picked, find))
  const on = $derived(new Set<K>(picked))
  const set = (keys: readonly K[], tick: boolean) => onchange(pickToggle(items, picked, keys, tick))
</script>

<div class="pick">
  {#if view.findable}
    <div class="find" data-no-enter><InputText bind:value={find} label="Find {many}" showLabel={false} placeholder="Find by name" compact /></div>
  {/if}
  {#if selections.length > 0}
    <div class="chips" role="group" aria-label="Saved selections">
      {#each selections as selection (selection.id)}
        {const active = $derived(selectionOn(items, selection, picked))}
        <button type="button" class={['chip', active && 'active']} aria-pressed={active} onclick={() => onchange(selectionToggle(items, picked, selection))}>{selection.name}</button>
      {/each}
    </div>
  {/if}
  <div class="row all">
    <InputCheck
      label="All"
      checked={view.all.checked}
      mixed={view.all.mixed}
      disabled={view.all.disabled}
      onchange={event => set(view.open, event.detail === true)}
    />
    <span class="count" aria-live="polite">{view.countLine}</span>
  </div>
  {#each view.shown as item (item.key)}
    {const second = $derived(item.reason ?? item.faded ?? item.detail)}
    <div class={['row', !!second && 'two', item.key === shown && 'shown']}>
      <InputCheck label={item.name} sublabel={second ?? undefined} end={item.note ?? undefined} swatch={item.swatch ?? undefined} checked={on.has(item.key)} disabled={!!item.reason} greyed={!!item.faded} onchange={event => set([item.key], event.detail === true)} />
    </div>
  {/each}
  {#if view.shown.length === 0}
    <p class="none">No {many} {items.length === 0 ? 'here' : 'match'}.</p>
  {/if}
</div>

<style>
  /* On the step's column: Find, chips, ticks and the All line all start where the step's title does. */
  .pick {
    display: flex;
    flex-direction: column;
  }
  .find {
    padding-bottom: 6px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    padding-bottom: 8px;
  }
  /* A saved selection: an M3 filter chip, outlined; on, a tonal fill. */
  .chip {
    min-height: 28px;
    padding: 0 12px;
    border: 1px solid var(--c-midgrey);
    border-radius: var(--rounded-md);
    background: var(--c-white);
    font: inherit;
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--c-black);
    cursor: pointer;
  }
  .chip:hover {
    border-color: var(--c-darkgrey);
  }
  .chip.active {
    border-color: var(--c-black);
    background: var(--c-grey);
  }
  .chip:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 32px;
  }
  .row.two {
    padding-block: 4px;
  }
  /* The row shown beside: a quiet fill that hangs 8 px before the column, as a row's hover does. */
  .row.shown {
    margin-inline: -8px;
    padding-inline: 8px;
    border-radius: var(--rounded-field);
    background: color-mix(in srgb, var(--c-black) 6%, var(--c-white));
  }
  .row > :global(label) {
    flex: 1;
    min-width: 0;
    gap: 12px;
    padding: 0;
    align-items: center;
  }
  .row.two > :global(label) {
    align-items: flex-start;
  }
  /* Name, then its second line close under it, small and secondary. */
  .row :global(.main-label) {
    font-size: var(--text-md);
    line-height: 20px;
  }
  .row :global(.sub-label) {
    margin-top: 0;
    font-size: var(--text-sm);
    line-height: 16px;
  }
  .row.two :global(.check-wrap) {
    margin-top: 2px;
  }
  .all {
    margin-bottom: 4px;
    border-bottom: 1px solid var(--c-border);
  }
  .count {
    flex: none;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
    font-variant-numeric: tabular-nums;
  }
  .none {
    margin: 0;
    padding: 6px 0;
    color: var(--c-darkgrey);
  }
  @media (pointer: coarse) {
    .row {
      min-height: var(--hit-coarse);
    }
    .chip {
      min-height: 36px;
    }
  }
</style>
