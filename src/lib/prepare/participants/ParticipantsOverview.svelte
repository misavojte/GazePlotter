<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { getStimuli } from '$lib/data/engine'
  import { recordedOn } from '$lib/data/library/participantSummary'
  import Button from '$lib/shared/components/Button.svelte'
  import Figure from '../kit/Figure.svelte'
  import type { ParticipantLibraryUi } from './participantUi.svelte'
  import VariableRows from './VariableRows.svelte'
  import { EXAMPLES, UNKNOWN, allStimuli, dotWords, fitFigure, recordedSection, rowLabels, unknownSection, variableSection, type FigureSection } from './variableFigure'

  /**
   * The Participants library's right side while its list shows: who took
   * part, a dot for each participant the list shows (`ui.listed`). A section
   * for each variable says who has which value (without one, the way to add
   * a table), and the last one who was recorded on what.
   */
  interface Props {
    ui: ParticipantLibraryUi
  }

  let { ui }: Props = $props()
  const { engine } = getGazePlotterSession()
  let width = $state(0)

  const stimuli = $derived.by(() => {
    void ui.version
    if (!engine.metadata) return []
    const cells = untrack(() => engine.cells)
    return cells ? getStimuli(engine).map(s => ({ id: s.id, name: s.name, by: recordedOn(cells, s.id) })) : []
  })

  const view = $derived.by(() => {
    const { variables, listed, items } = ui
    const each = variables.length === 0
    const fit = fitFigure(items.length, width, [...(each ? EXAMPLES : []), ...variables.flatMap(v => rowLabels(v)), ...(each ? [] : [allStimuli(stimuli.length)]), ...(each || stimuli.some(s => s.by.size < items.length) ? stimuli.map(s => s.name) : [])])
    return { fit, sections: [...(each ? [unknownSection(fit, listed)] : []), ...variables.map(v => variableSection(fit, v, listed, items)), recordedSection(fit, stimuli, listed, each)] }
  })
</script>

{#snippet under(section: FigureSection)}
  {#if section.key === UNKNOWN}<div class="add"><Button variant="primary" onclick={() => ui.startTable()}>Add a table…</Button></div>{/if}
{/snippet}

<Figure title={ui.group?.label ?? 'Who took part'} lead={ui.listed.length === 0 ? 'No participant matches.' : dotWords(view.sections)}>
  <!-- Measured beside the rows, not around them: their height follows from this width. -->
  <div bind:clientWidth={width}></div>
  {#if width > 0 && ui.listed.length > 0}<VariableRows {ui} sections={view.sections} fit={view.fit} {under} />{/if}
</Figure>

<style>
  .add {
    padding: 12px 0 4px;
  }
</style>
