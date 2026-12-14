import { defineMetric } from '../../core/defineMetric'
import type { FixationEvent, InitCtx } from '../../core/dsl'
import type { ParamDef } from '../../core/params'

/** Per slot, the first hit's value; -1 until hit. `origins`: see `slotOrigins`. */
interface FirstHits {
  values: number[]
  origins: Float64Array | null
}

export function defineFirstHitMetric(spec: {
  id: string
  label: string
  description: string
  emptyWhen: string
  searchTags: string[]
  aoiAggregate?: { min: string; max: string }
  /** Switches only. */
  params: readonly ParamDef<boolean>[]
  extractValue: (fix: FixationEvent) => number
  /**
   * Each AOI slot's own clock start when the params ask for one (NaN: the
   * slot never starts, so it has no value); null keeps the scope's start for
   * every slot. With origins an AOI slot's value is the first hit's start
   * from its origin, at least 0 (a fixation already on the AOI when its clock
   * starts counts as 0, as in `latencyInScope`); No AOI and Outside have
   * none, and the any-fixation slot keeps `extractValue`.
   */
  slotOrigins?: (ctx: InitCtx<Record<string, boolean>>) => Float64Array | null
}): void {
  const slotOrigins = spec.slotOrigins
  defineMetric({
    id: spec.id,
    label: spec.label,
    description: spec.description,
    emptyWhen: spec.emptyWhen,
    unit: 'ms',
    category: 'ttf',
    rawShape: 'aoi-vector',
    windowUnit: 'ms',
    supportsWindowing: false,
    firstSpanOnly: true,
    providesAnyFixation: true,
    aoiAggregate: spec.aoiAggregate,
    measurementClass: 'intensive',
    searchTags: spec.searchTags,
    params: spec.params,
    accumulation: 'stateful',
    init: (ctx): FirstHits => ({
      values: new Array<number>(ctx.slots.totalSlots).fill(-1),
      origins: slotOrigins ? slotOrigins(ctx) : null,
    }),
    onFixation: (acc, fix, { slots: info }) => {
      const { slots } = fix
      const { values, origins } = acc
      const val = spec.extractValue(fix)
      if (values[info.anyFixationSlot] === -1) values[info.anyFixationSlot] = val
      if (origins) {
        for (let i = 0; i < slots.length; i++) {
          const s = slots[i]
          if (s < origins.length && values[s] === -1 && Number.isFinite(origins[s])) values[s] = Math.max(0, fix.start - origins[s])
        }
        return
      }
      if (slots.length === 0) {
        if (values[info.noAoiSlot] === -1) values[info.noAoiSlot] = val
        return
      }
      for (let i = 0; i < slots.length; i++) {
        const s = slots[i]
        if (values[s] === -1) values[s] = val
      }
    },
    finalize: (acc) => acc.values.map(v => v === -1 ? Number.NaN : v),
  })
}
