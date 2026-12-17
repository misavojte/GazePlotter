<script lang="ts">
  import PaneFactRow from '$lib/workspace/pane/PaneFactRow.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { getStimuli } from '$lib/data/engine'
  import { count, plural } from '$lib/data/library/format'
  import { formatPlaybackTime } from '$lib/shared/format'
  import { participantRecordings } from '$lib/data/library/participantSummary'
  import type { NamedItem } from '$lib/data/library/namedItems'
  import Library from './kit/Library.svelte'
  import ItemPage, { namedPage } from './kit/ItemPage.svelte'
  import RowText from './kit/RowText.svelte'
  import type { JoinPreview } from './kit/libraryUi.svelte'
  import NameField from './kit/NameField.svelte'
  import ParticipantRecordings from './ParticipantRecordings.svelte'
  import type { ParticipantLibraryUi } from './participants/participantUi.svelte'
  import ParticipantsOverview from './participants/ParticipantsOverview.svelte'
  import VariableFigure from './participants/VariableFigure.svelte'
  import VariablePage from './participants/VariablePage.svelte'
  import AddTableTask from './AddTableTask.svelte'
  import TableFigure from './TableFigure.svelte'
  import type { TableTask } from './tableTask.svelte'
  import Table2 from 'lucide-svelte/icons/table-2'
  import { estimateTextWidth } from '$lib/shared/textMeasure'
  import { isGrouping } from './participants/variableFigure'

  /**
   * The Participants library in the kit's library shell. On the left the
   * list, each row with what is known about the participant; a participant's
   * page, a field for each variable; or a variable's page. On the right who
   * took part, the participant's recordings, or the variable's groups. Its own
   * task, Add a table, shows on the right which row goes to whom.
   */
  interface Props {
    ui: ParticipantLibraryUi
  }

  let { ui }: Props = $props()
  const { engine } = getGazePlotterSession()
  const label = 'Participants'
  /** More values than this are typed without offers. */
  const MOST_OFFERED = 12
  /** A longer variable's name is cut off beside its field, and stands whole on its hover. */
  const LABEL_WIDTH = 112
  const lit = $derived(ui.pointed?.size === 1 ? [...ui.pointed][0] : null)
  const variable = $derived(ui.variable)
  /** What a phone's button opens. */
  const dataName = $derived(ui.task?.kind === 'table' ? (ui.task.table ? 'which row goes to whom' : 'an example') : variable ? (isGrouping(variable) ? 'the groups' : 'the values') : ui.place.key === 'list' ? 'who took part' : 'recordings')

  /** The open participant's page facts: on how many stimuli they were recorded, and for how long in all. */
  const recorded = $derived.by(() => {
    void ui.version
    const cells = engine.cells
    const shown = ui.shown
    if (!shown || !engine.metadata || !cells) return null
    const ids = getStimuli(engine).map(s => s.id)
    const on = participantRecordings(cells, shown.id, ids).filter(r => r !== null)
    return { on: on.length, of: ids.length, ms: on.reduce((sum, r) => sum + (r.end - r.start), 0) }
  })
</script>

{#snippet row(item: NamedItem)}
  <RowText name={item.name} parts={item.parts.length} second={ui.valuesLine(item.id)} />
{/snippet}

{#snippet page(item: NamedItem)}
  <ItemPage {...namedPage(ui, item, label, [])}>
    {#snippet fields()}
      {#each ui.variables as v (v.id)}
        <div class="known">
          <div class="field">
            <NameField
              value={v.of.get(item.id)?.name ?? ''}
              label={v.name}
              definition={estimateTextWidth(v.name, 13) > LABEL_WIDTH ? v.name : undefined}
              clearable
              placeholder="no value"
              suggestions={v.levels.length <= MOST_OFFERED ? v.levels.map(l => l.name) : []}
              stamp={ui.confirmFor(`value:${v.id}`)}
              oncommit={text => ui.setValue(item.id, v, text)}
            />
          </div>
          {#if ui.isOdd(v, item.id)}<span class="odd">not a number</span>{/if}
        </div>
      {/each}
    {/snippet}
    {#snippet facts()}
      {@const selections = ui.selections.list.filter(s => s.rows.includes(item.id)).map(s => s.name)}
      {#if recorded}
        <PaneFactRow label="Recorded on" lines={[`${count(recorded.on)} of ${plural(recorded.of, 'stimulus', 'stimuli')}`]} />
        <PaneFactRow label="Recorded for" lines={[formatPlaybackTime(recorded.ms)]} />
      {/if}
      {#if item.parts.length === 1 && item.parts[0].originalName !== item.name}
        <PaneFactRow label="Name in your file" lines={[item.parts[0].originalName]} />
      {/if}
      {#if selections.length > 0}
        <PaneFactRow label="In selections" lines={[selections.join(', ')]} wrap />
      {/if}
    {/snippet}
  </ItemPage>
{/snippet}

{#snippet data(item: NamedItem)}
  <ParticipantRecordings participants={[item.id]} title="Recordings of {item.name}" />
{/snippet}

{#snippet overview()}
  <ParticipantsOverview {ui} />
{/snippet}

{#snippet variablePage()}
  {#if variable}<VariablePage {ui} {variable} back={label} />{/if}
{/snippet}

{#snippet variableFigure()}
  {#if variable}<VariableFigure {ui} {variable} />{/if}
{/snippet}

{#snippet ownTask(task: TableTask)}
  {#key task}<AddTableTask {ui} {task} />{/key}
{/snippet}

{#snippet taskView(task: TableTask)}
  <TableFigure {ui} {task} />
{/snippet}

{#snippet joinView(join: JoinPreview)}
  {@const ids = [...(join.into === null ? [] : [join.into]), ...join.ids.filter(id => id !== join.into)]}
  {#if ids.length > 1}
    <ParticipantRecordings participants={ids} title="{ids.map(id => ui.item(id)?.name ?? '').join(' and ')} as one participant" />
  {:else}
    {@render overview()}
  {/if}
{/snippet}

<Library
  {ui}
  {label}
  {row}
  rowSize={ui.variables.length > 0 ? 'tall' : 'regular'}
  {page}
  {data}
  {overview}
  {joinView}
  menu={[{ label: 'Add a table…', icon: Table2, onAction: () => ui.startTable() }]}
  {ownTask}
  {taskView}
  screenView={variablePage}
  pane={variable && ui.task === null ? variableFigure : undefined}
  paneLabel={variable?.name}
  {lit}
  onhover={id => ui.point(id === null ? null : [id])}
  {dataName}
/>

<style>
  .known {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .field {
    flex: 1;
    min-width: 0;
  }
  .odd {
    flex: none;
    font-size: var(--text-sm);
    font-weight: 500;
    color: var(--c-warning);
  }
</style>
