<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import { getStimulus } from '$lib/data/engine'
  import type { SurfaceGroup } from '$lib/data/library/surfaces'
  import { count, stimuliWord } from '$lib/data/library/format'
  import InputRadio from '$lib/shared/components/InputRadio.svelte'
  import SegmentedControl from '$lib/shared/components/SegmentedControl.svelte'
  import PickSeveral from '$lib/shared/components/steps/PickSeveral.svelte'
  import type { Step } from '$lib/shared/components/steps/step'
  import TaskScreen from '../kit/TaskScreen.svelte'
  import type { StimulusLibraryUi } from '../colouredLibraryUi'
  import type { AnotherScreenTask } from './anotherScreen.svelte'
  import ScreenFields from './ScreenFields.svelte'
  import { peopleWord, screenName } from './surfaceWords'

  /**
   * Some were on another screen: what was on it, stimuli or people, then
   * which screen it was (one the study has, or its size typed). People
   * whose own recording states its screen cannot move: the tracker knows.
   * The right side shows both screens with what stays and what moves.
   */
  interface Props {
    ui: StimulusLibraryUi
    task: AnotherScreenTask
    groups: readonly SurfaceGroup[]
  }

  let { ui, task, groups }: Props = $props()
  const { engine } = getGazePlotterSession()

  const items = $derived.by(() => {
    const cells = engine.cells
    const ids = [...new Set(task.trials.map(([s, p]) => (task.by === 'stimuli' ? s : p)))]
    if (task.by === 'stimuli') return ids.map(id => ({ key: id, name: getStimulus(engine, id).name }))
    return ids.map(id => {
      const recorded = cells !== null && task.trials.some(([s, p]) => p === id && cells.surface(s, p)?.pxFrom === 'tracker')
      return { key: id, name: engine.metadata?.participants.itemName[id] ?? '', reason: recorded ? 'The tracker recorded their screen' : null }
    })
  })
  const word = (n: number) => (task.by === 'stimuli' ? stimuliWord(n) : peopleWord(n))
  /** The screens they could be on instead: every other one the study has. */
  const others = $derived(groups.filter(g => g.kind === 'screen' && g.px && !g.unknown && !g.trials.some(([s, p]) => s === task.trials[0][0] && p === task.trials[0][1])))
  const change = $derived(task.change(groups))
  const steps = $derived<Step[]>([
    {
      id: 'what',
      title: 'What was on it?',
      answer: task.picked.length > 0 ? word(task.picked.length) : null,
      missing: task.picked.length === 0 ? 'Tick at least one.' : task.picked.length === items.length ? 'All are ticked: change the screen on its page instead.' : null,
    },
    { id: 'screen', title: 'Which screen was it?', answer: null, missing: null, check: true },
  ])

  function commit() {
    if (!change) return
    const [first] = task.moving
    if (!ui.run({ kind: 'screen', change }, { stay: true }).ok) return
    ui.leaveTask()
    ui.showScreen({ view: 'surface', at: first })
  }
</script>

{#snippet body()}
  <SegmentedControl
    showLabel={false}
    label="What was on it"
    options={[
      { value: 'stimuli', label: 'Stimuli' },
      { value: 'people', label: 'People' },
    ]}
    value={task.by}
    onchange={e => {
      task.by = e.detail === 'people' ? 'people' : 'stimuli'
      task.picked = []
    }}
  />
  {#key task.by}
    <PickSeveral {items} picked={task.picked} many={task.by === 'stimuli' ? 'stimuli' : 'people'} onchange={next => (task.picked = next)} />
  {/key}
{/snippet}

{#snippet check()}
  <InputRadio
    layout="list"
    ariaLabel="Which screen was it"
    options={[...others.map(g => ({ value: g.key, label: screenName(g) })), { value: '', label: others.length > 0 ? 'Another size' : 'This size' }, { value: 'unknown', label: 'None: seen through glasses, or not known' }]}
    value={task.to ?? ''}
    onchange={e => (task.to = e.detail === '' ? null : e.detail)}
  />
  {#if task.to === null}
    <ScreenFields values={task.typed} onchange={values => (task.typed = { ...task.typed, ...values })} />
  {/if}
{/snippet}

<TaskScreen
  title="Another screen"
  {steps}
  {body}
  {check}
  place={task.place}
  note={change ? null : 'Type its size in pixels.'}
  commitLabel="Move {count(task.picked.length)}"
  canCommit={change !== null}
  holds={task.picked.length > 0 ? 'picks' : null}
  guard={ui.guard}
  oncancel={() => ui.cancelTask()}
  oncommit={commit}
/>
