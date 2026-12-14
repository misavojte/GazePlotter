<script lang="ts">
  import { HelpText } from '$lib/modals'
  import { getGazePlotterSession } from '$lib/session'
  import PickSeveral from '$lib/shared/components/steps/PickSeveral.svelte'
  import { pickStep } from '$lib/shared/components/steps/pick'
  import type { Step } from '$lib/shared/components/steps/step'
  import CsvFile, { CsvFileChoices, csvFileStep } from '../shared/CsvFile.svelte'
  import ExportShell from '../shared/ExportShell.svelte'
  import { plural, stimuliWord } from '$lib/data/library/format'
  import { getStimuliOptions } from '$lib/plots/shared'
  import { getEventChannels, getEventsSelections } from '$lib/data/engine'
  import { defaultStimulusSelection, stimulusItems } from '../shared/stimuli'
  import { defaultParticipantSelection, participantItems, participantSelections } from '../shared/participants'

  const { engine, exportService, workspaceFile } = getGazePlotterSession()

  // Named after the dataset, as the workspace and analysis exports are.
  const fileName = `${workspaceFile.suggestedName}-EventData`
  const file = new CsvFileChoices()

  const stimuli = stimulusItems(engine)
  const participants = participantItems(engine)
  const participantChips = participantSelections(engine)
  // Channels by name across the visible stimuli, in first-seen
  // order: the same displayed name is the same channel everywhere.
  const channels = (() => {
    const names = new Set<string>()
    for (const { value } of getStimuliOptions(engine)) {
      for (const channel of getEventChannels(engine, Number(value))) names.add(channel.name)
    }
    return Array.from(names, name => ({ key: name, name }))
  })()
  // Event selections hold displayed names; a chip covers the ones present here.
  const channelChips = getEventsSelections(engine)
    .map(s => ({ id: s.id, name: s.name, members: s.members.filter(name => channels.some(c => c.key === name)) }))
    .filter(chip => chip.members.length > 0)

  let pickedStimuli = $state(defaultStimulusSelection(engine))
  let pickedParticipants = $state(defaultParticipantSelection(engine))
  let pickedChannels = $state(channels.map(c => c.key))

  const steps = $derived<Step[]>([
    pickStep({ id: 'stimuli', title: 'Stimuli', one: 'stimulus', skip: true }, stimuli, pickedStimuli),
    pickStep({ id: 'participants', title: 'Participants', one: 'participant', skip: true }, participants, pickedParticipants, participantChips),
    pickStep({ id: 'channels', title: 'Events', one: 'event', skip: true }, channels, pickedChannels, channelChips),
    csvFileStep(file),
    { id: 'check', title: 'Check and export', answer: null, missing: null, check: true },
  ])

  // What the export writes, and its columns: one file each leaves out stimulus and participant.
  const checkSentence = $derived(
    `The occurrences of ${plural(pickedChannels.length, 'event', 'events')} on ${stimuliWord(pickedStimuli.length)} and ${plural(pickedParticipants.length, 'participant', 'participants')} go into ${
      file.exportType === 'csv' ? 'one CSV file' : 'a ZIP with one CSV file per participant and stimulus'
    }.`
  )
  const columns = $derived([...(file.exportType === 'csv' ? ['stimulus', 'participant'] : []), 'eventName', 'start', 'duration'])

  const handleExport = () =>
    exportService.exportEventData({
      fileName,
      stimulusIds: new Set(pickedStimuli),
      participantIds: new Set(pickedParticipants),
      // Every channel ticked = no filter: every event is exported.
      channelNames: pickedChannels.length === channels.length ? undefined : new Set(pickedChannels),
      ...file.commit(),
    })
</script>

{#snippet body(id: string)}
  {#if id === 'stimuli'}
    <PickSeveral items={stimuli} picked={pickedStimuli} many="stimuli" onchange={next => (pickedStimuli = next)} />
  {:else if id === 'participants'}
    <PickSeveral items={participants} picked={pickedParticipants} many="participants" selections={participantChips} onchange={next => (pickedParticipants = next)} />
  {:else if id === 'channels'}
    <PickSeveral items={channels} picked={pickedChannels} many="events" selections={channelChips} onchange={next => (pickedChannels = next)} />
  {:else if id === 'file'}
    <CsvFile {file}>
      <HelpText>
        Names: "Displayed" uses your event names, with events joined into one counted as one, and includes events made
        by pairing start and end events (what you see). "Imported" uses the original event names with no grouping and
        leaves out paired events.
      </HelpText>
    </CsvFile>
  {:else if id === 'check'}
    <p>{checkSentence}</p>
    <HelpText>
      Columns: {columns.join(', ')}. Times are in milliseconds; a duration of 0 marks an instant event.{file.exportType === 'csv'
        ? ' The file can be imported again as an event file alongside its eye-tracking data.'
        : ''}
    </HelpText>
  {/if}
{/snippet}

<ExportShell
  exportLabel="Export events"
  onExport={handleExport}
  {steps}
  {body}
/>
