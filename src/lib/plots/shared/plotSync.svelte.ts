/**
 * Cross-plot sync (value axis, color scale, timeline, legend items): comparable
 * plots register their own value under a group key in a named channel and read
 * the group's value, their own folded with every other one by the channel's
 * combine. Push-based, so never scan `grid.items`; export never syncs. Each
 * channel is its own `SvelteMap` because in-place `.set()` on a
 * `$state(new Map())` would not notify readers.
 */
import { SvelteMap } from 'svelte/reactivity'
import { sessionScoped } from '$lib/session/context'
import type { HighlightRef } from '$lib/data/highlightRef'
import { sameValue } from '$lib/data/fields'

/**
 * Folds another plot's value `b` into `a`. Returns `a` itself when `b` adds
 * nothing, so a plot whose own value already is the group's reads no change.
 */
type Combine<T> = (a: T, b: T) => T

/** What each kind of channel holds: a number folded by max, a set of highlight refs (the entries a legend lists) by union. */
export interface SyncValues {
  max: number
  union: ReadonlySet<HighlightRef>
}
export type SyncKind = keyof SyncValues

const COMBINE: { [K in SyncKind]: Combine<SyncValues[K]> } = {
  max: (a, b) => (b > a ? b : a),
  union: (a, b) => {
    for (const x of b) if (!a.has(x)) return new Set([...a, ...b])
    return a
  },
}

interface SyncEntry<T> {
  /** The plot's group number ({@link PlotSyncChannel.groupOf}). */
  group: number
  value: T
}

/** One sync channel: each participating plot's own value under its group number. */
export class PlotSyncChannel<T> {
  private entries = new SvelteMap<number, SyncEntry<T>>()
  private readonly combine: Combine<T>
  /** The group tuples seen, each with its number: a handful per session (widths, layouts, measures). */
  private readonly groups: { key: readonly unknown[]; id: number }[] = []

  constructor(combine: Combine<T>) {
    this.combine = combine
  }

  set(plotId: number, entry: SyncEntry<T>): void {
    this.entries.set(plotId, entry)
  }

  clear(plotId: number): void {
    this.entries.delete(plotId)
  }

  /**
   * The number of the group a tuple names: equal tuples (compared value by
   * value, so no part's separator can collide) get one number. Asked when a
   * plot's contribution changes; folding then compares numbers only.
   */
  groupOf(key: readonly unknown[]): number {
    for (const g of this.groups) if (sameValue(g.key, key)) return g.id
    const id = this.groups.length + 1
    this.groups.push({ key, id })
    return id
  }

  /** `own` folded with every value registered in `group`: `own` itself when they add nothing. */
  fold(group: number, own: T): T {
    let value = own
    for (const e of this.entries.values()) {
      if (e.group === group) value = this.combine(value, e.value)
    }
    return value
  }
}

/** A channel of `kind`, folding by its combine. */
export const syncChannel = <K extends SyncKind>(kind: K) => new PlotSyncChannel(COMBINE[kind])

const sessionChannels = sessionScoped(
  (): { [K in SyncKind]: Map<string, PlotSyncChannel<SyncValues[K]>> } => ({ max: new Map(), union: new Map() })
)

/** A plot's part in a sync group: the tuple it matches on and its own value. */
export interface SyncContribution<T> {
  key: readonly unknown[]
  own: T
}

/**
 * Registers this plot's value in the `kind` channel named `channel` and returns
 * a reader for the group's value when it differs from the plot's own, else
 * `null`. A `null` contribution opts out of both, which is how a user-set range
 * wins. Call at screen-recipe init.
 */
export function useSynced<K extends SyncKind>(
  ctx: { readonly item: { id: number } },
  kind: K,
  channel: string,
  contribution: () => SyncContribution<SyncValues[K]> | null
): () => SyncValues[K] | null {
  const channels = sessionChannels()[kind]
  let sync = channels.get(channel)
  if (!sync) channels.set(channel, (sync = syncChannel(kind)))
  const entry = $derived.by(() => {
    const c = contribution()
    return c ? { group: sync.groupOf(c.key), value: c.own } : null
  })

  $effect(() => {
    const id = ctx.item.id
    if (entry === null) sync.clear(id)
    else sync.set(id, entry)
    return () => sync.clear(id)
  })

  return () => {
    if (entry === null) return null
    const group = sync.fold(entry.group, entry.value)
    return group === entry.value ? null : group
  }
}
