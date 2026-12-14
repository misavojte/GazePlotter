<script lang="ts">
  import { untrack } from 'svelte'
  import { maskOf } from '$lib/data/capabilities'
  import { HelpText } from '$lib/modals'
  import { getGazePlotterSession } from '$lib/session'
  import { getAllCategories, getCategoriesSelections, itemsHeld } from '$lib/data/engine'
  import PickSeveral from '$lib/shared/components/steps/PickSeveral.svelte'
  import { pickStep } from '$lib/shared/components/steps/pick'
  import type { Step } from '$lib/shared/components/steps/step'
  import CsvFile, { CsvFileChoices, csvFileStep } from '../shared/CsvFile.svelte'
  import ExportShell from '../shared/ExportShell.svelte'
  import { plural, stimuliWord } from '$lib/data/library/format'
  import { aoiItems, aoiSelections, defaultAoiSelection, tickedAoiNames } from '../shared/aois'
  import { defaultStimulusSelection, stimulusItems } from '../shared/stimuli'
  import { defaultParticipantSelection, participantItems, participantSelections } from '../shared/participants'

  const GAZE_POSITIONS = maskOf(['gazePositions'])

  export interface Props {
    /** Prefill: one stimulus, and a selection's members or one participant. */
    stimulusId?: number
    participantSelectionId?: number
    participantId?: number
    /** Prefill: a plot's AOI selection ticks its AOIs. */
    aoiSelectionId?: number
  }

  let { stimulusId, participantSelectionId, participantId, aoiSelectionId }: Props = $props()
  const { engine, exportService, workspaceFile } = getGazePlotterSession()
  // Named after the dataset, as the workspace and analysis exports are.
  const fileName = `${workspaceFile.suggestedName}-SegmentedData`
  const file = new CsvFileChoices()

  const stimuli = stimulusItems(engine)
  const participants = participantItems(engine)
  const participantChips = participantSelections(engine)
  // Eye-movement types by id, picked as strings like every pick; a type joined
  // from several names in the file lists them.
  const categoryTable = engine.metadata?.categories
  const categories = getAllCategories(engine).map(c => {
    const names = categoryTable ? categoryTable.partsOf(c.id).map(p => categoryTable.partName[p]).filter(n => n !== c.name) : []
    return { key: c.id.toString(), name: c.name, detail: names.length > 0 ? `In the file: ${names.join(', ')}` : null }
  })
  // A selection holds type rows; it picks the types they count for.
  const categoryChips = getCategoriesSelections(engine)
    .filter(s => s.members.length > 0)
    .map(s => ({ id: s.id, name: s.name, members: categoryTable ? [...itemsHeld(categoryTable, s.members)].map(id => id.toString()) : [] }))

  // Prefill props seed the picks once; they don't bind them.
  let pickedStimuli = $state(untrack(() => defaultStimulusSelection(engine, stimulusId)))
  let pickedParticipants = $state(
    untrack(() => (participantId != null ? [participantId.toString()] : defaultParticipantSelection(engine, participantSelectionId)))
  )
  let pickedCategories = $state(categories.map(c => c.key))

  // Unticked AOIs leave the AOI column, as an AOI selection does in a plot.
  // Lists the chosen stimuli's AOIs; picks span every AOI.
  const aois = $derived(aoiItems(engine, pickedStimuli))
  const aoiChips = $derived(aoiSelections(engine, aois))
  let pickedAois = $state(untrack(() => defaultAoiSelection(engine, aoiItems(engine), aoiSelectionId)))
  const setAois = (next: string[]) => (pickedAois = [...pickedAois.filter(k => !aois.some(i => i.key === k)), ...next])

  const steps = $derived<Step[]>([
    pickStep({ id: 'stimuli', title: 'Stimuli', one: 'stimulus', skip: true }, stimuli, pickedStimuli),
    pickStep({ id: 'participants', title: 'Participants', one: 'participant', skip: true }, participants, pickedParticipants, participantChips),
    pickStep({ id: 'categories', title: 'Eye-movement types', one: 'eye-movement type', skip: true }, categories, pickedCategories, categoryChips),
    ...(aois.length > 0 ? [pickStep({ id: 'aois', title: 'AOIs', one: 'AOI', skip: true }, aois, pickedAois, aoiChips)] : []),
    csvFileStep(file),
    { id: 'check', title: 'Check and export', answer: null, missing: null, check: true },
  ])

  // What the export writes, and its columns: one file each leaves out stimulus and participant.
  const checkSentence = $derived(
    `The segments of ${plural(pickedCategories.length, 'eye-movement type', 'eye-movement types')} on ${stimuliWord(pickedStimuli.length)} and ${plural(pickedParticipants.length, 'participant', 'participants')} go into ${
      file.exportType === 'csv' ? 'one CSV file' : 'a ZIP with one CSV file per participant and stimulus'
    }.`
  )
  const columns = $derived([
    ...(file.exportType === 'csv' ? ['stimulus', 'participant'] : []),
    'timestamp',
    'duration',
    'eyemovementtype',
    'AOI',
    ...(engine.capable(GAZE_POSITIONS) ? ['x', 'y'] : []),
    'classifiedby',
  ])

  const handleExport = () =>
    exportService.exportSegmentedData({
      fileName,
      stimulusIds: new Set(pickedStimuli),
      participantIds: new Set(pickedParticipants),
      filterCategoryIds: new Set(pickedCategories.map(Number)),
      keepAoiNames: tickedAoiNames(aois, pickedAois),
      ...file.commit(),
    })
</script>

{#snippet body(id: string)}
  {#if id === 'stimuli'}
    <PickSeveral items={stimuli} picked={pickedStimuli} many="stimuli" onchange={next => (pickedStimuli = next)} />
  {:else if id === 'participants'}
    <PickSeveral items={participants} picked={pickedParticipants} many="participants" selections={participantChips} onchange={next => (pickedParticipants = next)} />
  {:else if id === 'categories'}
    <PickSeveral items={categories} picked={pickedCategories} many="eye-movement types" selections={categoryChips} onchange={next => (pickedCategories = next)} />
  {:else if id === 'aois'}
    <HelpText>Every segment stays in the file; unticked AOIs leave its AOI column, so a segment only on them reads as no AOI.</HelpText>
    <PickSeveral items={aois} picked={pickedAois} many="AOIs" selections={aoiChips} onchange={setAois} />
  {:else if id === 'file'}
    <CsvFile {file}>
      <HelpText>
        Names: "Displayed" uses your renamed eye-movement type and AOI names and merges AOIs grouped under the same name
        (what you see). "Imported" uses the original names with no grouping and lists every AOI a segment references.
      </HelpText>
    </CsvFile>
  {:else if id === 'check'}
    <p>{checkSentence}</p>
    <HelpText>
      Columns: {columns.join(', ')}. The AOI column holds names separated by a vertical bar.{engine.capable(GAZE_POSITIONS)
        ? ' Segments without coordinates keep x and y empty.'
        : ''} The classifiedby column names who classified each recording's eye movements.
    </HelpText>
  {/if}
{/snippet}

<ExportShell
  exportLabel="Export Segments"
  onExport={handleExport}
  {steps}
  {body}
/>
