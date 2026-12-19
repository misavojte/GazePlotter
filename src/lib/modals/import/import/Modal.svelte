<script lang="ts">
  import { untrack } from 'svelte'
  import Upload from 'lucide-svelte/icons/upload'
  import FileText from 'lucide-svelte/icons/file-text'
  import Folder from 'lucide-svelte/icons/folder'
  import TriangleAlert from 'lucide-svelte/icons/triangle-alert'
  import { Button } from '$lib/shared/components'
  import { getGazePlotterSession } from '$lib/session'
  import { fromUrl } from '$lib/session/loaders'
  import type { ExampleData } from '$lib/session/session'
  import SupportedInputs from '$lib/shared/SupportedInputs.svelte'
  import PaneTable, { type PaneTableGroup, type PaneTableRow } from '$lib/workspace/pane/PaneTable.svelte'
  import { FileDropTarget } from '$lib/workspace/fileDrop.svelte'
  import { overlapReport } from '$lib/data/ingest/overlapReport'
  import { countText, formatDuration, formatFileSize } from '$lib/shared/format'
  import { buildImportRecord, frameScenes, headline as headlineOf, type ImportEntry } from './importRecord'

  /**
   * Import: load data (files, a link, an example), then where the loaded
   * data came from and what was left out. Files dropped anywhere on the
   * dialog load. Every load closes it: its progress shows on the workspace.
   */
  interface Props {
    /** Opened at the import records (the Current data fold open): a page that points at the columns an import left out. */
    records?: boolean
  }

  let { records = false }: Props = $props()
  const { ingest, engine, modalState, examples } = getGazePlotterSession()

  const hasData = $derived(engine.hasValidData)
  /** The Current data fold is open: only then are the AOI overlaps counted. */
  let foldOpen = $state(untrack(() => records))
  // Read from the current AOIs, never saved: a recount from the worker or an
  // AOI edit moves the hit epoch, and the lines follow it.
  const overlaps = $derived.by(() => {
    if (!foldOpen || !hasData) return []
    void engine.hitEpoch
    return overlapReport(engine)
  })
  const record = $derived(
    buildImportRecord(ingest.input, ingest.reads, overlaps, engine.metadata?.dataExclusions ?? [], frameScenes(engine))
  )

  /** A folder is its own pick: a browser picks files or one folder, never both at once. */
  function choose(pick: 'files' | 'folder'): void {
    modalState.close()
    void ingest.openAndLoadFiles(pick)
  }

  // The drop itself goes on to the root, which closes Import and loads (takesFiles).
  const fileDrop = new FileDropTarget()

  let link = $state('')
  let linkRefused = $state(false)
  /** A web address the browser can fetch, or null. */
  function readLink(text: string): string | null {
    try {
      const url = new URL(text.trim())
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null
    } catch {
      return null
    }
  }
  function openLink(event: SubmitEvent): void {
    event.preventDefault()
    const url = readLink(link)
    linkRefused = url === null
    if (url === null) return
    modalState.close()
    void ingest.loadFrom(fromUrl(url), 'link')
  }

  function openExample(example: ExampleData): void {
    modalState.close()
    void ingest.loadFrom(example.load, 'example')
  }

  /** The loaded data in a few words: the workspace, else every read's files. */
  const headline = $derived(headlineOf(record.opened ?? record.sources.flatMap(source => source.files)))

  const excludedRecordings = $derived(
    new Set(record.excluded.map(row => `${row.stimulus}\u0000${row.participant}`)).size
  )
  /** The issue every left-out row shares, said once instead of per row. */
  const oneIssue = $derived(
    record.excluded.every(row => row.issue === record.excluded[0]?.issue) ? (record.excluded[0]?.issue ?? null) : null
  )
  /** A frame recording's rows sit under the scene recording they come from. */
  const excludedGroups = $derived.by((): PaneTableGroup[] => {
    const groups: { heading: string | null; rows: PaneTableRow[] }[] = []
    for (const row of record.excluded) {
      if (groups.length === 0 || groups[groups.length - 1].heading !== row.scene) groups.push({ heading: row.scene, rows: [] })
      groups[groups.length - 1].rows.push({ cells: [row.stimulus, row.participant, ...(oneIssue ? [] : [row.issue]), row.time.toFixed(2)] })
    }
    return groups
  })

  const dateText = (iso: string) =>
    new Date(iso).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
</script>

{#snippet fileList(files: ImportEntry[])}
  <ul class="files">
    {#each files as file, i (i)}
      <li>
        {#if file.files.length > 0}
          <!-- A folder is one row, folded like Current data: its files read open under it. -->
          <details>
            <summary>
              <Folder size={13} strokeWidth={1.75} aria-hidden="true" />
              <span class="name">{file.name}</span>
              <span class="size">{countText(file.files.length, 'file')}, {formatFileSize(file.size)}</span>
            </summary>
            {@render fileList(file.files.map(f => ({ ...f, files: [] })))}
          </details>
        {:else}
          <FileText size={13} strokeWidth={1.75} aria-hidden="true" />
          <span class="name">{file.name}</span>
          <span class="size">{formatFileSize(file.size)}</span>
        {/if}
      </li>
    {/each}
  </ul>
{/snippet}

<div
  class="import"
  role="region"
  aria-label="Import"
  ondragenter={fileDrop.enter}
  ondragover={fileDrop.over}
  ondragleave={fileDrop.leave}
  ondrop={fileDrop.drop}
>
  <section class={['drop', fileDrop.isActive && 'dropping']} aria-label="Drop files to load">
    <span class="mark"><Upload size={22} strokeWidth={1.75} aria-hidden="true" /></span>
    <!-- No promise of what a drop does: the import decides by the files and
         asks where it is not plain (events onto loaded data, unsaved work). -->
    <p class="drop-title">{fileDrop.isActive ? 'Release to load' : 'Drop files or a folder here'}</p>
    <div class="choose">
      <Button variant="primary" onclick={() => choose('files')}>Choose files</Button>
      <span class="folder"><Button onclick={() => choose('folder')}>Choose folder</Button></span>
    </div>
    <div class="formats"><SupportedInputs /></div>
    <!-- Said where the fear is: at the moment files are handed over. -->
    <p class="private">Your files are read in this browser. Nothing is uploaded.</p>
  </section>

  <form class="link" onsubmit={openLink} novalidate>
    <div class="link-head">
      <label for="import-link">From a link</label>
      {#each examples as example (example.name)}
        <button type="button" class="example" onclick={() => openExample(example)}>
          {example.name}
        </button>
      {/each}
    </div>
    <div class="field">
      <input
        id="import-link"
        type="url"
        inputmode="url"
        autocomplete="url"
        spellcheck="false"
        placeholder="https://"
        aria-invalid={linkRefused ? 'true' : undefined}
        aria-describedby={linkRefused ? 'import-link-refused' : undefined}
        bind:value={link}
        oninput={() => (linkRefused = false)}
      />
      <Button type="submit" flush>Open</Button>
    </div>
    {#if linkRefused}
      <p id="import-link-refused" class="refused">Enter a web address</p>
    {/if}
  </form>

  {#if hasData && (record.opened || record.sources.length > 0 || record.excluded.length > 0)}
    <section class="loaded" aria-label="Current data">
      {#if headline}
        <details bind:open={foldOpen}>
          <summary>Current data: {headline}</summary>
          <div class="fold">
            {#if record.opened}
              {#if record.sources.length > 0}<p class="group-title">Workspace</p>{/if}
              {@render fileList(record.opened)}
              {#if record.sources.length === 0}
                <p class="meta">
                  The original export was read before GazePlotter 1.7.0, which kept no record of it.
                </p>
              {/if}
            {/if}
            {#each record.sources as source, i (i)}
              <!-- Several reads: each is titled from its own record, since none says how it joined the study. -->
              {#if record.sources.length > 1}
                <p class="group-title">{source.format}, read {dateText(source.readAt)}</p>
              {:else if record.opened}
                <p class="group-title">Original export</p>
              {/if}
              {@render fileList(source.files)}
              <dl>
                <dt>Format</dt>
                <dd>{source.format}</dd>
                <dt>Read</dt>
                <dd>
                  {dateText(source.readAt)}, in {formatDuration(source.duration)}, by
                  GazePlotter {source.gazePlotterVersion}
                </dd>
                {#each source.details as detail, j (j)}
                  <dt>{detail.label}</dt>
                  <dd>{detail.value}</dd>
                {/each}
              </dl>
            {/each}
            {#if record.overlaps.length > 0}
              <p class="group-title">AOIs that share fixations</p>
              {#each record.overlaps as line, i (i)}
                <p class="meta">{line}</p>
              {/each}
            {/if}
          </div>
        </details>
      {/if}

      {#if record.excluded.length > 0}
        <div class="excluded">
          <h3>
            <TriangleAlert size={14} strokeWidth={2} aria-hidden="true" />
            Not imported ({excludedRecordings})
          </h3>
          <p>{oneIssue ?? 'Start and end markers did not pair.'}</p>
          <PaneTable
            label="Not imported"
            columns={['Stimulus', { label: 'Participant', text: true }, ...(oneIssue ? [] : [{ label: 'Issue', text: true as const }]), 'Marker at / s']}
            groups={excludedGroups}
          />
        </div>
      {/if}
    </section>
  {/if}
</div>

<style>
  .import {
    display: flex;
    flex-direction: column;
    gap: 24px;
    width: min(600px, 100%);
  }

  p {
    margin: 0;
  }

  /* The way in. Neutral at rest; the accent marks the action, and the
     whole box takes it while files are dragged over the dialog. */
  .drop {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    padding: 28px 20px 20px;
    border: 1.5px dashed var(--c-midgrey);
    border-radius: var(--rounded-panel);
    background: var(--c-canvas);
    text-align: center;
    transition:
      border-color var(--transition-fast) ease,
      background-color var(--transition-fast) ease;
  }

  .drop.dropping {
    border-style: solid;
    border-color: var(--c-info);
    background: color-mix(in srgb, var(--c-info) 6%, var(--c-white));
  }

  .mark {
    display: flex;
    color: var(--c-darkgrey);
  }

  .drop-title {
    font-size: var(--text-xl);
    font-weight: 600;
    text-wrap: balance;
  }

  .choose {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 8px;
  }

  /* A list read left to right, centred as a block under the buttons. */
  .formats {
    max-width: 440px;
    margin-top: 6px;
  }

  .private {
    margin: 0;
    font-family: var(--font-small);
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }

  /* Nothing is dropped with a finger, and phone browsers pick no folders: the file button leads. */
  @media (pointer: coarse) {
    .mark,
    .drop-title,
    .folder {
      display: none;
    }

    .drop {
      padding: 16px;
    }
  }

  .link-head {
    display: flex;
    align-items: baseline;
    gap: 12px;
    margin-bottom: 6px;
  }

  .link-head label {
    flex: 1;
    color: var(--c-darkgrey);
    font-size: var(--text-md);
    font-weight: 500;
  }

  /* An example is a link filled in for you: it sits by the link field. */
  .example {
    padding: 0;
    border: none;
    background: none;
    color: var(--c-info);
    font: inherit;
    font-size: var(--text-md);
    font-weight: 500;
    text-decoration: underline;
    text-decoration-color: color-mix(in srgb, var(--c-info) 40%, transparent);
    text-underline-offset: 3px;
    cursor: pointer;
    transition: text-decoration-color var(--transition-fast) ease;
  }

  .example:hover {
    text-decoration-color: currentColor;
  }

  .example:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 2px;
    border-radius: var(--rounded);
  }

  .field {
    display: flex;
  }

  .field input {
    flex: 1;
    min-width: 0;
    height: 34px;
    padding: 4px 10px;
    border: 1px solid var(--c-midgrey);
    border-right: none;
    border-radius: var(--rounded-md) 0 0 var(--rounded-md);
    font: inherit;
    font-size: var(--text-md);
    color: var(--c-black);
  }

  .field input::placeholder {
    color: var(--c-faint);
  }

  .field input:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -1px;
  }

  .field input[aria-invalid='true'] {
    border-color: var(--c-error);
  }

  .refused {
    margin-top: 6px;
    color: var(--c-error);
    font-size: var(--text-sm);
  }

  /* About the loaded data: below one hairline, small and grey. */
  .loaded {
    display: flex;
    flex-direction: column;
    gap: 16px;
    padding-top: 16px;
    border-top: 1px solid var(--c-border);
    color: var(--c-darkgrey);
    font-size: var(--text-sm);
  }

  summary {
    width: fit-content;
    max-width: 100%;
    overflow-wrap: anywhere;
    cursor: pointer;
  }

  summary:hover {
    color: var(--c-black);
  }

  .fold {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 10px;
    padding-left: 14px;
  }

  .group-title {
    color: var(--c-black);
    font-weight: 500;
  }

  .files {
    margin: 0;
    padding: 0;
    list-style: none;
  }

  .files li {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 2px 0;
  }

  /* A folder's row keeps the fold's own marker, like Current data. */
  .files details {
    flex: 1;
    min-width: 0;
  }

  .files summary .name {
    margin: 0 6px 0 4px;
  }

  .files details .files {
    padding-left: 14px;
  }

  .files .name {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
    color: var(--c-black);
  }

  .files .size {
    font-variant-numeric: tabular-nums;
  }

  .meta {
    text-wrap: pretty;
  }

  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 4px 16px;
    margin: 0;
  }

  dd {
    margin: 0;
    color: var(--c-black);
    overflow-wrap: anywhere;
  }

  .excluded h3 {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 0 0 4px;
    color: var(--c-warning);
    font-size: var(--text-md);
    font-weight: 600;
  }

  .excluded p {
    margin-bottom: 8px;
  }
</style>
