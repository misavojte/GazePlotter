<script lang="ts">
  import { onMount } from 'svelte'
  import ModalButtons from '$lib/modals/shared/components/ModalButtons.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { formatDuration, formatFileSize } from '$lib/shared/format'
  import MetadataReport from './MetadataReport.svelte'
  import {
    buildMetadataExportFileName,
    buildMetadataOverview,
    buildMetadataReport,
    formatMetadataDate,
    getMetadataMemoryInfo,
    isCurrentParsingSameAsSource,
    metadataReportCsv,
  } from './helpers'

  const { errorService, ingest, engine, exportService } = getGazePlotterSession()

  let memoryInfo = $state(getMetadataMemoryInfo(performance))
  onMount(() => {
    const interval = setInterval(() => (memoryInfo = getMetadataMemoryInfo(performance)), 2000)
    return () => clearInterval(interval)
  })

  const report = $derived.by(() => {
    void engine.eventVersion // recompute when event occurrence buffers change
    const fileMetadata = ingest.metadata ?? null
    return buildMetadataReport(
      {
        overview: buildMetadataOverview(engine.metadata, engine.capabilities, engine.getEventReader()),
        memoryInfo,
        currentFileInput: ingest.input,
        isSameAsSource: isCurrentParsingSameAsSource(ingest.input, fileMetadata),
        fileMetadata,
        hasValidData: engine.hasValidData,
        recentErrors: errorService.recent,
        dataExclusions: engine.metadata?.dataExclusions ?? [],
        merges: engine.metadata?.merges ?? [],
      },
      { formatDate: formatMetadataDate, formatDuration, formatFileSize }
    )
  })

  function exportMetadata(): void {
    const exportDate = new Date()
    void exportService.exportMetadataReport({
      fileName: buildMetadataExportFileName(exportDate),
      buildContent: () => metadataReportCsv(report, exportDate.toISOString()),
    })
  }
</script>

<div class="container">
  <MetadataReport sections={report} />
  <ModalButtons onApply={exportMetadata} applyLabel="Export Metadata" />
</div>

<style>
  .container {
    display: flex;
    flex-direction: column;
    width: 600px;
    max-width: 100%;
  }
</style>
