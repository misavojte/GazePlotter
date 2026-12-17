<script lang="ts">
  import { plural, rangeText } from '$lib/data/library/format'
  import type { ItemColumn } from '$lib/data/variables/column'
  import Figure from '../kit/Figure.svelte'
  import Dots from './Dots.svelte'
  import type { ParticipantLibraryUi } from './participantUi.svelte'
  import { byMouse, personAt } from './pointing'
  import VariableRows from './VariableRows.svelte'
  import { aloneFit, aloneRows, aloneScale, fitFigure, groupSections, indexColumns, isGrouping, isScale, medianTexts } from './variableFigure'
  import { numberOf } from '$lib/data/variables/column'

  /**
   * The right side of a variable's page. With 2 to 8 values its groups, each
   * in its colour, and then in every other variable: how the groups differ in
   * what is known about them. Else the variable alone: numbers on one scale
   * with their median and everyone in order under it, words a line each.
   */
  interface Props {
    ui: ParticipantLibraryUi
    variable: ItemColumn
  }

  let { ui, variable }: Props = $props()
  let width = $state(0)

  const others = $derived(ui.variables.filter(v => v.id !== variable.id && v.of.size > 0))
  const groups = $derived(isGrouping(variable))
  const scale = $derived(!groups && isScale(variable))
  const compared = $derived(groups && others.length > 0)

  const lead = $derived.by(() => {
    if (variable.of.size === 0) return 'No participant has a value.'
    if (scale) return `${plural(variable.of.size, 'participant', 'participants')}, ${rangeText(variable.levels.map(l => numberOf(l.name)))}.`
    return `Each dot is one participant.${groups && others.some(isScale) ? ' The black line is the median.' : ''}`
  })

  const fit = $derived(fitFigure(ui.items.length, width, groups ? variable.levels.map(l => l.name) : [], groups ? medianTexts(variable, others, ui.items) : []))
  const alone = $derived(aloneFit(fit))
  const index = $derived(scale && width > 0 ? indexColumns(fit, variable, ui.items) : [])

  function over(event: PointerEvent) {
    const person = event.pointerType === 'touch' ? null : personAt(event)
    ui.point(person === null ? null : [person])
  }

  function click(event: MouseEvent) {
    const person = personAt(event)
    if (person !== null && byMouse(event)) ui.open(person)
  }
</script>

<Figure title={compared ? `${variable.name} and the other variables` : variable.name} {lead}>
  <!-- Measured beside the rows, not around them: their height follows from this width. -->
  <div bind:clientWidth={width}></div>
  {#if width > 0 && variable.of.size > 0}
    {#if groups}
      <VariableRows {ui} {fit} sections={groupSections(fit, variable, others, ui.items)} />
    {:else if scale}
      <div class="scale" role="presentation" onpointerover={over} onpointerleave={() => ui.point(null)} onclick={click}>
        <Dots drawing={aloneScale(fit, variable, ui.items)} marks={ui.pointed} />
      </div>
      {#if variable.of.size < ui.items.length}<VariableRows {ui} fit={alone} sections={[aloneRows(alone, { ...variable, levels: [] }, ui.items)]} />{/if}
      <div class="index" style:--columns={index.length}>
        {#each index as column, i (i)}
          <ul>
            {#each column as { person, number, first } (person.id)}
              <li>
                <button type="button" class:me={ui.pointed?.has(person.id)} aria-label="{person.name}, {number}" onclick={() => ui.open(person.id)} onpointerenter={() => ui.point([person.id])} onpointerleave={() => ui.point(null)}>
                  <span class="number">{first ? number : ''}</span><span class="who">{person.name}</span>
                </button>
              </li>
            {/each}
          </ul>
        {/each}
      </div>
    {:else}
      <VariableRows {ui} fit={alone} sections={[aloneRows(alone, variable, ui.items)]} />
    {/if}
  {/if}
</Figure>

<style>
  .scale {
    padding-bottom: 28px;
  }
  .index {
    display: grid;
    grid-template-columns: repeat(var(--columns), minmax(0, 1fr));
    column-gap: 24px;
    padding-top: 14px;
    border-top: 1px solid var(--c-midgrey);
  }
  /* A list is a small table: the numbers' column as wide as the widest. */
  ul {
    display: grid;
    grid-template-columns: max-content minmax(0, 1fr);
    align-content: start;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li,
  li button {
    display: grid;
    grid-column: 1 / -1;
    grid-template-columns: subgrid;
  }
  li button {
    column-gap: 12px;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 2px;
    background: none;
    font: inherit;
    font-size: var(--text-md);
    line-height: 24px;
    text-align: left;
    color: var(--c-darkgrey);
    cursor: pointer;
    transition: color var(--transition-fast) var(--ease-standard);
  }
  li button:hover,
  .me {
    color: var(--c-black);
  }
  li button:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 2px;
  }
  .number {
    font-weight: 500;
    text-align: right;
    font-variant-numeric: tabular-nums;
    color: var(--c-black);
  }
  .who {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  @media (pointer: coarse) {
    li button {
      line-height: var(--hit-coarse);
    }
  }
</style>
