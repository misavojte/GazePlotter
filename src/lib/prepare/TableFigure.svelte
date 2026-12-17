<script lang="ts">
  import ArrowRight from 'lucide-svelte/icons/arrow-right'
  import { count, plural } from '$lib/data/library/format'
  import { headName, isOpen, type PlannedCell, type PlannedRow, type PlannedVariable } from '$lib/data/variables/tablePlan'
  import { leadWords } from '$lib/data/variables/tableWords'
  import { nameKey } from '$lib/data/parts/table'
  import { estimateTextWidth } from '$lib/shared/textMeasure'
  import { responsive } from '$lib/workspace/responsive.svelte'
  import Figure from './kit/Figure.svelte'
  import type { ParticipantLibraryUi } from './participants/participantUi.svelte'
  import type { TableTask } from './tableTask.svelte'

  /**
   * The right side of Add a table: what a table looks like, then which row
   * goes to which participant and what each gets. An arrow stands between the
   * two, in the warning colour where the name is only close and waits for an
   * answer. An old value stands struck through beside the new one. The table
   * is as wide as its words; as many columns show as have room, the changed
   * ones first, and the others are named under it. On a phone it scrolls sideways in its place, the names kept.
   */
  interface Props {
    ui: ParticipantLibraryUi
    task: TableTask
  }

  let { ui, task }: Props = $props()
  let outer = $state(0)

  const plan = $derived(task.plan)
  const nameOf = (id: number) => ui.item(id)?.name ?? ''

  // ── Columns ────────────────────────────────────────────────────────────────
  interface Shown {
    name: string
    numeric: boolean
    /** Under the name: what changes, or that it stays out. */
    notes: { text: string; warn: boolean }[]
    /** Not added: shown in grey, so the difference within a person can be seen. */
    out: boolean
    /** The study has it: a value that stays as it is recedes. */
    had: boolean
    cells: ReadonlyMap<string, readonly PlannedCell[]>
    width: number
  }
  const GAP = 24
  /** The arrow and the space around it. */
  const ARROW = 40
  const wide = (text: string, bold = false) => estimateTextWidth(text, 13) * (bold ? 1.12 : 1.06)
  const most = (least: number, texts: readonly number[], limit: number) => Math.ceil(Math.min(limit, texts.reduce((a, b) => Math.max(a, b), least))) + 4
  const said = ({ text }: PlannedCell) => text || 'no value'
  const cellWidth = (cell: PlannedCell) => (cell.change === null ? wide(said(cell)) : wide(`${cell.old || 'no value'} `) + wide(said(cell), true))

  const changes = (v: PlannedVariable) => v.replaced + v.filled + v.cleared
  const columns = $derived.by((): Shown[] => {
    if (!plan || !task.table) return []
    const measured = (column: Omit<Shown, 'width'>): Shown => {
      const cells = [...column.cells.values()].flatMap(list => list.map(cellWidth))
      // A long name takes about three lines.
      const head = [Math.max(Math.min(88, wide(column.name, true)), wide(column.name, true) / 2.5), ...column.name.split(' ').map(word => Math.min(130, wide(word, true))), ...column.notes.map(note => wide(note.text))]
      return { ...column, width: most(24, [...cells, ...head], 190) }
    }
    // Two columns of a new variable say nothing here, an empty one and the names, which stand first in every row: the left side names them.
    const names = nameKey(task.table.head[plan.names])
    const variables = plan.variables.filter(v => !v.isNew || (v.key !== names && [...v.cells.values()].some(list => list.some(cell => cell.text !== ''))))
    const first = (v: PlannedVariable) => v.isNew || changes(v) > 0
    return [
      ...[...variables.filter(first), ...variables.filter(v => !first(v))].map(v =>
        measured({
          name: v.name,
          numeric: v.numeric,
          out: false,
          had: !v.isNew,
          cells: v.cells,
          notes: [
            ...(v.replaced > 0 ? [{ text: `${count(v.replaced)} replaced`, warn: true }] : []),
            ...(v.filled > 0 ? [{ text: `${count(v.filled)} filled in`, warn: false }] : []),
            ...(v.cleared > 0 ? [{ text: `${count(v.cleared)} cleared`, warn: true }] : []),
          ],
        })
      ),
      ...plan.differing.map(d => measured({ name: d.name, numeric: false, out: true, had: false, notes: [{ text: 'not added', warn: true }], cells: new Map([...d.cells].map(([key, text]) => [key, [{ text, change: null, old: '' }]])) })),
    ]
  })

  // ── Rows ───────────────────────────────────────────────────────────────────
  /** Those a row goes to become one, under this name. */
  const joined = (row: PlannedRow): string | null => (row.join ? (plan?.command?.joins?.find(join => row.to.includes(join.into))?.name ?? null) : null)
  const closeness = (row: PlannedRow) => (row.byNumber ? 'same number as' : row.why === 'several' ? 'fits' : 'close to')
  const rows = $derived.by((): readonly PlannedRow[] => {
    if (!plan || plan.rows.length <= 60) return plan?.rows ?? []
    const asked = new Set(plan.asked)
    const first = (row: PlannedRow, i: number) => asked.has(i) || isOpen(row) || plan.variables.some(v => v.cells.get(row.key)?.some(cell => cell.change !== null))
    return [...plan.rows.filter(first), ...plan.rows.filter((row, i) => !first(row, i))]
  })
  const without = $derived.by(() => {
    const met = new Set(plan?.rows.flatMap(row => (isOpen(row) ? row.fits : row.to)))
    return ui.items.filter(item => !met.has(item.id)).map(item => item.name)
  })
  /** One cell when all its people get the same, else one for each. */
  const distinct = (cells: readonly PlannedCell[]) => (cells.every(c => c.old === cells[0].old && c.change === cells[0].change) ? cells.slice(0, 1) : cells)

  // ── Measures ───────────────────────────────────────────────────────────────
  const layout = $derived.by(() => {
    if (!plan || !task.table) return null
    const who = headName(task.table, plan.names)
    const name = most(40, [Math.min(120, wide(who, true)), ...plan.rows.map(row => wide(row.name, true))], 168)
    const person = most(wide('Participant', true), plan.rows.flatMap(row => {
      const open = isOpen(row)
      const people = open ? row.fits : row.to
      const one = joined(row)
      return people.map((id, i) => wide(nameOf(id), true) + (open && i === 0 ? wide(closeness(row)) + 6 : 0) + (one !== null && i === people.length - 1 ? wide(`become ${one}`, true) + 6 : 0))
    }), 250)
    const room = responsive.isMobile ? Infinity : Math.max(400, Math.min(1200, outer - 80))
    let shown = 0
    let width = name + ARROW + person
    while (shown < columns.length && width + columns[shown].width + GAP <= room) width += columns[shown++].width + GAP
    return { who, name, person, shown: columns.slice(0, shown), more: columns.slice(shown), width }
  })
  const example = $derived(ui.items.slice(0, 3).map((item, i) => ({ name: item.name, group: ['A', 'B', 'A'][i], age: [19, 28, 20][i] })))
</script>

{#snippet value(cell: PlannedCell)}
  {#if cell.change === null}{said(cell)}{:else}<s>{cell.old || 'no value'}</s> <b class:warn={cell.change !== 'filled'}>{said(cell)}</b>{/if}
{/snippet}

<div class="outer" bind:clientWidth={outer}>
  {#if plan && layout}
    <Figure
      width={Math.max(720, layout.width)}
      title="Which row goes to which participant"
      lead={leadWords(plan)}
    >
      <div class="table">
        <table style:width="{layout.width}px" style:--arrow="{ARROW}px">
          <colgroup>
            <col style:width="{layout.name}px" />
            <col style:width="{ARROW + layout.person}px" />
            {#each layout.shown as c, i (i)}<col style:width="{c.width + GAP}px" />{/each}
          </colgroup>
          <thead>
            <tr>
              <th scope="col">{layout.who}</th>
              <th scope="col" class="to">Participant</th>
              {#each layout.shown as c, i (i)}
                <th scope="col" class="value" class:number={c.numeric} class:out={c.out}>{c.name}{#each c.notes as note (note.text)}<small class:warn={note.warn}>{note.text}</small>{/each}</th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each rows as row (row.key)}
              {@const open = isOpen(row)}
              {@const one = joined(row)}
              {@const people = open ? row.fits : row.to}
              <tr class:out={people.length === 0}>
                <th scope="row">{row.name}</th>
                <td>
                  {#each people as id, i (id)}
                    <div class="person" class:open>
                      <span class="arrow" aria-hidden="true"><ArrowRight size={16} strokeWidth={1.5} /></span>
                      <span class="who">{#if open && i === 0}<em>{closeness(row)}</em>{' '}{/if}{nameOf(id)}{#if one !== null && i === people.length - 1}{' '}<em>become</em> {one}{/if}</span>
                    </div>
                  {:else}
                    <div class="to">left out</div>
                  {/each}
                </td>
                {#each layout.shown as c, i (i)}
                  {@const cells = distinct(c.cells.get(row.key) ?? [])}
                  <td class="value" class:number={c.numeric} class:quiet={c.out || row.to.length === 0 || (c.had && cells.every(cell => cell.change === null)) || cells.every(cell => cell.change === null && cell.text === '')}>
                    {#each cells as cell, j (j)}<div>{@render value(cell)}</div>{/each}
                  </td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      {#if without.length > 0}<p class="rest"><b>No row in the table</b> {without.join(', ')}</p>{/if}
      {#if layout.more.length > 0}<p class="rest"><b>{plural(layout.more.length, 'more column', 'more columns')}</b> {layout.more.map(c => c.name).join(', ')}</p>{/if}
    </Figure>
  {:else}
    <Figure title="A table looks like this" lead="One column says who. Every other column is added to the participants.">
      <table class="example">
        <thead><tr><th scope="col">Who</th><th scope="col">Group</th><th scope="col">Age</th></tr></thead>
        <tbody>{#each example as row, i (i)}<tr><td>{row.name}</td><td>{row.group}</td><td>{row.age}</td></tr>{/each}</tbody>
      </table>
    </Figure>
  {/if}
</div>

<style>
  .outer {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
  }
  .table {
    overflow-x: auto;
  }
  table {
    table-layout: fixed;
    border-collapse: collapse;
    font-size: var(--text-md);
    line-height: 20px;
  }
  th,
  td {
    padding: 4px 0;
    text-align: left;
    vertical-align: top;
    font-weight: 400;
    overflow-wrap: anywhere;
  }
  /* Scrolled sideways, the names stay. */
  .table th:first-child {
    position: sticky;
    left: 0;
    z-index: 1;
    background: var(--c-canvas);
  }
  thead th {
    padding: 0 0 8px;
    font-weight: 600;
    line-height: 17px;
  }
  thead tr {
    border-bottom: 1px solid var(--c-faint);
  }
  tbody tr:first-child > * {
    padding-top: 10px;
  }
  tbody th,
  .who {
    font-weight: 500;
  }
  small {
    display: block;
    font-size: var(--text-sm);
    font-weight: 400;
    line-height: 16px;
  }
  .to {
    padding-left: var(--arrow);
  }
  .value {
    padding-left: 24px;
  }
  .number {
    text-align: right;
  }
  .person {
    display: grid;
    grid-template-columns: var(--arrow) minmax(0, 1fr);
  }
  .arrow {
    display: flex;
    align-items: center;
    justify-content: center;
    height: 20px;
    color: var(--c-darkgrey);
  }
  .open .arrow {
    color: var(--c-warning);
  }
  em {
    font-style: normal;
    font-weight: 400;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  s {
    color: var(--c-darkgrey);
    text-decoration-thickness: 1px;
  }
  b {
    font-weight: 600;
  }
  .quiet,
  .out,
  .out th {
    font-weight: 400;
    color: var(--c-darkgrey);
  }
  .warn {
    color: var(--c-warning);
  }
  .rest {
    max-width: 720px;
    margin: 20px 0 0;
    line-height: 19px;
    color: var(--c-darkgrey);
    overflow-wrap: anywhere;
  }
  .rest b {
    margin-right: 8px;
    color: var(--c-black);
  }
  .example {
    table-layout: auto;
    width: 100%;
    max-width: 420px;
  }
  .example :is(th, td) + :is(th, td) {
    padding-left: 24px;
  }
</style>
