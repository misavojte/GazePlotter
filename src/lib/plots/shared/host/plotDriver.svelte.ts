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
  PARKED_PLAYBACK, PLAYBACK_BOX, playbackKit, playbackTimeAt, railCovered, railTime, type PlaybackInput, type PlaybackState, type PlaybackTarget,
} from '$lib/render/chrome/playback'
import { highlightRows, type PlotHit, type PlotState } from '$lib/render/chrome/hover'
import { placeholderSaid } from '$lib/render/chrome/placeholder'
import { STIMULUS_SLOT } from '$lib/render/chrome/stimulus'
import { useContextMenu } from '$lib/context-menu'
import { useTooltip } from '$lib/tooltip'
import { estimateTooltipWidth } from '$lib/tooltip/tooltipState.svelte'
import { getGazePlotterSession } from '$lib/session/context'
import { isTextEntryTarget } from '$lib/workspace/keys'
import { NONE } from '$lib/data/parts/table'
import { formatPlaybackTime } from '$lib/shared/format'
import { useMediaCache } from '../mediaCache.svelte'
import { usePlayer } from '../playback.svelte'
import type { PlotHost } from '../plotHost.svelte'
import { mediaNote } from '../stimulusSpace'
import { getTileStack, type Board } from './board.svelte'

export interface Rect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

type Handle = PlotHandle<unknown, PlotHit<unknown>, PlotState<unknown>>
type StripHandle = PlotHandle<PlaybackInput, PlotHit<PlaybackTarget>, PlaybackState>
/** The plot's handle or its playback's: the pointer handling serves both. */
type AnyHandle = Handle | StripHandle

/** The playback's invisible controls: where they stand over the drawn ones and what they do. */
export interface PlaybackMirror {
  /** The play key and the rail, CSS px of the strip's mirror element. */
  readonly key: Rect
  readonly track: Rect
  readonly playing: boolean
  readonly disabled: boolean
  /** The scrubber in covered time, ms: what the range input shows. */
  readonly length: number
  readonly value: number
  readonly valueText: string
  toggle(): void
  /** A covered time from the range input. */
  seek(covered: number): void
  commitTime(): void
  /** Arrows step a tenth of a second, a second with Shift, as the drawn scrubber's time reads. */
  keydown(event: KeyboardEvent): void
  keyup(event: KeyboardEvent): void
}

/** A tooltip stands this far right of and below what it points at, CSS px. */
const TOOLTIP_OFFSET = 5
/** A trail dragged into the rail's first share of this size is all of it. */
const TRAIL_ALL_SHARE = 0.01
const STEP_MS = 100

function kindOf(target: unknown): string | null {
  return typeof target === 'object' && target !== null && 'kind' in target && typeof target.kind === 'string' ? target.kind : null
}

function timeOf(target: unknown): number | null {
  return typeof target === 'object' && target !== null && 'time' in target && typeof target.time === 'number' ? target.time : null
}

/** Equal hit targets: the same fields, arrays compared element by element. */
function sameTarget(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((v, i) => v === b[i])
  }
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  const ra = a as Record<string, unknown>
  const rb = b as Record<string, unknown>
  for (const key of ka) {
    const p = ra[key]
    const q = rb[key]
    if (p === q) continue
    if (!Array.isArray(p) || !Array.isArray(q) || p.length !== q.length || !p.every((v, i) => v === q[i])) return false
  }
  return true
}

/** A press here acts on the plot: the grid neither selects nor moves the tile. */
const PRESS_KINDS = new Set(['play', 'scrub', 'join', 'trail', 'more'])

export function usePlotDriver(o: {
  view: () => PlotView
  rect: () => Rect
  /** The playback strip under the sheet, board px; null for a plot without one (or off a board). */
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

  let handle = $state.raw<Handle | null>(null)
  let hover = $state.raw<unknown>(null)

  // ── Playback and media of a stimulus view (view.stimulus): the player, the decoded medium and the frame shown.
  const stimulus = $derived(o.view().stimulus ?? null)
  // Per field, so an equal value in a new view re-runs no player effect.
  const dataEnd = $derived(stimulus?.dataEnd ?? null)
  // A view with nothing to play (a placeholder) joins idle: no medium, moment or speed of its own.
  const settings = $derived(stimulus === null || dataEnd === null ? null : stimulus.settings)
  const medium = $derived(settings ? (stimulus?.medium ?? null) : null)
  // The file the medium shows: its bytes are what is decoded.
  const file = $derived(medium && medium.file !== NONE ? medium.file : null)
  const kind = $derived(file === null ? null : (medium?.kind ?? null))
  const trailLength = $derived(stimulus?.trailLength ?? 0)
  const playbackSpeed = $derived(settings?.playbackSpeed ?? 1)
  const playbackOff = $derived(stimulus?.playbackOff ?? null)
  const covered = $derived(stimulus?.covered ?? null)
  const savedTime = $derived(playbackOff ? null : (settings?.playTime ?? null))
  const spanStart = $derived(stimulus?.span.start ?? 0)
  const spanEnd = $derived(stimulus?.span.end ?? 0)
  // Off: the plot never joins the clock, so it stays parked on everything.
  const playback = $derived(stimulus === null || playbackOff ? null : o.host().playback)

  // A medium that can't be decoded falls back to the fixation clock, and the playback says why.
  const media = useMediaCache()
  /** A picture: null while it decodes; reads the cache version so it is set again when it is ready. */
  const image = $derived.by(() => {
    if (file === null || kind !== 'image') return null
    void media.version
    return media.picture(file)
  })
  /** A video's frames. */
  const source = $derived(file === null || kind !== 'video' ? null : media.video(file))
  const mediaFailed = $derived.by(() => {
    if (file === null) return false
    void media.version
    return kind === 'video' ? (source?.error ?? null) !== null : media.failed(file)
  })
  /** When the video's first frame shows, cell ms. */
  const videoStart = $derived((medium?.startUs ?? 0) / 1000)

  // `playTime` null shows everything: an image's idle state.
  const player = usePlayer({
    playback: () => playback,
    kind: () => kind,
    videoEnd: () => (source?.info ? videoStart + source.info.durationUs / 1000 : 0),
    hasData: () => dataEnd !== null,
    dataEnd: () => dataEnd ?? 0,
    timelineStart: () => spanStart,
    timelineEnd: () => spanEnd,
    speed: () => playbackSpeed,
    trailLength: () => trailLength,
    savedTime: () => savedTime,
    spans: () => covered?.spans ?? null,
  })

  /** A trail length being dragged on the playback rail, until it is committed. */
  let trailDraft = $state<number | null>(null)
  const trail = $derived(trailDraft ?? trailLength)
  const playTime = $derived(playbackOff ? null : player.playTime)
  /**
   * The video's frame at the moment shown, decoding ahead while it plays. On a
   * clock the nearest decoded frame shows while that one decodes.
   */
  const frame = $derived.by(() => {
    if (!source || playTime === null) return null
    void source.version
    const us = (playTime - videoStart) * 1000
    source.ahead(player.isPlaying ? us : null, playbackSpeed)
    return source.peek(us) ?? (player.clock ? source.nearest(us) : null)
  })
  const playbackState = $derived<PlaybackState>(
    stimulus === null ? PARKED_PLAYBACK : { time: playTime, playing: player.isPlaying, trail }
  )
  const playbackNote = $derived(mediaFailed && kind !== null ? mediaNote(kind) : null)
  /** The rail the control draws: the covered spans, else the player's span. */
  const rail = $derived(covered?.spans ?? Float64Array.of(player.span.start, player.span.end))
  const railMs = $derived(railCovered(rail, Infinity))
  const playbackDisabled = $derived(
    player.span.end - player.span.start <= 0 || !player.clock || (kind === 'video' && !(source?.info ?? null) && !mediaFailed)
  )

  // ── What the kits see.
  const input = $derived(o.view().input)
  /** The playback control's input: none for a plot that does not play or has nothing to play. */
  const playbackInput = $derived<PlaybackInput | null>(
    stimulus === null || dataEnd === null
      ? null
      : { rail, event: covered?.event ?? '', enabled: playback !== null && !playbackDisabled, note: playbackNote ?? playbackOff }
  )
  const state = $derived<PlotState<unknown>>({
    hover,
    highlights: o.host().highlights(),
    cursor: o.host().cursor(),
    playback: playbackState,
  })

  /** The input the handle holds: a new view's input object is a new input. */
  let sent: unknown = null

  // A view rebuilt around the same kit is the same plot: only its input is new.
  const kit = $derived(o.view().kit)

  // Registers the plot while the surface lives; a new kit is a new plot.
  $effect(() => {
    const board = o.board()
    const surface = board.surface
    const registered = kit
    if (!surface) return
    return untrack(() => {
      const r = o.rect()
      const h: Handle = surface.add(registered, input, r.x, r.y, r.width, r.height)
      sent = input
      h.setState(state)
      board.onError(h.id, (error) => {
        // The tile takes the warning and says it until the next input.
        if (stack) stack.failure = `${registered.name} could not be drawn. Changing its settings tries again.`
        report(error)
      })
      // Enters by opacity alone.
      h.setOpacity(0)
      const entrance = requestAnimationFrame(() => h.setOpacity(1))
      const raise = { raise: () => { h.raise(); strip?.raise() } }
      if (stack) stack.plot = raise
      h.raise()
      handle = h
      return () => {
        cancelAnimationFrame(entrance)
        if (stack && stack.plot === raise) stack.plot = null
        board.onError(h.id, null)
        h.remove()
        if (handle === h) handle = null
        hover = null
      }
    })
  })

  $effect(() => {
    const next = input
    const h = handle
    if (!h || next === sent) return
    sent = next
    if (stack) stack.failure = null
    h.setInput(next)
    untrack(rehit)
  })

  $effect(() => {
    const { x, y, width, height } = o.rect()
    handle?.setRect(x, y, width, height)
  })

  $effect(() => {
    const s = state
    handle?.setState(s)
  })

  // ── The playback control under the sheet, while the plot has something to play.
  let strip = $state.raw<StripHandle | null>(null)
  const plays = $derived(playbackInput !== null && o.strip() !== null)
  $effect(() => {
    const surface = o.board().surface
    if (!surface || !plays) return
    return untrack(() => {
      const r = o.strip()
      const first = playbackInput
      if (r === null || first === null) return
      const h: StripHandle = surface.add(playbackKit, first, r.x, r.y, r.width, r.height)
      h.setState(playbackState)
      h.setOpacity(0)
      const entrance = requestAnimationFrame(() => h.setOpacity(1))
      h.raise()
      strip = h
      return () => {
        cancelAnimationFrame(entrance)
        h.remove()
        if (strip === h) strip = null
      }
    })
  })
  $effect(() => {
    const next = playbackInput
    if (next !== null) strip?.setInput(next)
  })
  $effect(() => {
    const r = o.strip()
    if (r !== null) strip?.setRect(r.x, r.y, r.width, r.height)
  })
  $effect(() => {
    const s = playbackState
    strip?.setState(s)
  })

  // Time, trail and the stimulus from the same moment.
  $effect(() => {
    const h = handle
    if (!h) return
    if (stimulus === null) return
    const time = playTime ?? PARKED
    const kept = trail > 0 ? trail : Infinity
    h.setTime(time, kept)
    strip?.setTime(time, kept)
    if (file !== null) h.setImage(STIMULUS_SLOT, kind === 'video' ? frame : image)
  })

  // An open right-click menu covers the plot: hover tooltips wait for it to close.
  $effect(() => {
    if (contextMenu.current) tooltip.update(null, 0)
  })

  // ── Pointer, on the sheet's mirror or the strip's: `on` is the one under it and what it hits.
  let on: { readonly element: HTMLElement; readonly handle: () => AnyHandle | null } | null = null
  /** The last pointer position over a mirror, client px; null outside. */
  let pointer: { x: number; y: number } | null = null
  let last: PlotHit<unknown> | null = null
  let tooltipShown = false
  /** A press in progress: what it does on move and release, and the mirror holding the pointer. */
  let press: { move(event: PointerEvent): void; up(event: PointerEvent): void; element: HTMLElement | null } | null = null

  const canvasPoint = (clientX: number, clientY: number) => {
    const rect = o.board().canvas?.getBoundingClientRect()
    return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) }
  }
  const ratio = () => o.board().surface?.pixelRatio ?? 1
  const placementOf = (h: AnyHandle) => {
    try {
      return h.snapshot().placement
    } catch {
      return null
    }
  }
  /** Device px from a handle's origin under a client point. */
  const deviceAt = (h: AnyHandle, clientX: number, clientY: number) => {
    const p = canvasPoint(clientX, clientY)
    const placement = placementOf(h)
    const r = ratio()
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
    const at = o.board().clientOf(h, hit.x, hit.y)
    tooltip.update({ content: rows, x: at.x + TOOLTIP_OFFSET, y: at.y + TOOLTIP_OFFSET, width: estimateTooltipWidth(rows) })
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

  /** Hits at a client point and applies what changed: hover, the cursor it publishes, the tooltip, the pointer's look. */
  function hitAt(clientX: number, clientY: number): void {
    const h = on?.handle() ?? null
    const element = on?.element ?? null
    if (!h || !element) return
    const p = canvasPoint(clientX, clientY)
    const hit: PlotHit<unknown> | null = h.hit(p.x, p.y)
    const changed = !sameTarget(last?.target ?? null, hit?.target ?? null)
    last = hit
    if (changed) {
      // The plot's own hover is what its sheet shows under the pointer; the strip's is its own.
      hover = h === handle ? (hit?.target ?? null) : null
      publish(hit)
    }
    if (hit) showTooltip(h, hit)
    else if (tooltipShown) {
      tooltip.update(null, 0)
      tooltipShown = false
    }
    element.style.cursor = styleFor(hit)
    const blocks = !!hit?.toggle || PRESS_KINDS.has(kindOf(hit?.target) ?? '')
    element.toggleAttribute('data-block-select', blocks)
  }

  /** The point under a resting pointer may hold something else once the new scene is drawn. */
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
      return
    }
  }

  /** Holds the pointer for a press: moves and the release go to it, and the grid never sees the press. */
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
    const pb = playback
    if (!pb || playbackDisabled || pointer === null || isTextEntryTarget(event)) return
    event.preventDefault()
    pb.toggle()
  }
  $effect(() => {
    if (stimulus === null) return
    window.addEventListener('keydown', onWindowKeydown)
    return () => window.removeEventListener('keydown', onWindowKeydown)
  })

  /** The pointer handling of a mirror over what `of` draws: the sheet's plot or the strip's control. */
  const mirrorOf = (of: () => AnyHandle | null): Attachment<HTMLElement> => (node) => {
    const enter = () => {
      if (press === null) on = { element: node, handle: of }
    }
    const move = (event: PointerEvent) => {
      pointer = { x: event.clientX, y: event.clientY }
      if (press !== null) press.move(event)
      else {
        enter()
        hitAt(event.clientX, event.clientY)
      }
    }
    const down = (event: PointerEvent) => {
      enter()
      startPress(event)
    }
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
      // A plot removed under the pointer gets no pointerleave: it retracts itself.
      if (on?.element === node) {
        if (pointer !== null || last !== null) o.host().publish(null)
        if (tooltipShown) tooltip.update(null, 0)
        on = null
      }
    }
  }
  const mirror = mirrorOf(() => handle)
  const stripMirror = mirrorOf(() => strip)

  // ── The playback's invisible controls, over the drawn key and rail.
  /** Bumped after every frame that may have moved the control. */
  let placed = $state(0)
  $effect(() => {
    const h = strip
    const surface = o.board().surface
    if (!h || !surface) return
    void o.strip()
    void playbackInput
    void surface.camera.zoom
    let live = true
    void surface.whenIdle().then(() => {
      if (live) placed++
    })
    return () => {
      live = false
    }
  })

  // ── What a placeholder says, read once the board settles: the mirror's label carries it, so a
  // sign drawn in place of the text still says it to assistive technology.
  let said = $state<string | null>(null)
  $effect(() => {
    const h = handle
    const surface = o.board().surface
    if (!h || !surface) return
    void o.rect()
    void input
    void surface.camera.zoom
    let live = true
    void surface.whenIdle().then(() => {
      if (!live) return
      try {
        const { scene, placement } = h.snapshot()
        said = placeholderSaid(scene, placement)
      } catch {
        said = null
      }
    })
    return () => {
      live = false
    }
  })

  const playbackMirror = $derived.by((): PlaybackMirror | null => {
    void placed
    const h = strip
    const surface = o.board().surface
    const pb = playback
    if (!h || !surface || !pb) return null
    const placement = untrack(() => placementOf(h))
    if (!placement) return null
    // Device px to the mirror's own CSS px: through the pixel ratio and the board's zoom.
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
        const next = Math.min(Math.max(value + sign * (event.shiftKey ? 10 : 1) * STEP_MS, 0), railMs)
        pb.seek(railTime(rail, next))
      },
      keyup(event) {
        if (event.key.startsWith('Arrow')) pb.commitTime()
      },
    }
  })

  return {
    mirror,
    stripMirror,
    get playback() {
      return playbackMirror
    },
    get label() {
      const name = o.view().kit.name
      return said === null ? name : `${name}. ${said}`
    },
  }
}
