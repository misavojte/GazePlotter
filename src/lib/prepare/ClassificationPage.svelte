<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import { CLASSIFIERS } from '$lib/data/eyeMovements/methods'
  import type { Classifier, ClassifierMethod } from '$lib/data/eyeMovements/setting'
  import { count } from '$lib/data/library/format'
  import { importModal } from '$lib/modals/import/import/definition'
  import InputRadio from '$lib/shared/components/InputRadio.svelte'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import PaneTable from '$lib/workspace/pane/PaneTable.svelte'
  import ProgressRing from '$lib/workspace/ProgressRing.svelte'
  import Screen from './kit/Screen.svelte'
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'
  import { canDo, choiceValue, choices, presetSetting, recordingLines, type ClassificationState, type LineAction } from './classification'
  import { I2mcValuesTask, IvtValuesTask, type EyeMovementLibraryUi } from './eyeMovementUi.svelte'

  /**
   * Who classifies the study's eye movements, in place of the Eye movements
   * list: one row per choice (the files, each preset of each method, each
   * method's custom values, which open its values task); the lines that are
   * true of the recordings now, each with its action where one exists; what
   * GazePlotter could do when no recording can be classified; and the
   * methods paragraph to copy. A pick applies at once, one undo step.
   */
  interface Props {
    ui: EyeMovementLibraryUi
    view: ClassificationState
    /** Opens the screen's page in Stimuli, where the screen's size and the viewing distance give visual angle. */
    onscreen: () => void
  }

  let { ui, view, onscreen }: Props = $props()
  const { engine, modalState } = getGazePlotterSession()

  /** Where the gaze samples are told apart in an export (the docs). */
  const EXPORT_DOCS = 'https://gazeplotter.com/docs/upload-data/tobii-pro-lab#gaze-samples'

  const study = $derived(view.study)
  const rows = $derived(choices(study))
  /** The lit row, derived from the setting: never stored. */
  const lit = $derived(choiceValue(study.setting))
  const recordings = $derived(recordingLines(study, { progress: engine.classifyProgress, failure: engine.classifyFailure }))
  const can = $derived(canDo(study))

  function choose(value: string) {
    const pick = rows.find(r => r.value === value)?.pick
    if (!pick) return
    if (pick.kind === 'files') ui.run({ kind: 'classification', classification: null }, { stay: true })
    else if (pick.kind === 'preset') ui.run({ kind: 'classification', classification: pick.setting }, { stay: true })
    else values(pick.method)
  }

  /** The values task of `method`, from the study's values when it is lit, else from its first preset; or filled with `setting`. */
  function values(method: ClassifierMethod, setting: Classifier | null = null) {
    const from = setting ?? (study.setting?.method === method ? $state.snapshot(study.setting) : presetSetting(method, Object.keys(CLASSIFIERS[method].presets)[0]))
    ui.start(from.method === 'ivt' ? new IvtValuesTask(from.params) : new I2mcValuesTask(from.params))
  }

  function act(does: LineAction) {
    const setting = study.setting
    switch (does.kind) {
      case 'retry':
        engine.retryClassify()
        return
      case 'again':
        if (setting) ui.run({ kind: 'classification', classification: { ...$state.snapshot(setting), version: CLASSIFIERS[setting.method].version } }, { stay: true })
        return
      case 'records':
        void modalState.push(importModal, { records: true })
        return
      case 'screen':
        onscreen()
        return
      case 'compare':
        ui.compareWithRow(does.value)
        return
      case 'values':
        values(does.setting.method, does.setting)
    }
  }

  function copyMethods() {
    const text = study.sources.methods
    let written: Promise<void>
    try {
      written = navigator.clipboard.writeText(text)
    } catch (error) {
      written = Promise.reject(error)
    }
    written.then(
      () => ui.notices.addSuccess('Methods text copied.'),
      () => ui.notices.addWarning('Could not copy to the clipboard')
    )
  }
</script>

<Screen back={{ label: 'Eye movements', onselect: () => ui.closePage() }} current="Classification">
  <PaneSection>
    {#key lit}
      <InputRadio layout="list" legend="Eye movements come from" options={rows} value={lit} onchange={event => choose(event.detail)} />
    {/key}
    {#if study.setting}
      {const method = $derived(study.setting.method)}
      <div class="change"><PaneEditLink flush onclick={() => values(method)}>Change values…</PaneEditLink></div>
    {/if}
  </PaneSection>

  {#if recordings.lines.length > 0}
    <PaneSection title="Recordings">
      <div class="lines">
        {#each recordings.lines as line (line.key)}
          <div class={['line', line.warn && 'warn']}>
            {#if line.fraction !== undefined}
              <span class="progress" aria-live="polite">
                <ProgressRing fraction={line.fraction} phase="classify" label="Classifying eye movements" />
                <span>{line.text}</span>
              </span>
            {:else}
              <span>{line.text}</span>
            {/if}
            {#if line.action}
              {const does = $derived(line.action.does)}
              <PaneEditLink onclick={() => act(does)}>{line.action.words}</PaneEditLink>
            {/if}
          </div>
          {#if line.key === 'sources'}
            <div class="table">
              <PaneTable label="Sources and their recordings" columns={['Source', 'Recordings']} groups={[{ rows: recordings.sources.map(r => ({ cells: [r.name, count(r.recordings)] })) }]} />
            </div>
          {/if}
        {/each}
      </div>
    </PaneSection>
  {/if}

  {#if can}
    <PaneSection title="What GazePlotter can do">
      <div class="methods">
        <p>{can.text}</p>
        <div class="links">
          {#if can.screen}<PaneEditLink flush onclick={() => act({ kind: 'screen' })}>Set the screen and distance…</PaneEditLink>{/if}
          {#if can.records}<PaneEditLink flush onclick={() => act({ kind: 'records' })}>Import records</PaneEditLink>{/if}
          <PaneEditLink flush onclick={() => window.open(EXPORT_DOCS, '_blank', 'noopener')} title="Opens the docs in a new tab">Exporting gaze samples</PaneEditLink>
        </div>
      </div>
    </PaneSection>
  {/if}

  {#if study.sources.methods}
    <PaneSection title="Methods">
      <div class="methods">
        <p>{study.sources.methods}</p>
        <PaneEditLink flush onclick={copyMethods} title="Copy the methods paragraph">Copy</PaneEditLink>
      </div>
    </PaneSection>
  {/if}
</Screen>

<style>
  .change {
    padding: 4px 0 0;
  }
  .lines {
    display: flex;
    flex-direction: column;
    gap: 8px;
    font-size: var(--text-md);
    line-height: 20px;
    color: var(--c-black);
  }
  .line {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
  }
  .line.warn {
    color: var(--c-warning);
  }
  .progress {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .table {
    margin: 0 0 4px;
  }
  .methods {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 6px;
    font-size: var(--text-md);
    line-height: 20px;
    color: var(--c-black);
  }
  .methods p {
    margin: 0;
  }
  .links {
    display: flex;
    flex-wrap: wrap;
    gap: 0 16px;
  }
</style>
