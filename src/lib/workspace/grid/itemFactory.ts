import { getVizConfig } from '$lib/plots/registry'
import { DEFAULT_PLOT_SIZE } from '$lib/plots/definePlot'
import { generateUniqueId } from '$lib/shared/uniqueId'
import type {
  AllGridTypes,
  GridItemMap,
  GridItemSnapshot,
} from '..'

export function createGridItem<K extends keyof GridItemMap>(
  type: K,
  options: GridItemSnapshot<K> = { type }
): AllGridTypes {
  const viz = getVizConfig(type)
  const id = options.id ?? generateUniqueId()
  // Defaults depend only on the stimulus a new plot starts on.
  const given: object = options.settings ?? {}
  const stimulusId = 'stimulusId' in given && typeof given.stimulusId === 'number' ? given.stimulusId : undefined
  const defaultSettings = viz.getDefaultSettings({ stimulusId })

  const base = {
    id,
    x: options.x ?? 0,
    y: options.y ?? 0,
    w: options.w ?? viz.size?.w ?? DEFAULT_PLOT_SIZE.w,
    h: options.h ?? viz.size?.h ?? DEFAULT_PLOT_SIZE.h,
    min: options.min ?? viz.size?.min ?? DEFAULT_PLOT_SIZE.min,
    redrawTimestamp: Date.now(),
  }

  return {
    ...base,
    type,
    settings: {
      ...defaultSettings,
      ...(options.settings ?? {}),
    },
  } as unknown as AllGridTypes
}
