<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { InputNumber, Select, ButtonPreset } from '$lib/shared/components'
  import { FieldGrid, HelpText } from '$lib/modals'
  import PickSeveral from '$lib/shared/components/steps/PickSeveral.svelte'
  import { pickStep, type PickItem } from '$lib/shared/components/steps/pick'
  import type { Step } from '$lib/shared/components/steps/step'
  import { getGazePlotterSession } from '$lib/session'
  import { getPlotDisplayName, getPlotSubtitle } from '$lib/plots/registry'
  import type { AllGridTypes } from '$lib/workspace/grid'
  import { getMimeType, getQuality } from '$lib/plots/shared/figureExport'
  import { exportFigure } from '$lib/plots/shared/host/exportFigure'
  import { DPI_PRESET_OPTIONS, IMAGE_TYPE_OPTIONS } from '../shared/helpers'
  import ExportShell from '../shared/ExportShell.svelte'
  import FigureCarousel from './FigureCarousel.svelte'
  import { deriveItemView, itemExportProps, itemHighlights } from './view'
  import { buildFigureEntryName } from './naming'
  import { sanitizeFileName } from '$lib/data/export/controller'
  import { plural } from '$lib/data/library/format'
  import type { ExportFileType } from '$lib/plots/shared/figureExport'
  import { readExportMemory, rememberExport } from '../shared/exportMemory'

  /**
   * The single figure exporter: one cardinality-agnostic dialog for one plot,
   * a selection, or the whole workspace. Entry points differ only in the
   * preseeded selection (plot pane: that plot; bulk pane: the selection;
   * export hub: everything).
   */
  export interface Props {
    /** Prefill: preselect these grid items. Read once by design. */
    itemIds?: number[]
  }

  let { itemIds }: Props = $props()
  const { engine, exportService, errorService, grid } = getGazePlotterSession()

  // Reading order (top-to-bottom, left-to-right), the order figures are
  // numbered in the archive.
  const orderedItems = $derived(
    [...grid.items].sort((a, b) => a.y - b.y || a.x - b.x)
  )

  // Seeded once by design: an explicit prefill wins, then the workspace
  // selection, then everything.
  let picked = $state(
    untrack(() => {
      const base =
        itemIds && itemIds.length > 0
          ? grid.items.filter(item => itemIds.includes(item.id))
          : grid.selectedItems.length > 0
            ? grid.selectedItems
            : grid.items
      return base.map(item => String(item.id))
    })
  )

  // The last export's output step: a journal's 600 DPI JPG is typed once, not
  // on every export. The step answer shows what is reused.
  const remembered = readExportMemory()
  let fileType = $state<ExportFileType>(remembered.figureFileType)
  let dpi = $state(remembered.figureDpi)
  let margin = $state(remembered.figureMargin)

  function subtitleValues(item: AllGridTypes): string[] {
    const parts = getPlotSubtitle(item, engine) ?? []
    return parts.map(part => part.value)
  }

  const figures = $derived<PickItem<string>[]>(
    orderedItems.map(item => ({
      key: String(item.id),
      name: getPlotDisplayName(item.type),
      detail: subtitleValues(item).join(', ') || null,
    }))
  )

  const selectedItemsInOrder = $derived.by(() => {
    const on = new Set(picked)
    return orderedItems.filter(item => on.has(String(item.id)))
  })

  // A single figure downloads as a bare image named after its plot and, like
  // a ZIP entry, its subtitle, so per-stimulus downloads never collide;
  // several bundle into a ZIP.
  const exportFileName = $derived.by(() => {
    if (selectedItemsInOrder.length !== 1) return 'GazePlotter-Figures'
    const only = selectedItemsInOrder[0]
    const base = `GazePlotter-${getPlotDisplayName(only.type).replace(/\s+/g, '')}`
    const qualifier = subtitleValues(only)
      .map(value => value.trim())
      .filter(value => value.length > 0)
      .join(', ')
    return sanitizeFileName(qualifier ? `${base} - ${qualifier}` : base)
  })

  const previewCount = $derived(selectedItemsInOrder.length)
  const describe = (item: AllGridTypes) => ({ name: getPlotDisplayName(item.type), detail: subtitleValues(item).join(', ') })

  // What the export writes: one bare image, or a ZIP of several.
  const formatName = $derived(fileType === '.svg' ? 'SVG' : fileType === '.png' ? 'PNG' : 'JPG')
  const kind = $derived(fileType === '.svg' ? 'vector drawing' : 'image')
  const checkSentence = $derived(
    previewCount === 1
      ? `The figure downloads as ${fileType === '.svg' ? 'an' : 'a'} ${formatName} ${kind}.`
      : `${plural(previewCount, 'figure', 'figures')} download as one ZIP of ${formatName} ${kind}s.`
  )

  const steps = $derived<Step[]>([
    pickStep({ id: 'figures', title: 'Figures', one: 'figure', skip: true }, figures, picked),
    {
      id: 'output',
      title: 'Output',
      answer: fileType === '.svg' ? `SVG, ${margin} px margin` : `${formatName}, ${dpi} DPI, ${margin} px margin`,
      missing: fileType !== '.svg' && !(Number.isFinite(dpi) && dpi >= 72)
        ? 'Type a resolution of 72 DPI or more.'
        : !(Number.isFinite(margin) && margin >= 0)
          ? 'Type a margin of 0 px or more.'
          : null,
      skip: true,
    },
    { id: 'check', title: 'Check and export', answer: null, missing: null, check: true },
  ])

  let exportProgress = $state<{
    position: number
    total: number
    name: string
  } | null>(null)
  let cancelled = false

  // Closing the modal mid-export (Cancel, Escape) abandons the batch: no file,
  // no toast.
  onDestroy(() => {
    cancelled = true
  })

  const handleExport = async () => {
    const items = selectedItemsInOrder
    const fileName = exportFileName
    const mime = getMimeType(fileType)
    const quality = getQuality(fileType)
    const files: Array<{ name: string; content: Blob }> = []
    rememberExport({ figureFileType: fileType, figureDpi: dpi, figureMargin: margin })

    try {
      for (let i = 0; i < items.length; i++) {
        if (cancelled) return
        const item = items[i]
        const name = getPlotDisplayName(item.type)
        exportProgress = { position: i + 1, total: items.length, name }

        try {
          const view = deriveItemView(engine, item)
          if (!view) {
            errorService.report({
              origin: 'export',
              severity: 'recoverable',
              userMessage: `${name} has nothing to draw and was left out of the export.`,
              cause: new Error(`Plot type ${item.type} derived no view`),
              context: { fileName, fileType, dpi },
            })
            continue
          }
          const blob = await exportFigure(view, {
            ...itemExportProps(item, grid, margin),
            dpi,
            highlights: itemHighlights(item),
            mime,
            quality,
            files: engine.files,
          })
          if (cancelled) return
          files.push({
            name: buildFigureEntryName({
              position: i + 1,
              total: items.length,
              name,
              qualifiers: subtitleValues(item),
              extension: fileType,
            }),
            content: blob,
          })
        } catch (error) {
          errorService.report({
            origin: 'export',
            severity: 'recoverable',
            userMessage: `Could not render ${name}; it was left out of the export.`,
            cause: error,
            context: { fileName, fileType, dpi },
          })
        }
      }

      if (cancelled) return
      await exportService.exportFigures({
        fileName,
        files,
        requestedCount: items.length,
      })
    } finally {
      exportProgress = null
    }
  }
</script>

{#snippet body(id: string)}
  {#if id === 'figures'}
    <PickSeveral items={figures} {picked} many="figures" onchange={next => (picked = next)} />
  {:else if id === 'output'}
    <HelpText>
      {#if fileType === '.svg'}
        Each figure keeps its workspace size. Marks and text stay editable shapes; heatmaps and very dense rows are embedded as pictures.
      {:else}
        Each figure keeps its workspace size; the resolution only scales its pixels.
      {/if}
    </HelpText>
    <FieldGrid>
      <Select label="Image format" options={IMAGE_TYPE_OPTIONS} bind:value={fileType} />
      <InputNumber label="Margin / px" bind:value={margin} min={0} />
      {#if fileType !== '.svg'}
        <InputNumber label="Resolution / DPI" bind:value={dpi} min={72} />
      {/if}
    </FieldGrid>
    {#if fileType !== '.svg'}
      <div class="dpi-presets">
        {#each DPI_PRESET_OPTIONS as preset (preset.value)}
          <ButtonPreset label={preset.label} isActive={dpi === preset.value} onclick={() => (dpi = preset.value)} />
        {/each}
      </div>
    {/if}
  {:else if id === 'check' && previewCount > 0}
    <p>{checkSentence}</p>
    <FigureCarousel items={selectedItemsInOrder} {dpi} {margin} {describe} />
  {/if}
{/snippet}

<ExportShell
  exportLabel={selectedItemsInOrder.length === 1 ? 'Export figure' : `Export ${selectedItemsInOrder.length} figures`}
  onExport={handleExport}
  progress={exportProgress
    ? {
        position: exportProgress.position,
        total: exportProgress.total,
        name: `Rendering figure ${exportProgress.name}`,
      }
    : null}
  {steps}
  {body}
/>

<style>
  .dpi-presets {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin: 8px 0;
  }
</style>
