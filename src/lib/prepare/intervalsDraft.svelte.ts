import { untrack } from 'svelte'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getEventChannelSummary, pairDrafts, previewIntervalDrafts } from '$lib/data/engine'
import { detectSuffixPair, proposePairsBySuffix, recipeOf, type IntervalDraft } from '$lib/data/events/intervals'
import { NONE } from '$lib/data/parts/table'
import { nameKey } from '$lib/data/parts/table'
import { defaultManualName, reconcileDraftRows, rowIncludable, type DraftRow, type ErrorPairPolicy } from '$lib/data/library/intervalDrafts'

export type PairMethod = 'ending' | 'pick'

/**
 * What Pair start and end events holds while it runs: how to pair, the
 * pairs found and ticked, what to do with pairs with errors, the names.
 * One object on the task, so its steps (left) and the preview of its
 * effect on the canvas (right) read the same answers.
 */
export class IntervalsDraft {
  readonly #engine: DataEngine
  readonly #version: () => number

  /** Every channel item of the study, read when the library changes. */
  readonly summary = $derived.by(() => {
    void this.#version()
    return this.#engine.metadata ? getEventChannelSummary(this.#engine) : []
  })
  readonly channelNames = $derived(this.summary.filter(e => !e.isInterval).map(e => e.name))
  /** The endings the names suggest, read once when the task opens. */
  readonly detected: ReturnType<typeof detectSuffixPair>

  method = $state<PairMethod | null>(null)
  startSuffix = $state('')
  endSuffix = $state('')
  found = $state<DraftRow[]>([])
  manualStart = $state('')
  manualEnd = $state('')
  chosen = $state<DraftRow | null>(null)
  /** Starts over when no picked pair has errors left, so a pair with errors ticked later asks again. */
  policy = $derived.by<ErrorPairPolicy | null>(() => {
    void this.#hasFaulty
    return null
  })

  constructor(engine: DataEngine, version: () => number) {
    this.#engine = engine
    this.#version = version
    const summary = untrack(() => this.summary)
    this.detected = detectSuffixPair(
      summary.map(e => e.name),
      new Map(summary.map(e => [e.name, e.firstOnset]))
    )
    if (this.detected) {
      this.startSuffix = this.detected.startSuffix
      this.endSuffix = this.detected.endSuffix
      this.found = reconcileDraftRows([], this.#unmade(proposePairsBySuffix(untrack(() => this.channelNames), this.detected.startSuffix, this.detected.endSuffix).proposals))
    }
  }

  /** The proposals not already made into a channel: a made pair is left out, its channel is in the list. */
  #unmade(proposals: IntervalDraft[]): IntervalDraft[] {
    const recipes = this.#engine.metadata?.intervalRecipes
    return recipes ? proposals.filter(p => recipeOf(recipes, p.startName, p.endName) === NONE) : proposals
  }

  /** An ending changed: the pairs it finds replace the ones before. */
  regenerate() {
    this.found = this.startSuffix && this.endSuffix ? reconcileDraftRows([], this.#unmade(proposePairsBySuffix(this.channelNames, this.startSuffix, this.endSuffix).proposals)) : []
  }

  /** Events the endings leave without a partner. */
  readonly unpaired = $derived(this.startSuffix && this.endSuffix ? proposePairsBySuffix(this.channelNames, this.startSuffix, this.endSuffix).oneSided : [])

  /** A start or end event picked: the one pair they make. */
  pickEvents(start: string, end: string) {
    this.manualStart = start
    this.manualEnd = end
    if (!start || !end || start === end) {
      this.chosen = null
      return
    }
    const taken = new Set(this.summary.map(e => nameKey(e.name)))
    this.chosen = { draft: { name: defaultManualName(start, end, name => taken.has(nameKey(name))), startName: start, endName: end }, origin: 'manual', checked: true }
  }

  /** The pairs of the chosen way. */
  readonly rows = $derived(this.method === null ? [] : this.method === 'ending' ? this.found : this.chosen ? [this.chosen] : [])
  /** How each pair's start and end pair: reads no new channel's name, so typing one never pairs again. */
  readonly pairings = $derived.by(() => {
    void this.#version()
    return pairDrafts(this.#engine, this.rows.map(r => ({ startName: r.draft.startName, endName: r.draft.endName })))
  })
  readonly previews = $derived.by(() => previewIntervalDrafts(this.#engine, this.rows.map(r => r.draft), this.pairings))
  readonly picked = $derived(this.rows.flatMap((row, i) => (row.checked ? [i] : [])))

  tick(next: number[]) {
    const on = new Set(next)
    this.found = this.found.map((row, i) => ({ ...row, checked: on.has(i) }))
  }

  rename(i: number, name: string) {
    const row = this.rows[i]
    if (row) row.draft.name = name
  }

  /** Picked pairs whose events do not alternate everywhere. */
  readonly faulty = $derived(this.picked.filter(i => (this.previews[i]?.skippedCount ?? 0) > 0))
  readonly #hasFaulty = $derived(this.faulty.length > 0)
  /** Picked pairs that make intervals under the chosen policy (names aside). */
  readonly making = $derived(
    this.picked.filter(i => {
      const p = this.previews[i]
      return p !== undefined && p.pairedCount > 0 && (p.skippedCount === 0 || this.policy === 'lenient')
    })
  )
  readonly included = $derived(this.making.filter(i => this.previews[i] !== undefined && rowIncludable(this.previews[i], this.policy ?? 'skip')).map(i => this.rows[i]))
  /** What the canvas previews: the ticked pairs, less those the error choice leaves out. */
  readonly shown = $derived(this.picked.filter(i => !(this.policy === 'skip' && this.faulty.includes(i))).map(i => this.rows[i]))
}
