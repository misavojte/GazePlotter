<script lang="ts" module>
  /**
   * One cell: how many of the stimulus's recordings have the channel (a
   * ring), or a would-be channel's verdict there (a check: all well, or a
   * problem); null: not there.
   */
  export type RingCell = { have: number; of: number } | { status: 'ok' | 'problem'; tip: string } | null
  /** One channel's row, a cell per stimulus. */
  export interface RingRow {
    id: number
    name: string
    colour: string
    cells: readonly RingCell[]
  }
</script>

<script lang="ts">
  import type { ListView } from '../kit/listView.svelte'
  import StimulusColumns from '../kit/StimulusColumns.svelte'

  /**
   * Every channel on every stimulus, row for row with the list on the left:
   * a ring per stimulus, full where every recording of it has the channel,
   * part where some do, an empty ring where none does; a would-be channel's
   * verdict per stimulus as a check or a problem. A ring names its count on
   * hover. The columns, their pictures and their scrolling are the kit's.
   */
  interface Props {
    /** The list beside it, row for row; null where no list stands beside it (a task's preview): then it names its own rows. */
    listView: ListView | null
    stimuli: readonly { id: number; name: string }[]
    rows: readonly RingRow[]
    /** A stimulus's column shows that stimulus (the header picker). */
    onstimulus?: ((stimulus: number) => void) | null
  }

  let { listView, stimuli, rows, onstimulus = null }: Props = $props()
  const COL = 104
  const ROW = 32
  const R = 9
  /** Checks (a would-be channel's verdicts) rather than rings. */
  const checks = $derived(rows.some(r => r.cells.some(c => c !== null && 'status' in c)))

  function arc(have: number, of: number): string {
    const f = of > 0 ? have / of : 0
    if (f <= 0 || f >= 1) return ''
    const a = f * 2 * Math.PI
    return `M0 ${-R} A${R} ${R} 0 ${f > 0.5 ? 1 : 0} 1 ${(R * Math.sin(a)).toFixed(2)} ${(-R * Math.cos(a)).toFixed(2)}`
  }
</script>

{#snippet cells(row: RingRow, width: number)}
  <svg {width} height={ROW} role="img" aria-label="{row.name} on each stimulus">
    {#each row.cells as cell, k (k)}
      <g transform="translate({k * COL + COL / 2} {ROW / 2})">
        {#if cell && 'status' in cell}
          <title>{row.name} on {stimuli[k].name}: {cell.tip}</title>
          {#if cell.status === 'ok'}
            <path d="M-6 0 L-2 4 L6 -5" fill="none" stroke="var(--c-success)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" />
          {:else}
            <circle r={R} fill="var(--c-warning)" />
            <path d="M0 -5 V1 M0 4.5 V4.6" stroke="var(--c-white)" stroke-width="2.4" stroke-linecap="round" />
          {/if}
        {:else if checks}
          <title>{row.name} on {stimuli[k].name}: not there</title>
          <path d="M-5 0 H5" stroke="var(--c-faint)" stroke-width="2" stroke-linecap="round" />
        {:else}
          <title>{row.name} on {stimuli[k].name}: {cell === null ? 'never' : `${cell.have} of ${cell.of} recordings`}</title>
          <circle r={R + 4} fill="transparent" />
          <circle r={R} fill="none" stroke="var(--c-grey)" stroke-width="3.5" />
          {#if cell && cell.of > 0 && cell.have >= cell.of}
            <circle r={R} fill="none" stroke={row.colour} stroke-width="3.5" />
          {:else if cell && cell.have > 0}
            <path d={arc(cell.have, cell.of)} fill="none" stroke={row.colour} stroke-width="3.5" stroke-linecap="round" />
          {/if}
        {/if}
      </g>
    {/each}
  </svg>
{/snippet}

{#snippet key()}
  {#if checks}
    <span class="k"><svg width="20" height="20" aria-hidden="true"><path d="M4 10 L8 14 L16 5" fill="none" stroke="var(--c-success)" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" /></svg>all well</span>
    <span class="k"><svg width="20" height="20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="var(--c-warning)" /><path d="M10 5 V11 M10 14.5 V14.6" stroke="var(--c-white)" stroke-width="2.2" stroke-linecap="round" /></svg>a problem</span>
    <span class="k"><svg width="20" height="20" aria-hidden="true"><path d="M5 10 H15" stroke="var(--c-faint)" stroke-width="2" stroke-linecap="round" /></svg>not there</span>
  {:else}
    <span class="k"><svg width="20" height="20" aria-hidden="true"><circle cx="10" cy="10" r="7" fill="none" stroke="var(--c-black)" stroke-width="3" /></svg>every recording</span>
    <span class="k"><svg width="20" height="20" aria-hidden="true"><circle cx="10" cy="10" r="7" fill="none" stroke="var(--c-grey)" stroke-width="3" /><path d="M10 3 A7 7 0 0 1 10 17" fill="none" stroke="var(--c-black)" stroke-width="3" stroke-linecap="round" /></svg>some recordings</span>
    <span class="k"><svg width="20" height="20" aria-hidden="true"><circle cx="10" cy="10" r="7" fill="none" stroke="var(--c-grey)" stroke-width="3" /></svg>none</span>
  {/if}
{/snippet}

<StimulusColumns {listView} {stimuli} {rows} {cells} {key} column={COL} {onstimulus} />

<style>
  svg {
    display: block;
  }
</style>
