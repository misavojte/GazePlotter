<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { CLASSIFIERS, fixOf, methodOf, paramsProblemOf, recordingRefusal, refusalKey, refusedWords, sameRows, startingValues, type Refusal } from '$lib/data/eyeMovements/methods'
  import { sameValue } from '$lib/data/fields'
  import { type ClassifierParams, type ClassifierMethod } from '$lib/data/eyeMovements/setting'
  import type { IvtEyeSelection } from '$lib/data/eyeMovements/ivt/types'
  import InputNumber from '$lib/shared/components/InputNumber.svelte'
  import InputCheck from '$lib/shared/components/InputCheck.svelte'
  import InputText from '$lib/shared/components/InputText.svelte'
  import Select from '$lib/shared/components/Select.svelte'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import TaskScreen from './kit/TaskScreen.svelte'
  import type { ClassificationState } from './classification'
  import type { EyeMovementLibraryUi, I2mcValuesTask, IvtValuesTask, ValuesTask } from './eyeMovementUi.svelte'

  /**
   * A method's values, the Eye movements library's own task: the method's
   * stages in order (I-VT as Olsen's paper, I2MC as Hessels et al. 2017 and
   * the reference implementation), each value with its unit; an optional
   * stage is ticked on by its name (unticked, it keeps its value). The
   * window says how many samples it holds at each rate in the study, the
   * lines under the stages which recordings these values leave to their
   * files, before Run, each with the values that classify them where they
   * are known. Run puts the values as one undo step and returns to the
   * Classification page, which shows the run's progress; Cancel leaves
   * without a change.
   */
  interface Props {
    ui: EyeMovementLibraryUi
    task: ValuesTask
    view: ClassificationState
  }

  let { ui, task, view }: Props = $props()
  const { engine } = getGazePlotterSession()

  const EYES: { value: IvtEyeSelection; label: string }[] = [
    { value: 'average', label: 'Average (one valid eye when the other is not)' },
    { value: 'strictAverage', label: 'Strict average' },
    { value: 'left', label: 'Left' },
    { value: 'right', label: 'Right' },
  ]

  const name = $derived(CLASSIFIERS[task.method].name)
  const next = $derived(task.setting)
  const problem = $derived(paramsProblemOf(next))
  const rates = $derived([...new Set(view.evidence.samples.map(r => r.nominalHz))].sort((a, b) => b - a))
  const windowText = $derived(
    Number.isFinite(next.params.windowUs) && next.params.windowUs > 0
      ? rates
          .map((hz, i) => {
            const n = methodOf(next).windowSamples(next.params, hz)
            return `${n}${i === 0 ? ` ${n === 1 ? 'sample' : 'samples'}` : ''} at ${hz} Hz`
          })
          .join(', ')
      : ''
  )
  const starts = $derived(startingValues(task.method, rates))
  const startValue = $derived((problem === null ? starts.find(s => sameValue(s.params, next.params))?.value : undefined) ?? '')

  /**
   * Which recordings these values leave unclassified, grouped by reason,
   * with the values that classify them. A refusal by the rate is tinted;
   * an eye refusal follows from the eye picked.
   */
  const refused = $derived.by(() => {
    if (problem) return { lines: [], all: false }
    const groups = new Map<string, { reason: Refusal; n: number }>()
    void engine.mediaVersion
    for (const source of untrack(() => engine.gazeSources)) {
      const reason = recordingRefusal(next, source).refusal
      if (!reason) continue
      const key = refusalKey(reason)
      groups.set(key, { reason, n: (groups.get(key)?.n ?? 0) + 1 })
    }
    const total = [...groups.values()].reduce((n, g) => n + g.n, 0)
    const lines = [...groups].map(([key, g]) => {
      const words = refusedWords(g.reason, g.n)
      return { key, text: `${words.why}.${words.fix ? ` ${words.fix}` : ''}`, warn: g.reason.kind !== 'eye', fix: fixOf(next, g.reason) }
    })
    return { lines, all: total === view.evidence.samples.length }
  })

  const unchanged = $derived(sameRows(view.study.setting, next))
  const note = $derived(
    problem
      ? `Check the values: ${problem}.`
      : refused.all
        ? 'No recording would be classified with these values.'
        : unchanged
          ? 'Eye movements come from these values already.'
          : null
  )

  /** After every edit: the values were touched, and the right side compares them. */
  function edited() {
    task.touched = true
    ui.compareSoon()
  }

  const typed = (set: (v: number) => void) => (v: number | undefined) => {
    set(v ?? Number.NaN)
    edited()
  }

  /** Every value from `params`, which are the task's method's, and compares them at once. */
  function fill(params: ClassifierParams[ClassifierMethod]) {
    const copy = structuredClone($state.snapshot(params))
    if (task.method === 'ivt' && 'eye' in copy) task.fill(copy)
    else if (task.method === 'i2mc' && 'cutoffSd' in copy) task.fill(copy)
    ui.compare()
  }

  function start(value: string | string[]) {
    const picked = starts.find(s => s.value === value)
    if (picked) fill(picked.params)
  }

  function commit() {
    if (ui.run({ kind: 'classification', classification: $state.snapshot(next) }, { stay: true }).ok) ui.leaveTask()
  }
</script>

{#snippet number(label: string, unit: string, value: number, set: (v: number) => void, disabled: boolean)}
  <span class="number"><InputNumber compact showLabel={false} {label} {unit} step="any" {disabled} {value} onValueChange={typed(set)} /></span>
{/snippet}

{#snippet stage(name: string, value: Snippet, toggle: { on: boolean; set: (on: boolean) => void } | null)}
  <div class={['stage', toggle !== null && !toggle.on && 'greyed']} role="group" aria-label={name}>
    <div class="name">
      {#if toggle}
        <InputCheck label={name} checked={toggle.on} onchange={() => { toggle.set(!toggle.on); edited() }} />
      {:else}
        <span>{name}</span>
      {/if}
    </div>
    <div class="value">{@render value()}</div>
  </div>
{/snippet}

{#snippet merge(values: { mergeOn: boolean; mergeMs: number; mergeDeg: number })}
  within {@render number('Merge within time', 'ms', values.mergeMs, v => (values.mergeMs = v), !values.mergeOn)}
  and {@render number('Merge within angle', 'deg', values.mergeDeg, v => (values.mergeDeg = v), !values.mergeOn)}
{/snippet}
{#snippet min(values: { minOn: boolean; minMs: number })}under {@render number('Shortest fixation kept', 'ms', values.minMs, v => (values.minMs = v), !values.minOn)}{/snippet}

{#snippet ivtStages(ivt: IvtValuesTask)}
  {#snippet eyeValue()}
    <span class="select"><Select compact ariaLabel="Eye" options={EYES} value={ivt.eye} onchange={event => { ivt.eye = EYES.find(e => e.value === event.detail)?.value ?? ivt.eye; edited() }} /></span>
  {/snippet}
  {#snippet gapValue()}up to {@render number('Longest gap filled', 'ms', ivt.gapMs, v => (ivt.gapMs = v), !ivt.gapOn)}{/snippet}
  {#snippet noiseValue()}
    <span class="select"><Select compact ariaLabel="Noise reduction" disabled={!ivt.noiseOn} options={[{ value: 'median', label: 'Moving median' }, { value: 'mean', label: 'Moving mean' }]} value={ivt.noiseKind} onchange={event => { ivt.noiseKind = event.detail === 'mean' ? 'mean' : 'median'; edited() }} /></span>
    over {@render number('Samples in the noise window', 'samples', ivt.noiseSamples, v => (ivt.noiseSamples = v), !ivt.noiseOn)}
  {/snippet}
  {#snippet windowValue()}{@render number('Velocity window', 'ms', ivt.windowMs, v => (ivt.windowMs = v), false)} <span class="aside">{windowText}</span>{/snippet}
  {#snippet thresholdValue()}{@render number('Threshold', 'deg/s', ivt.threshold, v => (ivt.threshold = v), false)} <span class="aside">degrees per second</span>{/snippet}
  {#snippet mergeValue()}{@render merge(ivt)}{/snippet}
  {#snippet minValue()}{@render min(ivt)}{/snippet}

  {@render stage('Eye', eyeValue, null)}
  {@render stage('Gap fill-in', gapValue, { on: ivt.gapOn, set: on => (ivt.gapOn = on) })}
  {@render stage('Noise reduction', noiseValue, { on: ivt.noiseOn, set: on => (ivt.noiseOn = on) })}
  {@render stage('Velocity window', windowValue, null)}
  {@render stage('Threshold', thresholdValue, null)}
  {@render stage('Merge adjacent fixations', mergeValue, { on: ivt.mergeOn, set: on => (ivt.mergeOn = on) })}
  {@render stage('Discard short fixations', minValue, { on: ivt.minOn, set: on => (ivt.minOn = on) })}
{/snippet}

{#snippet i2mcStages(i2mc: I2mcValuesTask)}
  {#snippet gapValue()}
    up to {@render number('Longest gap interpolated', 'ms', i2mc.gapMs, v => (i2mc.gapMs = v), !i2mc.interpolationOn)}
    with {@render number('Samples at each end', 'samples', i2mc.edgeSamples, v => (i2mc.edgeSamples = v), !i2mc.interpolationOn)} at each end
  {/snippet}
  {#snippet windowValue()}{@render number('Window', 'ms', i2mc.windowMs, v => (i2mc.windowMs = v), false)} <span class="aside">{windowText}</span>{/snippet}
  {#snippet stepValue()}{@render number('Step', 'ms', i2mc.stepMs, v => (i2mc.stepMs = v), false)}{/snippet}
  {#snippet downsampleValue()}
    factors <span class="factors"><InputText compact showLabel={false} label="Down-sampling factors" value={i2mc.downsample} oninput={event => { i2mc.downsample = String(event.detail); edited() }} /></span>
  {/snippet}
  {#snippet filterValue()}order {@render number('Filter order', '', i2mc.order, v => (i2mc.order = v), !i2mc.filterOn)}{/snippet}
  {#snippet cutoffValue()}mean plus {@render number('Cutoff', 'SD', i2mc.cutoffSd, v => (i2mc.cutoffSd = v), false)}{/snippet}
  {#snippet edgesValue()}{@render number('Fixation edges', 'MADs', i2mc.edgeMad, v => (i2mc.edgeMad = v), !i2mc.edgesOn)}{/snippet}
  {#snippet mergeValue()}{@render merge(i2mc)}{/snippet}
  {#snippet minValue()}{@render min(i2mc)}{/snippet}

  {@render stage('Gap interpolation', gapValue, { on: i2mc.interpolationOn, set: on => (i2mc.interpolationOn = on) })}
  {@render stage('Window', windowValue, null)}
  {@render stage('Step', stepValue, null)}
  {@render stage('Down-sampling', downsampleValue, null)}
  {@render stage('Low-pass filter', filterValue, { on: i2mc.filterOn, set: on => (i2mc.filterOn = on) })}
  {@render stage('Cutoff', cutoffValue, null)}
  {@render stage('Fixation edges', edgesValue, { on: i2mc.edgesOn, set: on => (i2mc.edgesOn = on) })}
  {@render stage('Merge adjacent fixations', mergeValue, { on: i2mc.mergeOn, set: on => (i2mc.mergeOn = on) })}
  {@render stage('Discard short fixations', minValue, { on: i2mc.minOn, set: on => (i2mc.minOn = on) })}
  <p class="fixed">Both eyes are clustered apart and their weights averaged; a one-eye recording uses its eye.</p>
{/snippet}

{#snippet body()}
  <div class="work">
    <div class="from">
      <Select compact label="Start from" placeholder="Custom" options={starts.map(s => ({ value: s.value, label: s.label }))} value={startValue} onchange={event => start(event.detail)} />
    </div>
    {#if task.method === 'ivt'}{@render ivtStages(task)}{:else}{@render i2mcStages(task)}{/if}
    {#each refused.lines as line (line.key)}
      {const fix = $derived(line.fix)}
      <div class={['line', line.warn && 'warn']}>
        <span>{line.text}</span>
        {#if fix}<PaneEditLink onclick={() => fill(fix.params)}>{fix.words}</PaneEditLink>{/if}
      </div>
    {/each}
  </div>
{/snippet}

<TaskScreen
  title="{name} values"
  steps={[]}
  {note}
  commitLabel="Run {name}"
  canCommit={note === null}
  {body}
  holds={task.touched ? 'values' : null}
  place={task.place}
  guard={ui.guard}
  oncancel={() => ui.cancelTask()}
  oncommit={commit}
/>

<style>
  .work {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 12px var(--edge) 16px;
    font-size: var(--text-md);
    color: var(--c-black);
  }
  .from {
    max-width: 280px;
  }
  .stage {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .name {
    display: flex;
    align-items: center;
    min-height: 24px;
    font-weight: 500;
  }
  .value {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .greyed .value {
    color: var(--c-darkgrey);
  }
  .number {
    width: 96px;
  }
  .select {
    min-width: 0;
    max-width: 100%;
  }
  .factors {
    width: 120px;
  }
  .aside {
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .fixed {
    margin: 0;
    color: var(--c-darkgrey);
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
</style>
