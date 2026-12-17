/**
 * The platform's per-plot services, built once per grid item from the plot's
 * declarations (`cursor`, `sync`, `playback`, `highlights`): the view derived
 * from the settings (sync merged in), its input with synced values over it,
 * and the `PlotHost` the plot host (`host/Plot.svelte`) acts through for the
 * plot. Every rune a plot needs lives here, so plot folders stay plain TS and
 * the container stays markup. Call during component init (`PlotContainer`).
 */
import { untrack } from 'svelte'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { PlotItemContract, PlotSyncContext, PlotSyncSpecOf, PlotView } from '$lib/plots/definePlot'
import { resolvePlotRuntime } from '$lib/plots/registry'
import { createCommandSourcePlotPattern } from '$lib/workspace/commands'
import { stimulusItemOf } from '$lib/data/engine/selectors/entitySelectors'
import type { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import type { GridItemMap, PlotType } from '$lib/workspace/grid/types'
import { getGazePlotterSession } from '$lib/session/context'
import type { HighlightRef } from '$lib/data/highlightRef'
import { linkedHighlightUpdates, type HighlightTarget } from './highlightLink'
import { NO_CURSOR, type CursorRead } from '$lib/render/chrome/hover'
import type { Camera } from '$lib/shared/camera/camera.svelte'
import { gridBoundsOf } from '$lib/workspace/grid/pixels'
import { DEFAULT_GRID_CONFIG } from '$lib/workspace/grid/const'
import { usePlaybackMembership, type PlotPlayback } from './playback.svelte'
import type { PlaybackSettings } from './playbackFields'
import { usePlotData, type PlotDataHandle } from './plotData.svelte'
import { plotCursorPort, type CursorPosition } from './plotCursor.svelte'
import { useSynced, type SyncKind } from './plotSync.svelte'

/** What a plot does to the workspace: the cursor, highlights, settings, the camera and playback. */
export interface PlotHost {
  /** The shared PLOT CURSOR as this plot reads it. */
  cursor(): CursorRead
  /** What the pointer is over now; null when it leaves. */
  publish(at: CursorPosition | null): void
  /** The HighlightRefs of the plot's `highlights` setting; empty for a plot without one. */
  highlights(): readonly number[]
  toggleHighlight(ref: number): void
  /** Brings the plot into view at a size it reads at (a legend's "N more"). */
  visit(): void
  /** The plot's clock; null for a plot that does not play, and in export. */
  readonly playback: PlotPlayback | null
}

const NO_HIGHLIGHTS: readonly number[] = []

/** A plot with no workspace around it: the export preview. */
export const INERT_HOST: PlotHost = {
  cursor: () => NO_CURSOR,
  publish: () => {},
  highlights: () => NO_HIGHLIGHTS,
  toggleHighlight: () => {},
  visit: () => {},
  playback: null,
}

export interface PlotItemHost {
  /** The derived view; null while the plot has nothing to draw. */
  readonly view: PlotView | null
  /** The view's input with synced values merged over it. */
  readonly input: object | null
  readonly host: PlotHost
  /** The plot declares `playback`. */
  readonly playback: boolean
}

export function usePlotHost<K extends PlotType>(options: {
  item: () => GridItemMap[K]
  engine: DataEngine
  workspace: WorkspaceCommandBus
  /** The board's camera, which `visit` moves. */
  camera: Camera
}): PlotItemHost {
  const { engine, workspace, camera } = options
  const live = {
    get item() {
      return options.item()
    },
  }
  // `item.type` is stable for the item's lifetime (the grid keys by id).
  const definition = untrack(() => resolvePlotRuntime(live.item.type))
  const source = () => createCommandSourcePlotPattern(live.item, 'plot')

  const settings = $derived(live.item.settings)

  // Bound below; sync offers read the view only later, from deriveds.
  let data: PlotDataHandle<PlotView | null> | null = null

  const syncContext = () => {
    // Offers may read the engine, whose data changes bump the epoch.
    void live.item.redrawTimestamp
    // `view` is read only by offers that ask for it: a settings-route offer
    // must not, as the view derives from the settings it feeds.
    return {
      settings,
      get view() {
        return data?.current ?? null
      },
      item: live.item,
      engine,
    }
  }
  const syncs = (definition.sync ?? []).map(spec =>
    spec.combine === 'union' ? bindSync(live, spec, 'union', syncContext) : bindSync(live, spec, 'max', syncContext)
  )

  const syncedSettings = $derived(syncs.reduce((s, sync) => sync.settings(s), settings))

  const ctxOf = () => ({
    itemWidth: live.item.w,
    itemHeight: live.item.h,
  })
  const viewStages = definition.view.stages
  const view = usePlotData({
    epoch: () => live.item.redrawTimestamp,
    settings: () => syncedSettings,
    // The host hands highlights to the kit's state: they never re-derive.
    ignore: definition.highlights ? ['highlights'] : [],
    watch: definition.view.viewDependsOnWidth ? () => live.item.w : undefined,
    derive: s => definition.view.deriveView(engine, s, ctxOf()),
    stages: viewStages && {
      displayKeys: viewStages.displayKeys,
      compute: s => viewStages.compute(engine, s, ctxOf()),
      dress: (computed, s) => viewStages.dress(engine, computed, s, ctxOf()),
    },
  })
  data = view

  const input = $derived.by(() => {
    const v = view.current
    if (!v) return null
    if (syncs.length === 0) return v.input as object
    const merged: Record<string, unknown> = { ...(v.input as object) }
    for (const sync of syncs) Object.assign(merged, sync.input(v))
    return merged
  })

  // Plots meet on stimulus items: each holds a row of one.
  const itemOrNull = (row: number | null) => (row === null ? null : stimulusItemOf(engine, row))
  const cursorSpec = definition.cursor
  const port = cursorSpec
    ? plotCursorPort(live.item.id, {
        timeScope: cursorSpec.time && (() => itemOrNull(cursorSpec.time!(settings))),
        stimulus: cursorSpec.stimulus && (() => itemOrNull(cursorSpec.stimulus!(settings))),
        publishes: cursorSpec.publishes,
      })
    : null

  const playback = definition.playback
    ? usePlaybackMembership({
        get item() {
          return live.item as PlotItemContract<string, PlaybackSettings>
        },
        workspace,
      })
    : null

  // A click in a multi-selection highlights the same entity in the other
  // selected plots that show its kind: one command, one undo step.
  const { grid } = getGazePlotterSession()
  // Linked on the stimulus item each plot's row counts for.
  const target = (id: number, settings: object, kinds: HighlightTarget['kinds']): HighlightTarget => {
    const { stimulusId, highlights } = settings as HighlightTarget['settings']
    return { id, kinds, settings: { highlights, stimulusId: stimulusId === undefined ? undefined : stimulusItemOf(engine, stimulusId) } }
  }
  function toggleHighlight(ref: HighlightRef) {
    const kinds = definition.highlights
    if (!kinds) return
    const { id } = live.item
    const others = grid.selectionMates(id).flatMap(i => {
      const theirs = resolvePlotRuntime(i.type).highlights
      return theirs ? [target(i.id, i.settings, theirs)] : []
    })
    workspace.apply({
      type: 'updateSettings',
      updates: linkedHighlightUpdates(target(id, live.item.settings, kinds), ref, others),
      source: source(),
    })
  }

  const host: PlotHost = {
    cursor: () => (port ? { times: port.times, participants: port.participants } : NO_CURSOR),
    publish: at => port?.publish(at),
    highlights: () => (settings as { highlights?: readonly number[] }).highlights ?? NO_HIGHLIGHTS,
    toggleHighlight,
    visit() {
      const bounds = gridBoundsOf([live.item], DEFAULT_GRID_CONFIG)
      if (bounds) camera.visit(bounds)
    },
    playback,
  }

  return {
    get view() {
      return view.current
    },
    get input() {
      return input
    },
    host,
    playback: definition.playback ?? false,
  }
}

/**
 * One sync channel joined in its kind, so its group value reaches only its own
 * spec: `settings` lands it before deriving, `input` over the view after.
 */
function bindSync<S, W extends PlotView<object>, V extends SyncKind>(
  live: { readonly item: { id: number } },
  spec: PlotSyncSpecOf<S, W, V>,
  kind: V,
  context: () => PlotSyncContext<S, W>
) {
  const value = useSynced(live, kind, spec.channel, () => spec.offer(context()))
  const { settings: toSettings, input: toInput } = spec
  return {
    settings: (s: S): S => {
      const v = toSettings ? value() : null
      return toSettings && v !== null ? toSettings(s, v) : s
    },
    input: (view: W) => {
      const v = toInput ? value() : null
      return toInput && v !== null ? toInput(view, v) : null
    },
  }
}
