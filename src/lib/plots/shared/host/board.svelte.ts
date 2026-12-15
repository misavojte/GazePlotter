/**
 * The board: one WebGL surface under the workspace that draws every plot and
 * every tile frame, fed the same camera as the DOM grid above it in the same
 * frame. Plots find it through the component context (`getBoard`); a plot
 * outside a board (the export preview) makes one of its own over its canvas.
 *
 * Render on demand only: the surface schedules a frame when a setter runs or
 * a fade is under way, and none at rest.
 */
import { getContext, setContext, untrack } from 'svelte'
import type { Attachment } from 'svelte/attachments'
import { getGazePlotterSession } from '$lib/session/context'
import { attachCanvas } from '$lib/render/board/attach'
import { createSurface } from '$lib/render/board/surface'
import { createWebGLBackend, openWebGLContext } from '$lib/render/gl/backend'
import type { TooltipRow } from '$lib/render/chrome/hover'
import type { Decision, PlotKit } from '$lib/render/kit'
import type { PlotHandle, Surface } from '$lib/render/surface'
import { loadText } from '$lib/render/text/load'
import { estimateTooltipWidth, type TooltipState } from '$lib/tooltip/tooltipState.svelte'

export interface SurfaceRect {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/** A tooltip stands this far right of and below what it points at, CSS px. */
const TOOLTIP_OFFSET = 5

/** Places a board hit's tooltip next to `(x, y)` in handle device px. */
export function showBoardTooltip(
  board: Board,
  tooltip: Pick<TooltipState, 'update'>,
  handle: PlotHandle<unknown, unknown, unknown>,
  x: number,
  y: number,
  rows: readonly TooltipRow[]
): void {
  const at = board.clientOf(handle, x, y)
  const content = [...rows]
  tooltip.update({
    content,
    x: at.x + TOOLTIP_OFFSET,
    y: at.y + TOOLTIP_OFFSET,
    width: estimateTooltipWidth(content),
  })
}

/**
 * Registers a kit on a board's surface while `surface` and `kit` are present,
 * fades it in on the next frame, and keeps its input, rect and state synced.
 */
export function useSurfaceHandle<Input, Hit, State>(opts: {
  surface: () => Surface | null
  kit: () => PlotKit<Input, Decision, Hit, State> | null
  input: () => Input | null
  rect: () => SurfaceRect | null
  state: () => State
  onAdd?: (handle: PlotHandle<Input, Hit, State>) => (() => void) | void
  onInput?: () => void
}): { readonly current: PlotHandle<Input, Hit, State> | null } {
  let handle = $state.raw<PlotHandle<Input, Hit, State> | null>(null)
  let sent: Input | null = null
  const surface = $derived(opts.surface())
  const kit = $derived(opts.kit())

  $effect(() => {
    const s = surface
    const k = kit
    if (!s || !k) return
    return untrack(() => {
      const first = opts.input()
      const r = opts.rect()
      if (first === null || r === null) return
      const h = s.add(k, first, r.x, r.y, r.width, r.height)
      sent = first
      h.setState(opts.state())
      h.setOpacity(0)
      const frame = requestAnimationFrame(() => h.setOpacity(1))
      h.raise()
      const cleanup = opts.onAdd?.(h)
      handle = h
      return () => {
        cancelAnimationFrame(frame)
        cleanup?.()
        h.remove()
        if (handle === h) handle = null
      }
    })
  })

  $effect(() => {
    const next = opts.input()
    const h = handle
    if (!h || next === null || next === sent) return
    sent = next
    h.setInput(next)
    opts.onInput?.()
  })

  $effect(() => {
    const r = opts.rect()
    if (r !== null) handle?.setRect(r.x, r.y, r.width, r.height)
  })

  $effect(() => {
    const s = opts.state()
    handle?.setState(s)
  })

  return {
    get current() {
      return handle
    },
  }
}

export interface Board {
  /** Null until the font and WebGL are ready, null again once the canvas is gone. */
  readonly surface: Surface | null
  readonly canvas: HTMLCanvasElement | null
  /** On the canvas the surface draws into: `{@attach board.attach}`. */
  attach: Attachment<HTMLCanvasElement>
  /** Where what plot `plot` throws while it is drawn goes; null unregisters. */
  onError(plot: number, report: ((error: unknown) => void) | null): void
  /** Device px from a plot's origin to client px. */
  clientOf(handle: PlotHandle<unknown, unknown, unknown>, x: number, y: number): { x: number; y: number }
}

type Report = (error: unknown) => void

/** What a board reports that no plot owns: the session's error service, else the console. */
function boardReport(): Report {
  try {
    const { errorService } = getGazePlotterSession()
    return (cause) => errorService.report({
      origin: 'plot',
      severity: 'recoverable',
      userMessage: 'Plots could not be drawn.',
      cause,
    })
  } catch {
    // Outside a session tree (a bare test mount).
    return (cause) => console.error('Plots could not be drawn:', cause)
  }
}

/** Call during component init: the session's error service is read from the context. */
export function createBoard(): Board {
  let surface = $state.raw<Surface | null>(null)
  let canvas = $state.raw<HTMLCanvasElement | null>(null)
  const reporters = new Map<number, Report>()
  const report = boardReport()
  // A draw that fails fails every frame: said once.
  let drawReported = false

  const onError = (error: unknown, plot: number | null): void => {
    if (plot !== null) {
      const own = reporters.get(plot)
      if (own) own(error)
      else console.error(error)
      return
    }
    if (drawReported) return
    drawReported = true
    report(error)
  }

  const attach: Attachment<HTMLCanvasElement> = (node) => {
    let gone = false
    let own: Surface | null = null
    let detach: (() => void) | null = null
    loadText()
      .then(({ text }) => {
        if (gone) return
        const backend = createWebGLBackend(openWebGLContext(node))
        own = createSurface(backend, text, (callback) => requestAnimationFrame(callback), {
          background: [0, 0, 0, 0],
          reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
          onError,
        })
        detach = attachCanvas(own, node)
        canvas = node
        surface = own
      })
      .catch((error: unknown) => {
        if (!gone) report(error)
      })
    return () => {
      gone = true
      detach?.()
      if (surface === own) {
        surface = null
        canvas = null
      }
      own?.dispose()
    }
  }

  return {
    get surface() {
      return surface
    },
    get canvas() {
      return canvas
    },
    attach,
    onError(plot, reporter) {
      if (reporter === null) reporters.delete(plot)
      else reporters.set(plot, reporter)
    },
    clientOf(handle, x, y) {
      const rect = canvas?.getBoundingClientRect()
      const ratio = surface?.pixelRatio ?? 1
      let originX = 0
      let originY = 0
      try {
        const { placement } = handle.snapshot()
        originX = placement.x
        originY = placement.y
      } catch {
        // Not drawn yet: nothing of it is under a pointer either.
      }
      return { x: (rect?.left ?? 0) + (originX + x) / ratio, y: (rect?.top ?? 0) + (originY + y) / ratio }
    },
  }
}

const BOARD = Symbol('board')
const TILE_STACK = Symbol('tile-stack')

export function setBoard(board: Board): void {
  setContext(BOARD, board)
}

/** The board this component draws on, or null outside one. */
export function getBoard(): Board | null {
  return getContext<Board | undefined>(BOARD) ?? null
}

/**
 * A tile and the plot on it, its playback included, raised together so the
 * plot always paints over its own frame. GridItem sets it; Plot.svelte fills
 * in `plot`.
 */
export interface TileStack {
  plot: { raise(): void } | null
  raise(): void
  /** Why the plot could not be drawn, for the tile's warning; null while it draws. */
  failure: string | null
}

export function setTileStack(stack: TileStack): void {
  setContext(TILE_STACK, stack)
}

export function getTileStack(): TileStack | null {
  return getContext<TileStack | undefined>(TILE_STACK) ?? null
}
