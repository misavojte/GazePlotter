<script lang="ts">
  import Upload from 'lucide-svelte/icons/upload'
  import Download from 'lucide-svelte/icons/download'
  import { flip } from 'svelte/animate'
  import { prefersReducedMotion } from 'svelte/motion'
  import { useTooltipAction } from '$lib/tooltip'
  import { getGazePlotterSession } from '$lib/session'
  import { LIBRARY_LABELS, type Library } from '$lib/prepare/panelState.svelte'
  import { getPlotDisplayName, getPlotSubtitle } from '$lib/plots/registry'
  import { PLOT_GLYPHS } from '$lib/plots/glyphs'
  import type { Camera } from '$lib/shared/camera/camera.svelte'
  import type { LucideIconComponent } from '$lib/shared/icon'
  import type { WorkspaceActions } from '../actions.svelte'
  import { gridBoundsOf } from '../grid/pixels'
  import PaneEmptyLine from './PaneEmptyLine.svelte'
  import LibraryChip from './LibraryChip.svelte'

  /**
   * The panel with nothing selected: the study itself, the one place for
   * everything that is not one plot. Files in and out, the data's parts
   * (each says what it holds and opens its library), and the plots on the
   * board: each row points at its plot and leads into its settings.
   */
  interface Props {
    actions: WorkspaceActions
    camera: Camera
    /** At icon width: the same rows, their words hidden and said on hover. */
    rail: boolean
  }

  const { actions, camera, rail }: Props = $props()
  const tooltipAction = useTooltipAction()
  const { engine, grid } = getGazePlotterSession()

  const libraries = $derived(actions.canPrepare ? actions.libraries : [])

  const glyphs: Record<string, string | undefined> = PLOT_GLYPHS

  const unsaved = $derived(actions.saveIndicator === 'unsaved')

  const selected = $derived(new Set(grid.selectedItemIds))

  // At icon width a row says its words beside the panel, level with it.
  const RAIL_TIP = { position: 'right', beside: '[data-pane]' } as const

  // In reading order, as the board lays them out: the list is found by place.
  const plots = $derived(
    [...grid.items]
      .sort((a, b) => a.y - b.y || a.x - b.x)
      .map(item => ({
        item,
        name: getPlotDisplayName(item.type),
        glyph: glyphs[item.type],
        scope: (getPlotSubtitle(item, engine) ?? []).map(part => part.value).join(', '),
        selected: selected.has(item.id),
      }))
  )

  /** The plot selected, its settings in the panel, and the plot in view. */
  function open(item: (typeof plots)[number]['item']): void {
    grid.pointedItemId = null
    grid.selectOnly(item.id)
    grid.openPane(item.id)
    const bounds = gridBoundsOf([item], grid.config)
    if (bounds) camera.uncover(bounds)
  }
</script>

<div class="study" class:rail>
  <!-- One line for both. Import comes once, before there is anything to
       look at; Export keeps the work, so it alone stays at icon width. -->
  <div class="pair">
    <button type="button" class="row" disabled={!actions.canImport} inert={rail} onclick={() => actions.openImport()}>
      <span class="slot"><Upload size={16} strokeWidth={1.75} aria-hidden="true" /></span>
      <span class="name">Import</span>
    </button>
    <button type="button" class="row" disabled={!actions.canExport} onclick={() => actions.openExport()} use:tooltipAction={{ content: unsaved ? 'Export (unsaved changes)' : 'Export', ...RAIL_TIP, disabled: !rail }}>
      <span class="slot">
        <Download size={16} strokeWidth={1.75} aria-hidden="true" />
        <!-- The study's unsaved-changes dot stands beside its name; at icon
             width the name goes, and the dot comes to Export, which keeps the work. -->
        {#if unsaved}<span class="unsaved" aria-hidden="true"></span>{/if}
      </span>
      <span class="name">Export</span>
    </button>
  </div>

  {#if libraries.length}
    <section aria-labelledby="study-data">
      <h2 id="study-data">Data</h2>
      <ul>
        {#each libraries as library (library)}
          <li>
            <button
              type="button"
              class="row"
              onclick={() => actions.openLibrary(library)}
              use:tooltipAction={{ content: `${LIBRARY_LABELS[library]}: ${actions.librarySummary(library)}`, ...RAIL_TIP, disabled: !rail }}
            >
              <span class="slot"><LibraryChip {library} /></span>
              <span class="name">{LIBRARY_LABELS[library]}</span>
              <span class="holds">{actions.librarySummary(library)}</span>
            </button>
          </li>
        {/each}
      </ul>
    </section>
  {/if}

  <section aria-labelledby="study-plots">
    <h2 id="study-plots">Plots</h2>
    <ul>
      {#each plots as plot (plot.item.id)}
        <!-- A plot moved on the board moves here too: the one motion, it confirms the move. -->
        <li animate:flip={{ duration: prefersReducedMotion.current ? 0 : 200 }}>
          <button
            type="button"
            class="row plot"
            class:selected={plot.selected}
            onclick={() => open(plot.item)}
            onpointerenter={() => (grid.pointedItemId = plot.item.id)}
            onpointerleave={() => (grid.pointedItemId = null)}
            onfocus={() => (grid.pointedItemId = plot.item.id)}
            onblur={() => (grid.pointedItemId = null)}
            use:tooltipAction={{ content: `${plot.name}, ${plot.scope}`, ...RAIL_TIP, disabled: !rail }}
          >
            <span class="slot glyph" aria-hidden="true">{#if plot.glyph}<span class="picture">{@html plot.glyph}</span>{/if}</span>
            <span class="text">
              <span class="name">{plot.name}</span>
              <span class="scope">{plot.scope}</span>
            </span>
          </button>
        </li>
      {/each}
    </ul>
    {#if !plots.length && !rail}
      <div class="empty"><PaneEmptyLine text="No plots yet. Add one with Add plot below." /></div>
    {/if}
  </section>
</div>

<style>
  /* The panel's grid (see Pane): rows span x = 8 to 8 from the right, their
     icon slot 8 to 48 centres icons on x = 28, names start at x = 56 and
     counts end 16 from the edge. Rows of 36 px (a plot's two lines 44 px)
     keep the whole study, twenty plots included, in view. */
  .study {
    padding: 4px 8px 0;
  }

  /* 8 px before a group, as before a stage of a plot's settings. */
  section {
    margin-top: 8px;
  }

  /* A group's name: a 32 px band, on the icon column's left edge (x = 16),
     as a plot's stage headings and field labels. */
  h2 {
    position: relative;
    display: flex;
    align-items: center;
    height: 32px;
    margin: 0;
    padding: 0 8px;
    font-size: var(--text-sm);
    font-family: var(--font-small);
    font-weight: 600;
    line-height: 16px;
    color: var(--c-darkgrey);
    transition: color 120ms ease;
  }

  /* At icon width the name goes and its band stays, so no row moves: a
     hairline across the icon column, mid-band, as the rail foot's divider,
     says a group begins. */
  h2::after {
    content: '';
    position: absolute;
    top: 12px;
    left: 10px;
    width: 20px;
    height: 1px;
    background: var(--c-border);
    opacity: 0;
    transition: opacity 120ms ease;
  }

  .rail h2 {
    color: transparent;
  }

  .rail h2::after {
    opacity: 1;
  }

  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 36px;
    padding: 0 8px 0 0;
    border: 0;
    border-radius: var(--rounded-field);
    background: none;
    color: var(--c-black);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color var(--transition-fast) ease;
  }

  .row.plot {
    height: 44px;
  }

  .row:hover:not(:disabled),
  .row:focus-visible,
  .row.selected {
    background: var(--c-well);
  }

  .row:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }

  .row:disabled,
  .row:disabled .slot {
    color: var(--c-faint);
    cursor: default;
  }

  .slot {
    position: relative;
    flex: none;
    display: grid;
    place-items: center;
    width: 40px;
    color: var(--c-darkgrey);
  }

  /* The plot's kind as a picture, the one the Add plot menu shows for it. */
  .glyph {
    height: 28px;
    border-radius: 6px;
  }

  .text {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }

  .name {
    flex: 1 1 auto;
    min-width: 0;
    font-size: var(--text-md);
    font-weight: 500;
    line-height: 18px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .text .name {
    flex: none;
  }

  .scope,
  .holds {
    font-size: var(--text-sm);
    font-family: var(--font-small);
    line-height: 16px;
    color: var(--c-darkgrey);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .holds {
    flex: none;
    font-variant-numeric: tabular-nums;
  }

  .name,
  .text,
  .holds {
    transition: opacity 120ms ease;
  }

  /* At icon width a row's box is its icon slot, 8 px either side of the
     icon column, as the study line's and the foot's. */
  .rail .row {
    width: 40px;
    padding-right: 0;
  }

  /* Import and Export side by side; at icon width Import gives way and
     Export comes over to the icon column. */
  .pair {
    display: flex;
  }

  .pair .row {
    flex: none;
    width: 50%;
    padding-right: 0;
    overflow: hidden;
    transition:
      background-color var(--transition-fast) ease,
      width var(--fold-time) var(--fold-ease),
      opacity 120ms ease;
  }

  .rail .pair .row {
    width: 40px;
  }

  .rail .pair .row[inert] {
    width: 0;
    opacity: 0;
  }

  .rail .name,
  .rail .text,
  .rail .holds {
    opacity: 0;
  }

  /* On the icon's upper right corner, the size and grey of the name's dot. */
  .unsaved {
    position: absolute;
    top: -2px;
    left: 26px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--c-darkgrey);
    box-shadow: 0 0 0 2px var(--c-panel);
    opacity: 0;
    transition: opacity 120ms ease;
  }

  .rail .unsaved {
    opacity: 1;
  }

  .empty {
    padding: 0 12px 0 48px;
  }

  @media (prefers-reduced-motion: reduce) {
    .pair .row,
    h2,
    h2::after,
    .unsaved,
    .name,
    .text,
    .holds {
      transition: none;
    }
  }

  /* The 48 by 32 picture at the icon column's 40 px. */
  .picture {
    flex: none;
    display: flex;
    width: 48px;
    height: 32px;
    margin: -2px -4px;
    transform: scale(0.8333);
  }
</style>
