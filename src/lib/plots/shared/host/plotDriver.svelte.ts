/**
 * What drives one plot on a surface: it registers the view's scene kit with
 * its input and rectangle, keeps its state (hover, highlights, the shared
 * cursor, playback) and its time, trail and stimulus image current, and turns
 * the pointer on the plot's mirror element into the kit's hits: the tooltip,
 * the cursor it publishes, highlight toggles, and a legend's "N more".
 * A plot that plays has a second kit under its sheet, the playback control
 * (render/chrome/playback.ts), on its own rectangle and mirror: its play,
 * scrub and trail drag go through the same pointer handling. Plot.svelte is
 * its only user.
 */
import { untrack } from 'svelte'
import type { Attachment } from 'svelte/attachments'
import type { PlotView } from '$lib/plots/definePlot'
import { PARKED } from '$lib/render/placement'
import type { PlotHandle } from '$lib/render/surface'
import { boxValue } from '$lib/render/chrome/frame'
import {
  PARKED_PLAYBACK, PLAYBACK_BOX, playbackKit, playbackTimeAt, railCovered, railTime,
  type PlaybackInput, type PlaybackState, type PlaybackTarget,
} from '$lib/render/chrome/playback'
import { highlightRows, type PlotHit, type PlotState } from '$lib/render/chrome/hover'
import { placeholderSaid } from '$lib/render/chrome/placeholder'
import { STIMULUS_SLOT } from '$lib/render/chrome/stimulus'
import { useContextMenu } from '$lib/context-menu'
import { useTooltip } from '$lib/tooltip'
import { getGazePlotterSession } from '$lib/session/context'
import { isTextEntryTarget } from '$lib/workspace/keys'
import { NONE } from '$lib/data/parts/table'
import { formatPlaybackTime } from '$lib/shared/format'
import { useMediaCache } from '../mediaCache.svelte'
import { usePlayer } from '../playback.svelte'
import type { PlotHost } from '../plotHost.svelte'
import { mediaNote } from '../stimulusSpace'
import {
  getTileStack, showBoardTooltip, useSurfaceHandle,
  type Board, type SurfaceRect as Rect,
} from './board.svelte'

export type { Rect }

type Handle = PlotHandle<unknown, PlotHit<unknown>, PlotState<unknown>>
type StripHandle = PlotHandle<PlaybackInput, PlotHit<PlaybackTarget>, PlaybackState>
type AnyHandle = Handle | StripHandle

/** The playback's invisible controls: where they stand over the drawn ones and what they do. */
export interface PlaybackMirror {
  readonly key: Rect
  readonly track: Rect
  readonly playing: boolean
  readonly disabled: boolean
  readonly length: number
  readonly value: number
  readonly valueText: string
  toggle(): void
  seek(covered: number): void
  commitTime(): void
  keydown(event: KeyboardEvent): void
  keyup(event: KeyboardEvent): void
}

/** A trail dragged into the rail's first share of this size is all of it. */
const TRAIL_ALL_SHARE = 0.01
const STEP_MS = 100
/** A press here acts on the plot: the grid neither selects nor moves the tile. */
const PRESS_KINDS = new Set(['play', 'scrub', 'join', 'trail', 'more'])

const kindOf = (t: unknown): string | null =>
  typeof t === 'object' && t !== null && 'kind' in t && typeof t.kind === 'string' ? t.kind : null

const timeOf = (t: unknown): number | null =>
  typeof t === 'object' && t !== null && 'time' in t && typeof t.time === 'number' ? t.time : null

/** Equal hit targets: the same fields, arrays compared element by element. */
function sameTarget(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((v, i) => v === b[i])
  }
  const ka = Object.keys(a)
  if (ka.length !== Object.keys(b).length) return false
  const ra = a as Record<string, unknown>
  const rb = b as Record<string, unknown>
  return ka.every(k => {
    const p = ra[k], q = rb[k]
    return p === q || (Array.isArray(p) && Array.isArray(q) && p.length === q.length && p.every((v, i) => v === q[i]))
  })
}

export function usePlotDriver(o: {
  view: () => PlotView
  rect: () => Rect
  strip: () => Rect | null
  host: () => PlotHost
  board: () => Board
}): {
  readonly mirror: Attachment<HTMLElement>
  readonly stripMirror: Attachment<HTMLElement>
  readonly playback: PlaybackMirror | null
  readonly label: string
} {
  const tooltip = useTooltip()
  const contextMenu = useContextMenu()
  const stack = getTileStack()
  let report: (error: unknown) => void = (error) => console.error('A plot could not be drawn:', error)
  try {
    const { errorService } = getGazePlotterSession()
    report = (cause) =>
      errorService.report({
        origin: 'plot',
        severity: 'recoverable',
        userMessage: `${o.view().kit.name} could not be drawn.`,
        cause,
        context: { kit: o.view().kit.name },
      })
  } catch {
    // Outside a session tree (a bare test mount).
  }

  let hover = $state.raw<unknown>(null)

  // ── Playback and media of a stimulus view (view.stimulus).
  const stimulus = $derived(o.view().stimulus ?? null)
  const hasStimulusData = $derived(stimulus !== null && stimulus.dataEnd !== null)
  const medium = $derived(hasStimulusData ? (stimulus?.medium ?? null) : null)
  const file = $derived(medium && medium.file !== NONE ? medium.file : null)
  const kind = $derived(file === null ? null : (medium?.kind ?? null))
  const playbackOff = $derived(stimulus?.playbackOff ?? null)
  const playback = $derived(stimulus === null || playbackOff ? null : o.host().playback)
  const videoStart = $derived((medium?.startUs ?? 0) / 1000)

  const media = useMediaCache()
  const image = $derived.by(() => {
    if (file === null || kind !== 'image') return null
    void media.version
    return media.picture(file)
  })
  const source = $derived(file === null || kind !== 'video' ? null : media.video(file))
  const mediaFailed = $derived.by(() => {
    if (file === null) return false
    void media.version
    return kind === 'video' ? (source?.error ?? null) !== null : media.failed(file)
  })

  const player = usePlayer({
    stimulus: () => stimulus,
    playback: () => playback,
    kind: () => kind,
    videoEnd: () => (source?.info ? videoStart + source.info.durationUs / 1000 : 0),
  })

  let trailDraft = $state<number | null>(null)
  const trailLength = $derived(stimulus?.trailLength ?? 0)
  const trail = $derived(trailDraft ?? trailLength)
  const playTime = $derived(playbackOff ? null : player.playTime)
  const frame = $derived.by(() => {
    if (!source || playTime === null) return null
    void source.version
    const us = (playTime - videoStart) * 1000
    source.ahead(player.isPlaying ? us : null, stimulus?.settings.playbackSpeed ?? 1)
    return source.peek(us) ?? (player.clock ? source.nearest(us) : null)
  })
  const playbackState = $derived<PlaybackState>(
    stimulus === null ? PARKED_PLAYBACK : { time: playTime, playing: player.isPlaying, trail }
  )
  const rail = $derived(stimulus?.covered?.spans ?? Float64Array.of(player.span.start, player.span.end))
  const railMs = $derived(railCovered(rail, Infinity))
  const playbackDisabled = $derived(
    player.span.end - player.span.start <= 0 || !player.clock || (kind === 'video' && !(source?.info ?? null) && !mediaFailed)
  )
  const playbackInput = $derived<PlaybackInput | null>(
    !hasStimulusData
      ? null
      : {
          rail,
          event: stimulus?.covered?.event ?? '',
          enabled: playback !== null && !playbackDisabled,
          note: (mediaFailed && kind !== null ? mediaNote(kind) : null) ?? playbackOff,
        }
  )

  // ── The plot and playback handles on the board.
  // Memoized `$derived` so a new view/input with the same kit never re-registers the handle.
  const kit = $derived(o.view().kit)
  const plays = $derived(playbackInput !== null && o.strip() !== null)
  const input = $derived(o.view().input)
  const state = $derived<PlotState<unknown>>({
    hover,
    highlights: o.host().highlights(),
    cursor: o.host().cursor(),
    playback: playbackState,
  })

  const plotHandle = useSurfaceHandle<unknown, PlotHit<unknown>, PlotState<unknown>>({
    surface: () => o.board().surface,
    kit: () => kit,
    input: () => input,
    rect: o.rect,
    state: () => state,
    onAdd(h) {
      const board = o.board()
      const kitName = kit.name
      board.onError(h.id, (error) => {
        if (stack) stack.failure = `${kitName} could not be drawn. Changing its settings tries again.`
        report(error)
      })
      const raise = { raise: () => { h.raise(); stripHandle.current?.raise() } }
      if (stack) stack.plot = raise
      return () => {
        if (stack && stack.plot === raise) stack.plot = null
        board.onError(h.id, null)
        hover = null
      }
    },
    onInput() {
      if (stack) stack.failure = null
      untrack(rehit)
    },
  })

  const stripHandle = useSurfaceHandle<PlaybackInput, PlotHit<PlaybackTarget>, PlaybackState>({
    surface: () => o.board().surface,
    kit: () => (plays ? playbackKit : null),
    input: () => playbackInput,
    rect: o.strip,
    state: () => playbackState,
  })

  // Time and trail, every playback tick.
  $effect(() => {
    const h = plotHandle.current
    if (!h || stimulus === null) return
    const time = playTime ?? PARKED
    const kept = trail > 0 ? trail : Infinity
    h.setTime(time, kept)
    stripHandle.current?.setTime(time, kept)
  })

  // The stimulus, only when the picture or decoded frame itself changes (not on every tick).
  $effect(() => {
    const h = plotHandle.current
    if (!h || stimulus === null || file === null) return
    h.setImage(STIMULUS_SLOT, kind === 'video' ? frame : image)
  })

  $effect(() => {
    if (contextMenu.current) tooltip.update(null, 0)
  })

  // ── Pointer, on the sheet's mirror or the strip's.
  let on: { readonly element: HTMLElement; readonly handle: () => AnyHandle | null } | null = null
  let pointer: { x: number; y: number } | null = null
  let last: PlotHit<unknown> | null = null
  let tooltipShown = false
  let press: { move(event: PointerEvent): void; up(event: PointerEvent): void; element: HTMLElement | null } | null = null

  const canvasPoint = (clientX: number, clientY: number) => {
    const rect = o.board().canvas?.getBoundingClientRect()
    return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) }
  }
  const placementOf = (h: AnyHandle) => {
    try { return h.snapshot().placement } catch { return null }
  }
  const deviceAt = (h: AnyHandle, clientX: number, clientY: number) => {
    const p = canvasPoint(clientX, clientY)
    const placement = placementOf(h)
    const r = o.board().surface?.pixelRatio ?? 1
    return { x: p.x * r - (placement?.x ?? 0), y: p.y * r - (placement?.y ?? 0) }
  }

  function styleFor(hit: PlotHit<unknown> | null): string {
    const k = kindOf(hit?.target)
    if (hit?.toggle || k === 'play' || k === 'scrub' || k === 'join' || k === 'trail') return 'pointer'
    if (k === 'more') return 'zoom-in'
    return hit ? 'crosshair' : ''
  }

  function showTooltip(h: AnyHandle, hit: PlotHit<unknown>): void {
    const highlighted = o.host().highlights()
    const toggleRows = hit.toggle ? highlightRows(hit.toggle.name, highlighted.includes(hit.toggle.ref)) : []
    const rows = toggleRows.concat(hit.rows)
    if (rows.length === 0 || contextMenu.current) {
      if (tooltipShown) tooltip.update(null, 0)
      tooltipShown = false
      return
    }
    showBoardTooltip(o.board(), tooltip, h, hit.x, hit.y, rows)
    tooltipShown = true
  }

  function publish(hit: PlotHit<unknown> | null): void {
    const c = hit?.cursor
    const scrub = kindOf(hit?.target) === 'scrub' ? timeOf(hit?.target) : null
    const times = c?.times ?? (scrub === null ? undefined : [scrub])
    const participants = c?.participants
    o.host().publish(
      times || participants
        ? { times: times && (() => times), participants: participants && (() => participants) }
        : null
    )
  }

  function hitAt(clientX: number, clientY: number): void {
    const h = on?.handle() ?? null
    const element = on?.element ?? null
    if (!h || !element) return
    const p = canvasPoint(clientX, clientY)
    const hit: PlotHit<unknown> | null = h.hit(p.x, p.y)
    const changed = !sameTarget(last?.target ?? null, hit?.target ?? null)
    last = hit
    if (changed) {
      hover = h === plotHandle.current ? (hit?.target ?? null) : null
      publish(hit)
    }
    if (hit) showTooltip(h, hit)
    else if (tooltipShown) {
      tooltip.update(null, 0)
      tooltipShown = false
    }
    element.style.cursor = styleFor(hit)
    element.toggleAttribute('data-block-select', !!hit?.toggle || PRESS_KINDS.has(kindOf(hit?.target) ?? ''))
  }

  function rehit(): void {
    const surface = o.board().surface
    if (!surface || pointer === null) return
    void surface.whenIdle().then(() => {
      if (pointer !== null && press === null) hitAt(pointer.x, pointer.y)
    })
  }

  function leave(): void {
    pointer = null
    if (press !== null) return
    last = null
    hover = null
    o.host().publish(null)
    if (tooltipShown) tooltip.update(null, 0)
    tooltipShown = false
    if (on) {
      on.element.style.cursor = ''
      on.element.removeAttribute('data-block-select')
    }
    on = null
  }

  function startPress(event: PointerEvent): void {
    const h = on?.handle() ?? null
    if (!h || event.button !== 0) return
    hitAt(event.clientX, event.clientY)
    const hit = last
    const k = kindOf(hit?.target)
    const host = o.host()
    const pb = host.playback
    if (hit?.toggle) {
      host.toggleHighlight(hit.toggle.ref)
      event.stopPropagation()
      untrack(() => showTooltip(h, hit))
      return
    }
    if (k === 'more') {
      host.visit()
      event.stopPropagation()
      return
    }
    if (k === 'play') {
      if (!playbackDisabled) pb?.toggle()
      event.stopPropagation()
      return
    }
    if ((k === 'scrub' || k === 'join') && pb && !playbackDisabled) {
      const placement = placementOf(h)
      if (!placement) return
      const seekAt = (e: PointerEvent) => pb.seek(playbackTimeAt(placement, rail, deviceAt(h, e.clientX, e.clientY).x))
      seekAt(event)
      capture(event, { move: seekAt, up: () => pb.commitTime() })
      return
    }
    if (k === 'trail' && pb && playTime !== null) {
      const placement = placementOf(h)
      const now = playTime
      if (!placement) return
      const draftAt = (e: PointerEvent) => {
        const at = playbackTimeAt(placement, rail, deviceAt(h, e.clientX, e.clientY).x)
        trailDraft = railCovered(rail, at) <= railMs * TRAIL_ALL_SHARE ? 0 : Math.max(100, Math.round((now - at) / 10) * 10)
      }
      draftAt(event)
      capture(event, {
        move: draftAt,
        up: () => {
          const next = trailDraft
          trailDraft = null
          if (next !== null && next !== trailLength) pb.commitWindow(next)
        },
      })
    }
  }

  function capture(event: PointerEvent, then: { move(event: PointerEvent): void; up(event: PointerEvent): void }): void {
    event.stopPropagation()
    event.preventDefault()
    const element = on?.element ?? null
    element?.setPointerCapture(event.pointerId)
    if (tooltipShown) tooltip.update(null, 0)
    tooltipShown = false
    press = { ...then, element }
  }

  function endPress(event: PointerEvent): void {
    const current = press
    if (current === null) return
    press = null
    current.up(event)
    current.element?.releasePointerCapture?.(event.pointerId)
    if (pointer !== null) hitAt(pointer.x, pointer.y)
    else leave()
  }

  // Space plays the plot under the pointer, as on the drawn key.
  function onWindowKeydown(event: KeyboardEvent): void {
    if (event.code !== 'Space' || event.ctrlKey || event.metaKey || event.altKey) return
    if (!playback || playbackDisabled || pointer === null || isTextEntryTarget(event)) return
    event.preventDefault()
    playback.toggle()
  }
  $effect(() => {
    if (stimulus === null) return
    window.addEventListener('keydown', onWindowKeydown)
    return () => window.removeEventListener('keydown', onWindowKeydown)
  })

  const mirrorOf = (of: () => AnyHandle | null): Attachment<HTMLElement> => (node) => {
    const enter = () => { if (press === null) on = { element: node, handle: of } }
    const move = (event: PointerEvent) => {
      pointer = { x: event.clientX, y: event.clientY }
      if (press !== null) press.move(event)
      else { enter(); hitAt(event.clientX, event.clientY) }
    }
    const down = (event: PointerEvent) => { enter(); startPress(event) }
    const up = (event: PointerEvent) => endPress(event)
    const out = () => leave()
    node.addEventListener('pointermove', move)
    node.addEventListener('pointerdown', down)
    node.addEventListener('pointerup', up)
    node.addEventListener('pointercancel', up)
    node.addEventListener('pointerleave', out)
    return () => {
      node.removeEventListener('pointermove', move)
      node.removeEventListener('pointerdown', down)
      node.removeEventListener('pointerup', up)
      node.removeEventListener('pointercancel', up)
      node.removeEventListener('pointerleave', out)
      if (on?.element === node) {
        if (pointer !== null || last !== null) o.host().publish(null)
        if (tooltipShown) tooltip.update(null, 0)
        on = null
      }
    }
  }

  // ── Settled-frame mirrors: playback control geometry & placeholder a11y text.
  let placed = $state(0)
  let said = $state<string | null>(null)
  $effect(() => {
    const surface = o.board().surface
    const h = plotHandle.current
    const s = stripHandle.current
    if (!surface || (!h && !s)) return
    void o.rect()
    void o.strip()
    void input
    void playbackInput
    void surface.camera.zoom
    let live = true
    void surface.whenIdle().then(() => {
      if (!live) return
      if (s) placed++
      if (h) {
        try {
          const snap = h.snapshot()
          said = placeholderSaid(snap.scene, snap.placement)
        } catch {
          said = null
        }
      }
    })
    return () => { live = false }
  })

  const playbackMirror = $derived.by((): PlaybackMirror | null => {
    void placed
    const h = stripHandle.current
    const surface = o.board().surface
    const pb = playback
    if (!h || !surface || !pb) return null
    const placement = untrack(() => placementOf(h))
    if (!placement) return null
    const scale = 1 / (surface.pixelRatio * surface.camera.zoom)
    const box = (b: number): Rect => ({
      x: boxValue(placement.boxes, b, 0) * scale,
      y: boxValue(placement.boxes, b, 1) * scale,
      width: boxValue(placement.boxes, b, 2) * scale,
      height: boxValue(placement.boxes, b, 3) * scale,
    })
    const shown = playTime ?? player.span.end
    const value = railCovered(rail, shown)
    return {
      key: box(PLAYBACK_BOX.KEY),
      track: box(PLAYBACK_BOX.TRACK),
      playing: player.isPlaying,
      disabled: playbackDisabled,
      length: railMs,
      value,
      valueText: formatPlaybackTime(shown),
      toggle: () => pb.toggle(),
      seek: (c) => pb.seek(railTime(rail, c)),
      commitTime: () => pb.commitTime(),
      keydown(event) {
        const sign = event.key === 'ArrowRight' || event.key === 'ArrowUp' ? 1 : event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 0
        if (sign === 0 || playbackDisabled) return
        event.preventDefault()
        pb.seek(railTime(rail, Math.min(Math.max(value + sign * (event.shiftKey ? 10 : 1) * STEP_MS, 0), railMs)))
      },
      keyup(event) {
        if (event.key.startsWith('Arrow')) pb.commitTime()
      },
    }
  })

  return {
    mirror: mirrorOf(() => plotHandle.current),
    stripMirror: mirrorOf(() => stripHandle.current),
    get playback() { return playbackMirror },
    get label() {
      const name = o.view().kit.name
      return said === null ? name : `${name}. ${said}`
    },
  }
}
