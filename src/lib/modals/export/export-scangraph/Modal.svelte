<script lang="ts">
  import { Select } from '$lib/shared/components'
  import InputRadio from '$lib/shared/components/InputRadio.svelte'
  import { HelpText } from '$lib/modals'
  import type { Step } from '$lib/shared/components/steps/step'
  import { getStimuliOptions } from '$lib/plots/shared'
  import { getGazePlotterSession } from '$lib/session'
  import ExportShell from '../shared/ExportShell.svelte'
  import { getParticipantsIds } from '$lib/data/engine'
  import { plural } from '$lib/data/library/format'
  import { SCANGRAPH_NO_AOI, scangraphEncodingWords } from '$lib/data/export/mappers/scangraph'
  import { offeredOptions, paramHelp, shownValue } from '$lib/metrics/core/params'
  import type { NoAoiHandling } from '$lib/metrics/core/noAoi'
  import { DEFAULT_NO_AOI_TREATMENT } from '$lib/data/types'
  import { bitOf } from '$lib/data/capabilities'

  const { engine, exportService, workspaceFile } = getGazePlotterSession()
  // Named after the dataset, as the workspace and analysis exports are.
  const fileName = `${workspaceFile.suggestedName}-ScanGraph`
  const stimulusOptions = getStimuliOptions(engine)
  // The first VISIBLE stimulus, not id 0, which a merge may have folded away.
  let stimulusId = $state(stimulusOptions[0]?.value ?? '0')
  let stringForm = $state('original')
  let noAoiChoice = $state<NoAoiHandling>(SCANGRAPH_NO_AOI.default)

  const STRING_FORM_OPTIONS = [
    { value: 'original', label: 'Original' },
    { value: 'collapsed', label: 'Collapsed' },
  ]

  const stimulusName = $derived(stimulusOptions.find(o => o.value === stimulusId)?.label ?? null)
  // What the chosen stimulus's data can feed (`$lib/data/capabilities`).
  const facts = $derived(engine.bitsOver([parseInt(stimulusId, 10)]))
  const noAoiOptions = $derived(offeredOptions(SCANGRAPH_NO_AOI, facts, []))
  // What the export does: the choice, or Keep where the stimulus cannot have Outside the stimulus.
  const noAoi = $derived(shownValue(SCANGRAPH_NO_AOI, noAoiChoice, noAoiOptions))
  const noAoiName = $derived((engine.metadata?.noAoiTreatment ?? DEFAULT_NO_AOI_TREATMENT).displayedName)
  // The file has one row per participant, on every stimulus.
  const participantCount = getParticipantsIds(engine).length

  const steps = $derived<Step[]>([
    {
      id: 'stimulus',
      title: 'Stimulus',
      answer: stimulusName,
      missing: null,
      skip: true,
    },
    {
      id: 'noAoi',
      title: SCANGRAPH_NO_AOI.label,
      answer: noAoiOptions.find(o => o.value === noAoi)?.label ?? null,
      missing: null,
      skip: true,
    },
    {
      id: 'form',
      title: 'String form',
      answer: stringForm === 'collapsed' ? 'Collapsed' : 'Original',
      missing: null,
      skip: true,
    },
    { id: 'check', title: 'Check and export', answer: null, missing: null, check: true },
  ])

  const handleExport = () =>
    exportService.exportScangraph({
      fileName,
      stimulusId: parseInt(stimulusId, 10),
      collapsed: stringForm === 'collapsed',
      noAoi,
    })
</script>

{#snippet body(id: string)}
  {#if id === 'stimulus'}
    <HelpText>A ScanGraph file covers one stimulus.</HelpText>
    <Select label="Stimulus" options={stimulusOptions} bind:value={stimulusId} />
  {:else if id === 'noAoi'}
    <HelpText>ScanGraph compares the letters in the file. Keep writes a fixation in no AOI as a symbol; Skip leaves it out.</HelpText>
    <InputRadio
      ariaLabel={SCANGRAPH_NO_AOI.label}
      options={noAoiOptions.map(o => ({ value: o.value, label: o.label }))}
      value={noAoi}
      onchange={e => (noAoiChoice = noAoiOptions.find(o => o.value === e.detail)?.value ?? noAoiChoice)}
    />
    <HelpText>{paramHelp(SCANGRAPH_NO_AOI, noAoi, facts)}</HelpText>
  {:else if id === 'form'}
    <HelpText>
      Original keeps one letter per fixation, so repeated fixations in an AOI weigh in; Collapsed folds them and compares
      only the order of visited AOIs.
    </HelpText>
    <InputRadio ariaLabel="Scanpath string form" options={STRING_FORM_OPTIONS} bind:value={stringForm} />
  {:else if id === 'check'}
    <p>
      One text file for {stimulusName ?? 'the stimulus'} holds the {stringForm === 'collapsed' ? 'collapsed' : 'original'} strings of
      {plural(participantCount, 'participant', 'participants')}, for eyetracking.upol.cz/scangraph.
      {scangraphEncodingWords(noAoi, (facts & bitOf('stimulusSize')) !== 0, noAoiName)}
    </p>
  {/if}
{/snippet}

<ExportShell
  exportLabel="Export ScanGraph"
  onExport={handleExport}
  {steps}
  {body}
/>
