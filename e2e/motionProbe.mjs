/**
 * The in-page half of the motion check (e2e/motion.e2e.ts). Installed as an
 * init script, so it is self-contained: nothing outside the function exists
 * in the page. It drives the board with one synthetic input per animation
 * frame and samples what that frame painted.
 *
 * Sampling happens at the END of a frame: the requestAnimationFrame callback
 * posts a MessageChannel message and the sample is taken in its handler,
 * after the browser's style, layout and paint for that frame. A sample taken
 * inside the rAF callback sees the previous frame's layout and hides one
 * frame of mismatch.
 *
 * Every plot is drawn by the one board canvas (`canvas.board`) at the place
 * of its mirror (`.plot-mirror`), the element over the drawn plot that takes
 * the pointer. A frame is `{ t, z, busy, tiles }`:
 *   t      performance.now() at the start of the rAF callback
 *   z      the board zoom (--board-zoom), NaN without a board
 *   busy   a load is running
 *   tiles  one row per tile whose sheet is in view:
 *          [index, sheet left, top, width, height, mirror left, top, width,
 *           height, board bitmap px across the mirror's width, height] and,
 *          with `ink`, the four edges of the plot's drawn ink under the
 *          mirror (left, right, top, bottom) on screen, relative to the
 *          sheet's centre, in CSS px (NaN without ink).
 */
export function installMotionProbe() {
  /** Frames without any change before the board counts as at rest. */
  const QUIET_FRAMES = 30
  /** Alpha above this is ink. */
  const INK_ALPHA = 128
  /** Ink is also darker than the white sheet: some channel below this. */
  const INK_CHANNEL = 200
  /** Rows or columns per read when looking for the ink's edges. */
  const STRIP = 64

  const indexOf = new Map()
  const names = []
  const insets = new WeakMap()
  /** The scratch canvas a region of the board is copied into for reading. */
  let scratch = null
  let scratchContext = null

  /** A tile's index in the recordings; its name carries its place on the board when first seen. */
  function tileIndex(el, place) {
    let index = indexOf.get(el)
    if (index === undefined) {
      index = names.length
      indexOf.set(el, index)
      names.push(`${el.querySelector('h3')?.textContent?.trim() ?? 'Plot'} #${place}`)
    }
    return index
  }

  /** The sheet's content box on screen: its border box less border and padding, at the scale it is shown. */
  function contentBox(body) {
    const rect = body.getBoundingClientRect()
    let inset = insets.get(body)
    if (!inset) {
      const s = getComputedStyle(body)
      const px = name => parseFloat(s.getPropertyValue(name)) || 0
      inset = {
        left: px('border-left-width') + px('padding-left'),
        right: px('border-right-width') + px('padding-right'),
        top: px('border-top-width') + px('padding-top'),
        bottom: px('border-bottom-width') + px('padding-bottom'),
      }
      insets.set(body, inset)
    }
    const kx = body.offsetWidth > 0 ? rect.width / body.offsetWidth : 1
    const ky = body.offsetHeight > 0 ? rect.height / body.offsetHeight : 1
    return {
      left: rect.left + inset.left * kx,
      top: rect.top + inset.top * ky,
      width: rect.width - (inset.left + inset.right) * kx,
      height: rect.height - (inset.top + inset.bottom) * ky,
    }
  }

  /**
   * Bounding box of the ink in a region of the board's bitmap (bitmap px,
   * whole pixels): [first column, last column + 1, first row, last row + 1]
   * relative to the region, or null. The region is copied out of the WebGL
   * canvas once (a copy after the frame reads what the frame presented), then
   * read in strips from each side inwards.
   */
  function inkBox(board, rx, ry, W, H) {
    if (W <= 0 || H <= 0) return null
    if (!scratch) {
      scratch = document.createElement('canvas')
      scratchContext = scratch.getContext('2d', { willReadFrequently: true })
    }
    if (!scratchContext) return null
    if (scratch.width !== W || scratch.height !== H) {
      scratch.width = W
      scratch.height = H
    }
    const ctx = scratchContext
    ctx.clearRect(0, 0, W, H)
    ctx.drawImage(board, rx, ry, W, H, 0, 0, W, H)
    // One pixel per 32-bit word: red is the low byte, alpha the top byte on a little-endian machine.
    const read = (x, y, w, h) => new Uint32Array(ctx.getImageData(x, y, w, h).data.buffer)
    const ink = word => word >>> 24 > INK_ALPHA && Math.min(word & 255, (word >>> 8) & 255, (word >>> 16) & 255) < INK_CHANNEL
    let y0 = -1
    for (let top = 0; top < H && y0 < 0; top += STRIP) {
      const px = read(0, top, W, Math.min(STRIP, H - top))
      for (let i = 0; i < px.length; i++) {
        if (ink(px[i])) {
          y0 = top + Math.floor(i / W)
          break
        }
      }
    }
    if (y0 < 0) return null
    let y1 = y0
    for (let bottom = H, found = false; bottom > y0 && !found; bottom -= STRIP) {
      const top = Math.max(y0, bottom - STRIP)
      const px = read(0, top, W, bottom - top)
      for (let i = px.length - 1; i >= 0; i--) {
        if (ink(px[i])) {
          y1 = top + Math.floor(i / W)
          found = true
          break
        }
      }
    }
    const rows = y1 - y0 + 1
    let x0 = 0
    for (let left = 0, found = false; left < W && !found; left += STRIP) {
      const w = Math.min(STRIP, W - left)
      const px = read(left, y0, w, rows)
      let best = w
      for (let r = 0; r < rows; r++) {
        for (let x = 0; x < best; x++) {
          if (ink(px[r * w + x])) {
            best = x
            break
          }
        }
      }
      if (best < w) {
        x0 = left + best
        found = true
      }
    }
    let x1 = W - 1
    for (let right = W, found = false; right > x0 && !found; right -= STRIP) {
      const left = Math.max(x0, right - STRIP)
      const w = right - left
      const px = read(left, y0, w, rows)
      let best = -1
      for (let r = 0; r < rows; r++) {
        for (let x = w - 1; x > best; x--) {
          if (ink(px[r * w + x])) {
            best = x
            break
          }
        }
      }
      if (best >= 0) {
        x1 = left + best
        found = true
      }
    }
    return [x0, x1 + 1, y0, y1 + 1]
  }

  function sample(withInk) {
    const surface = document.querySelector('.grid-surface')
    const frame = document.querySelector('.workspace-container')
    const study = document.querySelector('[data-study]')
    const board = document.querySelector('canvas.board')
    const out = {
      t: 0,
      z: surface ? parseFloat(surface.style.getPropertyValue('--board-zoom')) : NaN,
      busy: !study || study.getAttribute('aria-busy') !== 'false',
      tiles: [],
    }
    if (!frame || !board) return out
    const view = frame.getBoundingClientRect()
    const b = board.getBoundingClientRect()
    if (b.width <= 0 || b.height <= 0) return out
    // Board bitmap px per CSS px on screen.
    const bx = board.width / b.width
    const by = board.height / b.height
    let place = 0
    for (const el of document.querySelectorAll('.grid-item')) {
      const index = tileIndex(el, place++)
      const body = el.querySelector('.grid-item-body')
      const mirror = el.querySelector('.plot-mirror')
      if (!body || !mirror) continue
      const s = contentBox(body)
      if (s.width <= 0 || s.height <= 0) continue
      if (s.left >= view.right || s.left + s.width <= view.left || s.top >= view.bottom || s.top + s.height <= view.top) continue
      const c = mirror.getBoundingClientRect()
      const row = [index, s.left, s.top, s.width, s.height, c.left, c.top, c.width, c.height, c.width * bx, c.height * by]
      if (withInk) {
        // The mirror's region of the board in whole bitmap px, clipped to the board.
        const x0 = Math.max(0, Math.floor((c.left - b.left) * bx))
        const y0 = Math.max(0, Math.floor((c.top - b.top) * by))
        const x1 = Math.min(board.width, Math.ceil((c.right - b.left) * bx))
        const y1 = Math.min(board.height, Math.ceil((c.bottom - b.top) * by))
        const box = inkBox(board, x0, y0, x1 - x0, y1 - y0)
        if (box) {
          const cx = s.left + s.width / 2
          const cy = s.top + s.height / 2
          const left = b.left + x0 / bx
          const top = b.top + y0 / by
          row.push(left + box[0] / bx - cx, left + box[1] / bx - cx, top + box[2] / by - cy, top + box[3] / by - cy)
        } else {
          row.push(NaN, NaN, NaN, NaN)
        }
      }
      out.tiles.push(row)
    }
    return out
  }

  const same = (a, b) => a === b || (Number.isNaN(a) && Number.isNaN(b))
  function sameFrame(a, b) {
    if (!same(a.z, b.z) || a.tiles.length !== b.tiles.length) return false
    for (let i = 0; i < a.tiles.length; i++) {
      const p = a.tiles[i]
      const q = b.tiles[i]
      if (p.length !== q.length) return false
      for (let k = 0; k < p.length; k++) if (!same(p[k], q[k])) return false
    }
    return true
  }

  /** One input: a wheel step or a mouse pointer event at a client point, on `target` (a selector) or the element under the point. */
  function dispatch(input) {
    const el = (input.target ? document.querySelector(input.target) : null) ?? document.elementFromPoint(input.x, input.y) ?? document.body
    const at = { clientX: input.x, clientY: input.y, bubbles: true, cancelable: true, composed: true }
    if (input.type === 'wheel') {
      el.dispatchEvent(new WheelEvent('wheel', { ...at, deltaX: input.dx ?? 0, deltaY: input.dy ?? 0, ctrlKey: input.ctrl === true }))
    } else {
      el.dispatchEvent(
        new PointerEvent(input.type, { ...at, pointerId: 1, pointerType: 'mouse', isPrimary: true, button: 0, buttons: input.type === 'pointerup' ? 0 : 1 })
      )
    }
  }

  /**
   * Plays `inputs` one per animation frame (null is a frame without input),
   * then keeps sampling until nothing has changed for QUIET_FRAMES frames or
   * `maxSettleMs` has passed. With `load`, rest only counts once the board
   * has been seen away (or busy) and is back with plots on it.
   * Resolves `{ names, frames, inputFrames, settled }`.
   */
  function record({ inputs = [], ink = false, load = false, maxSettleMs = 15000, maxTotalMs = 120000 } = {}) {
    return new Promise(resolve => {
      const frames = []
      const channel = new MessageChannel()
      let next = 0
      let frameStart = 0
      let quiet = 0
      let away = !load
      let restFrom = -1
      let done = false
      channel.port1.onmessage = () => {
        if (done) return
        const frame = sample(ink)
        frame.t = frameStart
        const previous = frames[frames.length - 1]
        frames.push(frame)
        const ready = frame.tiles.length > 0 && !frame.busy
        if (!ready) away = true
        const played = frames.length >= inputs.length
        if (played && away && ready) {
          if (restFrom < 0) restFrom = frameStart
          quiet = previous && sameFrame(previous, frame) ? quiet + 1 : 0
        } else {
          quiet = 0
        }
        const settled = quiet >= QUIET_FRAMES
        // A load that never shows a board again ends at maxTotalMs, unsettled.
        if (settled || (restFrom >= 0 && frameStart - restFrom > maxSettleMs) || frameStart - frames[0].t > maxTotalMs) {
          done = true
          resolve({ names: [...names], frames, inputFrames: inputs.length, settled })
        }
      }
      const tick = () => {
        if (done) return
        frameStart = performance.now()
        const input = next < inputs.length ? inputs[next] : null
        next++
        if (input) dispatch(input)
        channel.port2.postMessage(0)
        requestAnimationFrame(tick)
      }
      requestAnimationFrame(tick)
    })
  }

  /** The view and the tiles in view, for choosing targets and for restoring the view. */
  function look() {
    const surface = document.querySelector('.grid-surface')
    const frame = document.querySelector('.workspace-container')
    const moved = surface ? /translate\(\s*(-?[\d.]+)px,\s*(-?[\d.]+)px\)/.exec(surface.style.transform) : null
    const view = frame ? frame.getBoundingClientRect() : new DOMRect()
    const box = r => ({ left: r.left, top: r.top, width: r.width, height: r.height })
    return {
      zoom: surface ? parseFloat(surface.style.getPropertyValue('--board-zoom')) : NaN,
      x: moved ? parseFloat(moved[1]) : NaN,
      y: moved ? parseFloat(moved[2]) : NaN,
      frame: box(view),
      ratio: devicePixelRatio,
      tiles: [...document.querySelectorAll('.grid-item')].map((el, place) => {
        const header = el.querySelector('.grid-item-header')
        return {
          name: names[tileIndex(el, place)],
          selected: el.classList.contains('selected'),
          tile: box(el.getBoundingClientRect()),
          header: box((header ?? el).getBoundingClientRect()),
        }
      }),
    }
  }

  window.__motion = { record, look, dispatch, loaded: record({ load: true }) }
}
