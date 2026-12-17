import type { ClassificationCommand, ColourCommand, EyeMovementLibraryData } from '$lib/data/library/partLibraryData'
import type { NamedCommand, NamedItem } from '$lib/data/library/namedItems'
import type { IvtEyeSelection, IvtParams } from '$lib/data/eyeMovements/ivt/types'
import type { I2mcParams } from '$lib/data/eyeMovements/i2mc/types'
import type { RecordingComparison } from '$lib/data/eyeMovements/compare'
import { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'
import type { KitOutcome } from './kit/libraryData'
import { LibraryUi, type KitTask } from './kit/libraryUi.svelte'
import { CLASSIFIERS, paramsProblemOf } from '$lib/data/eyeMovements/methods'
import type { Classifier } from '$lib/data/eyeMovements/setting'
import { sameValue } from '$lib/data/fields'
import { presetSetting, type Measure } from './classification'

/**
 * The custom I-VT values while they are typed: each optional stage keeps
 * its value while it is off, so ticking it back restores it. Times in ms
 * as typed; `params` gives what Run would put.
 */
export class IvtValuesTask {
  readonly kind = 'values'
  readonly method = 'ivt'
  readonly place = new StepPlace()
  eye = $state<IvtEyeSelection>('average')
  gapOn = $state(false)
  gapMs = $state(75)
  noiseOn = $state(true)
  noiseKind = $state<'median' | 'mean'>('median')
  noiseSamples = $state(3)
  windowMs = $state(20)
  threshold = $state(30)
  mergeOn = $state(true)
  mergeMs = $state(75)
  mergeDeg = $state(0.5)
  minOn = $state(true)
  minMs = $state(60)
  /** Whether a value was typed or picked: Esc then focuses Cancel. */
  touched = $state(false)

  constructor(from: IvtParams) {
    this.fill(from)
    this.touched = false
  }

  /** Every value from `params` (a preset, the study's); the off stages keep what they held. */
  fill(params: IvtParams): void {
    this.eye = params.eye
    this.gapOn = params.gapFillMaxUs !== null
    if (params.gapFillMaxUs !== null) this.gapMs = params.gapFillMaxUs / 1000
    this.noiseOn = params.noise !== null
    if (params.noise) {
      this.noiseKind = params.noise.kind
      this.noiseSamples = params.noise.samples
    }
    this.windowMs = params.windowUs / 1000
    this.threshold = params.thresholdDegPerS
    this.mergeOn = params.merge !== null
    if (params.merge) {
      this.mergeMs = params.merge.maxTimeUs / 1000
      this.mergeDeg = params.merge.maxAngleDeg
    }
    this.minOn = params.minFixationUs !== null
    if (params.minFixationUs !== null) this.minMs = params.minFixationUs / 1000
    this.touched = true
  }

  /** The values as I-VT parameters (µs); `ivtParamsProblem` says whether they are. */
  get params(): IvtParams {
    return {
      eye: this.eye,
      gapFillMaxUs: this.gapOn ? Math.round(this.gapMs * 1000) : null,
      noise: this.noiseOn ? { kind: this.noiseKind, samples: this.noiseSamples } : null,
      windowUs: Math.round(this.windowMs * 1000),
      thresholdDegPerS: this.threshold,
      merge: this.mergeOn ? { maxTimeUs: Math.round(this.mergeMs * 1000), maxAngleDeg: this.mergeDeg } : null,
      minFixationUs: this.minOn ? Math.round(this.minMs * 1000) : null,
    }
  }

  /** The setting Run would put. */
  get setting(): Classifier {
    return { method: this.method, params: this.params, version: CLASSIFIERS.ivt.version }
  }
}

/**
 * The custom I2MC values while they are typed, as the I-VT task's: each
 * optional stage keeps its value while it is off. Times in ms as typed,
 * the down-sampling factors as a list ("2, 5, 10"); `params` gives what Run
 * would put. The largest displacement across an interpolated gap is not
 * typed: it keeps the value the task started from.
 */
export class I2mcValuesTask {
  readonly kind = 'values'
  readonly method = 'i2mc'
  readonly place = new StepPlace()
  interpolationOn = $state(true)
  gapMs = $state(100)
  edgeSamples = $state(2)
  maxDisplacement = 0.2 * Math.SQRT2
  windowMs = $state(200)
  stepMs = $state(20)
  downsample = $state('2, 5, 10')
  filterOn = $state(true)
  order = $state(8)
  cutoffSd = $state(2)
  edgesOn = $state(true)
  edgeMad = $state(3)
  mergeOn = $state(true)
  mergeMs = $state(40)
  mergeDeg = $state(0.7)
  minOn = $state(true)
  minMs = $state(40)
  touched = $state(false)

  constructor(from: I2mcParams) {
    this.fill(from)
    this.touched = false
  }

  fill(params: I2mcParams): void {
    this.interpolationOn = params.interpolation !== null
    if (params.interpolation) {
      this.gapMs = params.interpolation.maxGapUs / 1000
      this.edgeSamples = params.interpolation.edgeSamples
      this.maxDisplacement = params.interpolation.maxDisplacement
    }
    this.windowMs = params.windowUs / 1000
    this.stepMs = params.stepUs / 1000
    this.downsample = params.downsample.join(', ')
    this.filterOn = params.chebyshevOrder !== null
    if (params.chebyshevOrder !== null) this.order = params.chebyshevOrder
    this.cutoffSd = params.cutoffSd
    this.edgesOn = params.edgeMad !== null
    if (params.edgeMad !== null) this.edgeMad = params.edgeMad
    this.mergeOn = params.merge !== null
    if (params.merge) {
      this.mergeMs = params.merge.maxTimeUs / 1000
      this.mergeDeg = params.merge.maxAngleDeg
    }
    this.minOn = params.minFixationUs !== null
    if (params.minFixationUs !== null) this.minMs = params.minFixationUs / 1000
    this.touched = true
  }

  /** The values as I2MC parameters (µs); `i2mcParamsProblem` says whether they are. A factor that is not a number reads NaN, which it refuses. */
  get params(): I2mcParams {
    const factors = this.downsample.trim() === '' ? [] : this.downsample.split(/[\s,]+/).filter(Boolean).map(Number)
    return {
      interpolation: this.interpolationOn ? { maxGapUs: Math.round(this.gapMs * 1000), edgeSamples: this.edgeSamples, maxDisplacement: this.maxDisplacement } : null,
      windowUs: Math.round(this.windowMs * 1000),
      stepUs: Math.round(this.stepMs * 1000),
      downsample: factors,
      chebyshevOrder: this.filterOn ? this.order : null,
      cutoffSd: this.cutoffSd,
      edgeMad: this.edgesOn ? this.edgeMad : null,
      merge: this.mergeOn ? { maxTimeUs: Math.round(this.mergeMs * 1000), maxAngleDeg: this.mergeDeg } : null,
      minFixationUs: this.minOn ? Math.round(this.minMs * 1000) : null,
    }
  }

  /** The setting Run would put. */
  get setting(): Classifier {
    return { method: this.method, params: this.params, version: CLASSIFIERS.i2mc.version }
  }
}

/** A method's values task, told apart by `method`. */
export type ValuesTask = IvtValuesTask | I2mcValuesTask

/** What a comparison is of: a Compare with row ("i2mc:authors", "file"), or the setting a values task holds. */
export type ComparedKey = string | Classifier

/**
 * One comparison of the study's eye movements with another classification,
 * running or landed. A new key starts a new one (the runner stops the old);
 * the same key keeps what it has. Never saved.
 */
export class ClassificationComparison {
  /** What is compared, with the study it was compared on: a Compare with row, or a values task's setting; null: nothing. */
  key = $state.raw<ComparedKey | null>(null)
  /** Per recording, once landed. */
  result = $state.raw<RecordingComparison[] | null>(null)
  /** Recordings counted so far, while it runs. */
  progress = $state.raw<{ done: number; total: number } | null>(null)
  failure = $state<string | null>(null)

  /** Compares under `key` with `start`, unless that key is the one held. */
  want(key: ComparedKey | null, start: (progress: (done: number, total: number) => void) => Promise<RecordingComparison[] | null>): void {
    if (sameValue(key, this.key)) return
    this.key = key
    this.result = null
    this.failure = null
    this.progress = null
    if (key === null) return
    const mine = key
    this.progress = { done: 0, total: 0 }
    start((done, total) => {
      if (this.key === mine) this.progress = { done, total }
    }).then(
      result => {
        if (this.key !== mine) return
        this.result = result
        this.progress = null
      },
      (error: unknown) => {
        if (this.key !== mine) return
        this.failure = error instanceof Error ? error.message : String(error)
        this.progress = null
      }
    )
  }
}

/**
 * What the Eye movements library shows: the types, and its Classification
 * page (who classifies the study's eye movements) in place of the list,
 * with the recordings on the right, one recording's trace picked. Esc on
 * the page goes back to the list, as from a type's page. What the right
 * side compares with is not saved, and is reset when the page closes.
 */
export class EyeMovementLibraryUi extends LibraryUi<NamedItem, NamedCommand | ColourCommand | ClassificationCommand, ValuesTask, KitOutcome, number, EyeMovementLibraryData, 'classification'> {
  /** The recording whose trace the right side draws, or null for the table of recordings. */
  traced = $state<number | null>(null)
  /** The radio row the right side compares with ("i2mc:authors", "file"), or null for nothing. */
  compareWith = $state<string | null>(null)
  /** The measure of the comparison table. */
  measure = $state<Measure>('fixations')
  readonly comparison = new ClassificationComparison()

  /**
   * What the right side compares with: the open values task's values while
   * they are valid, else the Compare with row; undefined for nothing. The
   * key names the classification: the study's own rows are counted beside
   * it on the main thread, so a pick or an undo needs no new run.
   */
  get compared(): { key: ComparedKey; setting: Classifier | null } | undefined {
    const task = this.task
    if (task?.kind === 'values') {
      const setting = task.setting
      return paramsProblemOf(setting) === null ? { key: setting, setting } : undefined
    }
    const value = this.compareWith
    if (value === null) return undefined
    if (value === 'file') return { key: value, setting: null }
    const [method, key] = value.split(':')
    return (method === 'ivt' || method === 'i2mc') && key in CLASSIFIERS[method].presets ? { key: value, setting: presetSetting(method, key) } : undefined
  }

  /**
   * Classifies in the background what the right side compares with, at the
   * action that changed it: a Compare with pick, a values task opened,
   * edited or left. The same key keeps the comparison held.
   */
  compare(): void {
    clearTimeout(this.#typing)
    const target = this.compared
    this.comparison.want(target?.key ?? null, progress => this.data.compare(target?.setting ?? null, progress))
  }

  #typing: ReturnType<typeof setTimeout> | undefined

  /** Compares once typing in a values task pauses for 300 ms, so each keystroke does not start a run. */
  compareSoon(): void {
    clearTimeout(this.#typing)
    this.#typing = setTimeout(() => this.compare(), 300)
  }

  /** Compares with radio row `value` ("i2mc:authors", "file"), or nothing for null. */
  compareWithRow(value: string | null): void {
    this.compareWith = value
    this.compare()
  }

  override start(task: KitTask | ValuesTask): void {
    super.start(task)
    this.compare()
  }

  override leaveTask(): void {
    super.leaveTask()
    this.compare()
  }

  /** Leaving a screen: the trace and the comparison go with the Classification page. */
  protected override moveOn(): void {
    super.moveOn()
    this.traced = null
    this.compareWithRow(null)
  }

  /** A traced recording goes back to the table of recordings, then the kit's levels. */
  protected override escapePage(): boolean {
    if (this.screen !== null && this.traced !== null) {
      this.traced = null
      return true
    }
    return super.escapePage()
  }
}
