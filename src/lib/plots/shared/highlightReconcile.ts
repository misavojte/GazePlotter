import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAois } from '$lib/data/engine'
import type { PlotDefinition } from '$lib/plots/definePlot'
import { highlightRef, idOf, isKind, isStimulusScoped, type HighlightRef } from '$lib/data/highlightRef'

type HighlightSettings = { stimulusId: number; highlights?: HighlightRef[] }

/** The AOI layer's refs on a stimulus: its AOIs, No AOI and Outside the stimulus. */
export const aoiLayerHighlights = (engine: DataEngine, stimulusId: number): HighlightRef[] => [
  ...getAois(engine, stimulusId).map(a => highlightRef('aoi', a.id)),
  highlightRef('aoi', -1),
  highlightRef('aoi', -2),
]

/**
 * `onCommand` for plots whose `highlights` hold per-stimulus refs (AOI-layer
 * entries, event channels). After every root command the item's highlights
 * are reconciled:
 * - an AOI highlight names its AOI by catalog slot; when the command moved
 *   slots (a reorder, a join, a delete) it follows its AOI, and goes with a
 *   deleted one;
 * - a stimulus switch on THIS item drops every per-stimulus highlight (an
 *   event id may exist in both stimuli, so "still valid" is undecidable,
 *   and nothing survives);
 * - any other command drops the per-stimulus highlights the plot can no
 *   longer honor (AOI not on the stimulus, channel deleted, ...), keeping the
 *   ones in `current`.
 * Study-wide refs (eye-movement types, stimuli, participants) are never
 * touched. Dispatches nothing when nothing changes.
 */
export const reconcileHighlights =
  <TSettings extends HighlightSettings>(
    current: (engine: DataEngine, settings: TSettings) => Iterable<HighlightRef>
  ): NonNullable<PlotDefinition<string, TSettings>['onCommand']> =>
  (command, item, engine, dispatch, movedAoi) => {
    const highlights = item.settings.highlights ?? []
    if (highlights.length === 0) return
    // AOIs that became one are highlighted once.
    const followed = movedAoi
      ? [
          ...new Set(
            highlights.flatMap(h => {
              if (!isKind(h, 'aoi') || idOf(h) < 0) return [h]
              const to = movedAoi(idOf(h))
              return to < 0 ? [] : [highlightRef('aoi', to)]
            })
          ),
        ]
      : highlights
    const switched =
      command.type === 'updateSettings' &&
      command.updates.some(u => u.itemId === item.id && 'stimulusId' in u.settings)
    const valid = switched ? null : new Set(current(engine, item.settings))
    const kept = followed.filter(h => !isStimulusScoped(h) || (valid !== null && valid.has(h)))
    if (kept.length === highlights.length && kept.every((h, i) => h === highlights[i])) return
    dispatch({
      type: 'updateSettings',
      updates: [{ itemId: item.id, settings: { highlights: kept } }],
      source: 'plot.onCommand',
    })
  }
