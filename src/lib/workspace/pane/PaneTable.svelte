<script lang="ts" module>
  /**
   * A cell: its text, or the text with a tone and a tip. Strong: far from
   * the others (600 ink). Problem: why a value is missing (amber). The tip
   * shows on hover; without one a name or text cell shows its whole text
   * when cut off.
   */
  export type PaneTableCell = string | { text: string; tone?: 'strong' | 'problem' | null; tip?: string | null }

  /** A head cell. A text column is left-aligned and clips like the name; the others are numbers. */
  export type PaneTableColumn = string | { label: string; text: true }

  /** One row: its cells (the first is the name), an optional leading swatch, one action, and what opening the row shows (the name becomes a button). */
  export interface PaneTableRow {
    cells: readonly PaneTableCell[]
    swatch?: string | null
    action?: { label: string; ariaLabel: string; onclick: () => void } | null
    onopen?: (() => void) | null
  }

  /** A group of rows under a heading (present tense, no count in brackets), ending with its own total when given. */
  export interface PaneTableGroup {
    heading?: string | null
    swatch?: string | null
    rows: readonly PaneTableRow[]
    total?: PaneTableRow | null
  }
</script>

<script lang="ts">
  /**
   * Several numbers per item, or an account, as a real table from the
   * content column to the right edge (design system 3.6). A head row in the
   * Column head role (12/500 ink, 24 px), body rows of 13/400 ink at 32 px
   * (44 on touch when the row acts), numbers right-aligned in tabular
   * figures, no row hairlines. Summary rows (medians, a pooled row) sit
   * under the head in 13/500 with one hairline under the last. The total
   * row has one hairline above it and 13/500 text; at most one Secondary sentence under it, only when the
   * total is not the sum of its rows. One action column at most, last.
   * No row cap: the screen's body scrolls.
   */
  import { useTooltipAttachment } from '$lib/tooltip'

  interface Props {
    /** The head row; the first column is the name and flexes, the rest are numbers unless marked text. */
    columns: readonly PaneTableColumn[]
    /** Rows over the whole table, under the head. */
    summary?: readonly PaneTableRow[]
    groups: readonly PaneTableGroup[]
    total?: PaneTableRow | null
    /** One sentence under the total row. */
    note?: string | null
    /** The accessible name of the table. */
    label: string
  }

  let { columns, summary = [], groups, total = null, note = null, label }: Props = $props()
  const tooltip = useTooltipAttachment()
  const acts = $derived(groups.some(g => g.rows.some(r => r.action)))
  const span = $derived(columns.length + (acts ? 1 : 0))
  const isText = $derived(columns.map(c => typeof c !== 'string'))

  const textOf = (cell: PaneTableCell) => (typeof cell === 'string' ? cell : cell.text)
  const toneOf = (cell: PaneTableCell) => (typeof cell === 'string' ? null : (cell.tone ?? null))
  const tipOf = (cell: PaneTableCell) => (typeof cell === 'string' ? null : (cell.tip ?? null))
  /** The tip when given; else the whole text when cut off. */
  const hover = (cell: PaneTableCell) => {
    const tip = tipOf(cell)
    return tip !== null ? { content: tip } : { content: textOf(cell), whenClipped: true }
  }
</script>

{#snippet row(r: PaneTableRow, kind: 'body' | 'summary' | 'total')}
  <tr class={[kind, r.action && 'acts', r.onopen && 'opens']}>
    {#each r.cells as cell, i (i)}
      {const tone = $derived(toneOf(cell))}
      {#if i === 0}
        <th scope="row" class={['name', tone === 'strong' && 'strong', tone === 'problem' && 'problem']}>
          <span class="name-in">
            {#if r.swatch}<span class="swatch" style:background={r.swatch}></span>{/if}
            {#if r.onopen}
              <button type="button" class="text open" {@attach tooltip(hover(cell))} onclick={r.onopen}>{textOf(cell)}</button>
            {:else}
              <span class="text" {@attach tooltip(hover(cell))}>{textOf(cell)}</span>
            {/if}
          </span>
        </th>
      {:else}
        {const kind = $derived(isText[i] ? 'text' : 'num')}
        {#if isText[i] || tipOf(cell) !== null}
          <td class={[kind, tone === 'strong' && 'strong', tone === 'problem' && 'problem']} {@attach tooltip(hover(cell))}>{textOf(cell)}</td>
        {:else}
          <td class={[kind, tone === 'strong' && 'strong', tone === 'problem' && 'problem']}>{textOf(cell)}</td>
        {/if}
      {/if}
    {/each}
    {#if acts}
      <td class="act">
        {#if r.action}
          {const action = $derived(r.action)}
          <button type="button" class="link" aria-label={action.ariaLabel} onclick={action.onclick}>{action.label}</button>
        {/if}
      </td>
    {/if}
  </tr>
{/snippet}

<table aria-label={label}>
  <thead>
    <tr>
      {#each columns as column, i (i)}
        <th scope="col" class={[i === 0 && 'name', i > 0 && !isText[i] && 'num', i > 0 && isText[i] && 'text']}>{typeof column === 'string' ? column : column.label}</th>
      {/each}
      {#if acts}<th scope="col" class="act"><span class="sr-only">Action</span></th>{/if}
    </tr>
    {#each summary as r, i (i)}{@render row(r, 'summary')}{/each}
  </thead>
  {#each groups as group, g (g)}
    <tbody>
      {#if group.heading}
        <tr class="group">
          <th scope="rowgroup" colspan={span}>
            <span class="name-in">
              {#if group.swatch}<span class="swatch" style:background={group.swatch}></span>{/if}
              <span class="text">{group.heading}</span>
            </span>
          </th>
        </tr>
      {/if}
      {#each group.rows as r, i (i)}{@render row(r, 'body')}{/each}
      {#if group.total}{@render row(group.total, 'total')}{/if}
    </tbody>
  {/each}
  {#if total}
    <tbody>{@render row(total, 'total')}</tbody>
  {/if}
</table>
{#if note}<p class="note">{note}</p>{/if}

<style>
  table {
    width: 100%;
    table-layout: auto;
    border-collapse: collapse;
    font-size: var(--text-md);
    line-height: 20px;
    color: var(--c-black);
  }
  th,
  td {
    padding: 0;
    font-weight: 400;
    text-align: left;
    white-space: nowrap;
  }
  thead th {
    height: 24px;
    font-size: var(--text-sm);
    line-height: 16px;
    font-weight: 500;
    color: var(--c-black);
    vertical-align: middle;
  }
  /* The name column takes the space left over, but never less than a short name. */
  .name {
    width: 100%;
    max-width: 0;
    min-width: 56px;
  }
  .name-in {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  td.text,
  th.text {
    max-width: 220px;
    padding-left: 12px;
  }
  .open {
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    color: inherit;
    text-align: left;
    white-space: nowrap;
    cursor: pointer;
  }
  .open:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
  }
  tr.opens:hover {
    background: color-mix(in srgb, var(--c-black) 4%, transparent);
  }
  .num {
    min-width: 48px;
    padding-left: 12px;
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .act {
    padding-left: 8px;
    text-align: right;
  }
  tr.body,
  tr.summary,
  tr.total,
  tr.group {
    height: 32px;
  }
  tr.summary th,
  tr.summary td {
    font-weight: 500;
  }
  tr.summary:last-child th,
  tr.summary:last-child td {
    border-bottom: 1px solid var(--c-border);
  }
  tr.total th,
  tr.total td {
    border-top: 1px solid var(--c-border);
    font-weight: 500;
  }
  .strong {
    font-weight: 600;
  }
  .problem {
    color: var(--c-warning);
  }
  tr.group th {
    font-weight: 500;
  }
  .swatch {
    flex: none;
    width: 16px;
    height: 16px;
    border-radius: var(--rounded);
  }
  /* The one action: the pane's text button look. */
  .link {
    position: relative;
    height: 28px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--rounded-field);
    background: none;
    font: inherit;
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--c-black);
    cursor: pointer;
  }
  .link::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--c-black);
    opacity: 0;
    pointer-events: none;
  }
  .link:hover::after {
    opacity: var(--state-hover);
  }
  .link:active::after {
    opacity: var(--state-pressed);
  }
  .link:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
  }
  .note {
    margin: 4px 0 0;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
  }
  @media (pointer: coarse) {
    tr.acts {
      height: 44px;
    }
    .link {
      height: 44px;
    }
  }
</style>
