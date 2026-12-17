<script lang="ts">
  import { tick, type Snippet } from 'svelte'
  import { count, plural } from '$lib/data/library/format'
  import Dots from './Dots.svelte'
  import { screenKey } from '../kit/libraryUi.svelte'
  import type { ParticipantLibraryUi } from './participantUi.svelte'
  import { byMouse, personAt } from './pointing'
  import { namesInLine, type FigureRow, type FigureSection, type Fit } from './variableFigure'

  /**
   * The lines of a Participants figure: a section for each variable, its
   * name the way to its page, and a row for each value. A row is a button:
   * pointed at, its people are marked in every row of the page; pressed, they
   * stay marked and stand under it by name, each the way to their own page.
   * One or two people with a value of their own stand beside its dots at once.
   * Where the page is narrow the name stands over its rows, and a scale
   * under its value.
   */
  interface Props {
    ui: ParticipantLibraryUi
    sections: readonly FigureSection[]
    fit: Fit
    /** Under a section's rows, where the dots start. */
    under?: Snippet<[FigureSection]>
  }

  let { ui, sections, fit, under }: Props = $props()

  const pressed = $derived(sections.flatMap(s => s.rows).find(r => r.key === ui.pressed) ?? null)
  const marks = $derived(ui.pointed ?? (pressed ? new Set(pressed.people) : null))
  /** The pressed row whose names all stand, not one line of them. */
  let unfolded = $state<string | null>(null)
  /** All names of a row: the first of the new ones takes the focus its button had. */
  async function unfold(event: MouseEvent, row: FigureRow, from: number) {
    const line = event.currentTarget instanceof HTMLElement ? event.currentTarget.parentElement : null
    unfolded = row.key
    await tick()
    line?.querySelectorAll('button')[from]?.focus()
  }

  const nameOf = (id: number) => ui.item(id)?.name ?? ''
  function spoken(row: FigureRow, caption: string): string {
    const beside = row.count === '' || row.count === count(row.people.length) ? '' : `, ${caption === '' ? '' : `${caption} `}${row.count}`
    return `${row.label}, ${plural(row.people.length, 'participant', 'participants')}${beside}`
  }
  /** A long name breaks after an underscore, a slash or a point first; never within a number or before a file's ending. */
  const parts = (text: string) => text.split(/(?<=[_/]|\.(?!\d|\w{2,4}$))/)

  function over(event: PointerEvent, row: FigureRow) {
    if (event.pointerType === 'touch') return
    const person = personAt(event)
    ui.point(person === null ? row.people : [person])
  }

  function click(event: MouseEvent, row: FigureRow) {
    const person = personAt(event)
    if (person !== null && byMouse(event)) ui.open(person)
    else {
      unfolded = null
      ui.press(row.key)
    }
  }
</script>

{#snippet soft(text: string)}{#each parts(text) as part, i (i)}{#if i > 0}<wbr />{/if}{part}{/each}{/snippet}

{#snippet names(row: FigureRow)}
  {@const all = row.people.map(nameOf)}
  {@const shown = row.named || unfolded === row.key ? all.length : namesInLine(all, fit.narrow ? fit.width : fit.field)}
  <p class="names">
    {#each row.people.slice(0, shown) as id, i (id)}{i === 0 ? '' : shown === all.length && i === shown - 1 ? ' and ' : ', '}<button type="button" onclick={() => ui.open(id)} onpointerenter={() => ui.point([id])} onpointerleave={() => ui.point(null)}>{all[i]}</button>{/each}{#if shown < all.length}{' and '}<button type="button" class="more" onclick={event => unfold(event, row, shown)}>{count(all.length - shown)} more</button>{/if}
  </p>
{/snippet}

<div class="sections" class:narrow={fit.narrow} class:alone={fit.name === 0} style:--name="{fit.name}px" style:--value="{fit.value}px" style:--count="{fit.count}px">
  {#each sections as s (s.key)}
    <section>
      {#if fit.name > 0}
        <h3 style:--drop="{fit.narrow ? 0 : (s.rows[0]?.drop ?? 0)}px">
          {#if s.variable !== null}
            {@const id = s.variable}
            <button type="button" data-opens={screenKey({ view: 'variable', id })} onclick={() => ui.openVariable(id)}>{@render soft(s.name)}</button>
          {:else}{@render soft(s.name)}{/if}
        </h3>
      {/if}
      <div class="rows">
        {#if s.words}<p class="words">{s.words}</p>{/if}
        {#each s.rows as row (row.key)}
          {@const on = row.key === ui.pressed}
          <div class="line" class:named={row.named}>
            <button
              type="button"
              class="row"
              class:broad={row.broad}
              class:quiet={row.quiet}
              class:on
              style:--drop="{fit.narrow && row.broad ? 0 : row.drop}px"
              disabled={row.people.length === 0}
              aria-pressed={on}
              aria-label={spoken(row, s.foot?.caption ?? '')}
              onclick={e => click(e, row)}
              onpointerover={e => over(e, row)}
              onpointerleave={() => ui.point(null)}
            >
              <span class="value">{@render soft(row.label)}</span>
              <span class="count">{row.count}</span>
              <span class="marks"><Dots drawing={row.drawing} group={row.group} {marks} /></span>
            </button>
            {#if row.note}<p class="note">{row.note}</p>{/if}
            {#if on || row.named}{@render names(row)}{/if}
          </div>
        {/each}
        {#if s.foot}
          <div class="foot">
            {#if s.foot.caption !== ''}<span class="caption">{s.foot.caption}</span>{/if}
            <span class="marks"><Dots drawing={s.foot.drawing} {marks} /></span>
          </div>
        {/if}
        {@render under?.(s)}
      </div>
    </section>
  {/each}
</div>

<style>
  .sections {
    --gap: 24px;
  }
  section {
    display: grid;
    grid-template-columns: var(--name) minmax(0, 1fr);
    column-gap: 12px;
    padding: 16px 0;
    border-top: 1px solid var(--c-midgrey);
  }
  h3 {
    min-width: 0;
    margin: var(--drop) 0 0;
    padding-top: 3px;
    font-size: var(--text-lg);
    font-weight: 600;
    line-height: 18px;
    overflow-wrap: anywhere;
  }
  h3 button {
    display: block;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 2px;
    background: none;
    font: inherit;
    color: inherit;
    text-align: left;
    text-decoration: underline transparent;
    text-underline-offset: 3px;
    overflow-wrap: anywhere;
    cursor: pointer;
    transition: text-decoration-color var(--transition-fast) var(--ease-standard);
  }
  h3 button:hover {
    text-decoration-color: currentColor;
  }
  h3 button:focus-visible,
  .row:focus-visible,
  .names button:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 2px;
  }
  .rows {
    min-width: 0;
  }
  .row,
  .foot {
    display: grid;
    grid-template-columns: var(--value) var(--count) auto;
    justify-content: start;
    align-items: start;
  }
  .row {
    width: 100%;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 2px;
    background: none;
    font: inherit;
    font-size: var(--text-md);
    line-height: 16px;
    color: var(--c-black);
    text-align: left;
    cursor: pointer;
  }
  .row:disabled {
    cursor: default;
  }
  .value,
  .count {
    margin-top: var(--drop);
    padding: 4px 0;
    transition: color var(--transition-fast) var(--ease-standard);
  }
  .value {
    min-width: 0;
    padding-right: 8px;
    overflow-wrap: anywhere;
  }
  .count {
    font-weight: 500;
    text-align: right;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .quiet,
  .quiet .count {
    font-weight: 400;
    color: var(--c-darkgrey);
  }
  @media (hover: hover) {
    .row:not(:disabled):hover .value,
    .row:not(:disabled):hover .count {
      color: var(--c-participants);
    }
  }
  .on .value,
  .on .count {
    font-weight: 600;
  }
  .marks {
    display: block;
    grid-column: 3;
    margin-left: var(--gap);
  }
  .foot {
    margin-top: -4px;
  }
  /* The axis keeps to its scale under a label of several lines. */
  .sections:not(.narrow) .line:has(+ .foot) .row:last-child .value {
    margin-bottom: -48px;
  }
  .caption {
    grid-column: 1 / 3;
    margin-top: 5px;
    font-size: var(--text-sm);
    line-height: 16px;
    text-align: right;
    color: var(--c-darkgrey);
  }
  .note,
  .names {
    margin: 0 0 0 calc(var(--value) + var(--count) + var(--gap));
    color: var(--c-darkgrey);
  }
  .note {
    padding-bottom: 4px;
    font-size: var(--text-sm);
    line-height: 16px;
  }
  .names {
    padding: 2px 0 6px;
    font-size: var(--text-md);
    line-height: 20px;
  }
  .names button {
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 2px;
    background: none;
    font: inherit;
    color: var(--c-black);
    text-align: left;
    cursor: pointer;
  }
  .names button:hover {
    text-decoration: underline;
    text-underline-offset: 3px;
  }
  .names .more {
    color: var(--c-info);
  }
  .named {
    display: flex;
    align-items: start;
    gap: 4px;
  }
  .named .row {
    flex: none;
    width: auto;
  }
  .named .names {
    margin-left: 0;
    padding: 4px 0;
    line-height: 16px;
  }
  .words {
    margin: 0;
    padding: 4px 0;
    line-height: 16px;
    color: var(--c-darkgrey);
  }

  .alone section {
    display: block;
  }

  .narrow {
    --gap: 16px;
  }
  .narrow section {
    display: block;
  }
  .narrow h3 {
    padding: 0 0 10px;
  }
  /* 44 px to press: the room over the name and under it, up to the first row. */
  .narrow h3 button {
    margin: -16px 0 -10px;
    padding: 16px 0 10px;
  }
  .narrow .row {
    min-height: var(--hit-coarse);
    align-content: center;
  }
  .narrow .broad {
    grid-template-columns: var(--value) minmax(var(--count), max-content) 1fr;
  }
  .narrow .foot {
    margin-top: 0;
  }
  .narrow .broad .marks,
  .narrow .foot .marks {
    grid-column: 1 / -1;
    margin-left: 0;
  }
  .narrow .note,
  .narrow .names {
    margin-left: 0;
  }
  .narrow .note {
    margin-top: 2px;
    padding-bottom: 12px;
  }
  .narrow .names {
    line-height: 32px;
  }
  .narrow .named {
    align-items: center;
  }
</style>
