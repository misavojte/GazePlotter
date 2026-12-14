<script lang="ts">
  import type { Component } from 'svelte'
  import FileIcon from 'lucide-svelte/icons/file'
  import FileCheck from 'lucide-svelte/icons/file-check'
  import FilePen from 'lucide-svelte/icons/file-pen'
  import { HelpText, Section } from '$lib/modals'
  import { Button } from '$lib/shared/components'
  import type { ModalDefinition } from '$lib/modals/defineModal'
  import { maskOf, type Requirement } from '$lib/data/capabilities'
  import { WORKSPACE_EXTENSION } from '$lib/data/export/controller'
  import { getGazePlotterSession } from '$lib/session'
  import { shortcutLabel } from '$lib/workspace/keys'
  import { exportSegmentedDataModal } from '../export-segmented-data/definition'
  import { exportEventDataModal } from '../export-event-data/definition'
  import { exportScangraphModal } from '../export-scangraph/definition'
  import { exportMetricDataModal } from '../export-metric-data/definition'
  import { exportFiguresModal } from '../export-figures/definition'

  /**
   * Export: what leaves GazePlotter. The workspace file that reopens
   * everything first, then figures and data, each with its own options dialog.
   */

  const { engine, exportService, grid, modalState, workspaceFile } =
    getGazePlotterSession()
  // svelte-ignore state_referenced_locally -- the name a download starts from
  let fileName = $state(workspaceFile.suggestedName)

  const saveKey = shortcutLabel('save')
  const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' })

  // One state, shown once: the icon carries its colour, the line below the
  // name its words.
  const saveState = $derived(workspaceFile.indicator)
  const savedAt = $derived(
    workspaceFile.savedAt ? timeFormat.format(workspaceFile.savedAt) : ''
  )
  const StateIcon = $derived(
    saveState === 'saved'
      ? FileCheck
      : saveState === 'unsaved'
        ? FilePen
        : FileIcon
  )

  // Every state the line below the file name can report, in one place.
  const fileHint = $derived.by(() => {
    if (workspaceFile.saving) return 'Saving…'
    if (!workspaceFile.canChooseFile) {
      if (saveState === 'saved') return `Downloaded at ${savedAt}.`
      if (saveState === 'unsaved')
        return `Changed since your download at ${savedAt}.`
      return 'Data, layout and settings in one .gazeplotter file.'
    }
    if (!workspaceFile.target)
      return `Choose where to save once; ${saveKey} then saves into that file.`
    if (saveState === 'unsaved')
      return `Unsaved changes. ${saveKey} saves them into this file.`
    return `All changes saved at ${savedAt}.`
  })

  // Each option follows the data it exports, as plots declare it
  // (`$lib/data/capabilities`): no events, no event export; no eye
  // movements (an event-only study), no exports made of them.
  // A title ending in … opens a dialog of options first.
  type ExportOption = {
    title: string
    format: string
    subtitle: string
    open: () => void
    requires?: Requirement
    requirePlots?: boolean
  }

  const dialog = (definition: ModalDefinition<Component<any>, any>) => () =>
    void modalState.push(definition, {})

  const exportOptions: ExportOption[] = [
    {
      title: 'Figures…',
      format: 'PNG, JPG',
      subtitle: 'All or selected plots at a chosen resolution, in one download',
      open: dialog(exportFiguresModal),
      requirePlots: true,
    },
    {
      title: 'Eye movements…',
      format: 'CSV',
      subtitle: 'Each fixation, saccade and gap with its time and AOI',
      open: dialog(exportSegmentedDataModal),
      requires: ['eyeMovements'],
    },
    {
      title: 'Events…',
      format: 'CSV',
      subtitle: 'Event occurrences with their times, per participant and stimulus',
      open: dialog(exportEventDataModal),
      requires: ['events'],
    },
    {
      title: 'Metrics…',
      format: 'CSV',
      subtitle: 'Library metrics per participant and AOI, or as AOI and similarity matrices, in long or wide format',
      open: dialog(exportMetricDataModal),
    },
    {
      title: 'Scanpaths for ScanGraph…',
      format: 'ScanGraph',
      subtitle: 'AOI sequences per participant, for scanpath similarity',
      open: dialog(exportScangraphModal),
      requires: ['eyeMovements'],
    },
    {
      title: 'Edit log',
      format: 'Text',
      subtitle:
        'Your renames, joins, selections and metrics, one per line, to apply to other recordings from the command line',
      open: () => exportService.exportAnalysis(`${workspaceFile.suggestedName}.analysis`),
    },
  ]

  const visibleExportOptions = $derived(
    exportOptions.filter(
      option =>
        engine.capable(maskOf(option.requires ?? [])) &&
        (!option.requirePlots || grid.items.length > 0)
    )
  )
</script>

<div class="container">
  <Section title="Workspace file">
    <div class="file-card">
      <div class="file-head">
        <span class="file-icon {saveState}">
          <StateIcon size={18} strokeWidth={1.75} aria-hidden="true" />
        </span>
        <div class="file-text">
          <span class="file-name">
            {workspaceFile.target?.name ??
              (workspaceFile.canChooseFile ? 'Not saved to a file yet' : 'Workspace file')}
          </span>
          <span class="file-hint">{fileHint}</span>
        </div>
      </div>

      {#if workspaceFile.canChooseFile}
        <div class="file-actions">
          <!-- Until a file exists, saving and saving as are the same act. -->
          {#if workspaceFile.target}
            <Button variant="primary" isDisabled={workspaceFile.saving} onclick={() => workspaceFile.save()}>
              Save
            </Button>
            <Button isDisabled={workspaceFile.saving} onclick={() => workspaceFile.saveAs()}>Save as…</Button>
          {:else}
            <Button variant="primary" isDisabled={workspaceFile.saving} onclick={() => workspaceFile.save()}>
              Save…
            </Button>
          {/if}
        </div>
      {:else}
        <div class="download-row">
          <input
            type="text"
            bind:value={fileName}
            placeholder="File name"
            aria-label="File name"
            onkeydown={event => {
              if (event.key !== 'Enter' || event.isComposing) return
              if (!workspaceFile.saving) workspaceFile.download(fileName)
            }}
          />
          <span class="extension">{WORKSPACE_EXTENSION}</span>
          <Button
            variant="primary"
            flush
            isDisabled={workspaceFile.saving}
            onclick={() => workspaceFile.download(fileName)}
          >
            Download
          </Button>
        </div>
        <HelpText>
          This browser cannot overwrite files, so each download is a new copy in your Downloads folder.
        </HelpText>
      {/if}
    </div>
  </Section>

  <Section title="Figures and data">
    <ul class="option-list">
      {#each visibleExportOptions as option (option.title)}
        <li>
          <button type="button" class="option" onclick={option.open}>
            <span class="option-head">
              <span class="option-title">{option.title}</span>
              <span class="option-format">{option.format}</span>
            </span>
            <span class="option-subtitle">{option.subtitle}</span>
          </button>
        </li>
      {/each}
    </ul>
    <!-- Said where it is needed: when figures leave for a paper. -->
    <div class="cite">
      <HelpText>
        Using these in a paper? <a href="https://gazeplotter.com/docs/#how-to-cite" target="_blank" rel="noopener">How to cite GazePlotter</a>
      </HelpText>
    </div>
  </Section>
</div>

<style>
  .container {
    display: flex;
    flex-direction: column;
  }


  /* --- Workspace file card --- */
  .file-card {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 14px 16px;
    background: var(--c-white);
    border: 1px solid var(--c-border);
    border-radius: var(--rounded-md);
  }

  .file-head {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .file-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 36px;
    height: 36px;
    border-radius: var(--rounded);
    background: var(--c-lightgrey);
    color: var(--c-darkgrey);
    transition:
      background-color var(--transition-normal) ease,
      color var(--transition-normal) ease;
  }

  .file-icon.unsaved {
    background: color-mix(in srgb, var(--c-warning) 12%, transparent);
    color: var(--c-warning);
  }

  .file-icon.saved {
    background: color-mix(in srgb, var(--c-success) 12%, transparent);
    color: var(--c-success);
  }

  .file-text {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    flex: 1;
  }

  .file-name {
    overflow: hidden;
    color: var(--c-black);
    font-size: var(--text-lg);
    font-weight: 600;
    line-height: var(--leading-tight);
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .file-hint {
    color: var(--c-darkgrey);
    font-size: var(--text-md);
    line-height: var(--leading-normal);
    text-wrap: pretty;
  }

  .file-actions {
    display: flex;
    gap: 8px;
  }

  .download-row {
    display: flex;
    align-items: stretch;
    overflow: hidden;
    border: 1px solid var(--c-border);
    border-radius: var(--rounded);
    background: var(--c-white);
    transition: border-color var(--transition-normal) ease;
  }

  .download-row:focus-within {
    border-color: var(--c-brand);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--c-brand) 30%, transparent);
  }

  .download-row input {
    flex: 1;
    min-width: 0;
    padding: 8px 12px;
    border: none;
    background: transparent;
    color: var(--c-black);
    font-size: var(--text-lg);
    outline: none;
  }

  .download-row .extension {
    align-self: center;
    padding-right: 12px;
    color: var(--c-darkgrey);
    font-size: var(--text-lg);
  }

  /* --- Figures and data: one grouped list --- */
  .option-list {
    margin: 0;
    padding: 0;
    list-style: none;
    overflow: hidden;
    border: 1px solid var(--c-border);
    border-radius: var(--rounded-md);
    background: var(--c-white);
  }

  /* Apart from the list it follows; the link in the app's one accent. */
  .cite {
    margin-top: 12px;
  }

  .cite a {
    color: var(--c-info);
    text-underline-offset: 2px;
  }

  li + li {
    border-top: 1px solid var(--c-border);
  }

  .option {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
    width: 100%;
    padding: 10px 16px;
    border: none;
    background: none;
    font: inherit;
    text-align: left;
    cursor: pointer;
  }

  .option::after {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--c-black);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--transition-fast) var(--ease-standard);
  }

  .option:hover::after {
    opacity: var(--state-hover);
  }

  .option:active::after {
    opacity: var(--state-pressed);
  }

  .option:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }

  .option-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }

  .option-title {
    color: var(--c-black);
    font-size: var(--text-md);
    font-weight: 500;
  }

  .option-format,
  .option-subtitle {
    color: var(--c-darkgrey);
    font-size: var(--text-sm);
  }

  .option-format {
    flex-shrink: 0;
  }

  .option-subtitle {
    line-height: var(--leading-normal);
    text-wrap: pretty;
  }
</style>
