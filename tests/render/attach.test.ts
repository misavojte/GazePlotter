// attachCanvas with the WebGL backend and a surface in headless Chrome (the installed Google Chrome
// through playwright, no dev server): a resize draws in the same task, and a resize while the
// context is lost gives the right picture after the restore. Without a browser or WebGL2 the suite
// is skipped with a note.
import { afterAll, beforeAll, describe, expect, it, type TestContext } from 'vitest'
import { build } from 'esbuild'
import { chromium, type Browser, type Page } from 'playwright'

// vitest runs from the repository root.
const REPO = process.cwd()

const RED = [255, 0, 0, 255]
const CLEAR = [0, 0, 0, 0]

// A plot of one red rect over its whole box; the canvas starts at 100 by 80 CSS pixels and the
// plot is 120 by 100 board units at zoom 1, so it covers the canvas until the canvas grows.
const PAGE_SCRIPT = `
(() => {
  const canvas = document.querySelector('canvas')
  let gl
  try {
    gl = R.openWebGLContext(canvas)
  } catch (error) {
    console.log(String(error))
    return
  }
  const font = {
    id: 0, faceCount: 1, glyphCount: 1, weights: new Int32Array([400]), metrics: new Float32Array([0.9, -0.2, 0.7, 0.5]),
    mapCodes: new Uint32Array(0), mapGlyphs: new Uint16Array(0), advance: new Float32Array([0.5]),
    kernStart: new Uint32Array(2), kernKeys: new Uint32Array(0), kernValues: new Float32Array(0),
    bbox: new Float32Array(4), bands: new Uint32Array(16), segments: new Float32Array(0),
    curveIndex: new Uint32Array(2), curves: new Float32Array(0),
  }
  const text = {
    font,
    measure: (s) => s.length * 0.5,
    shape: (_s, _face, run) => { run.count = 0; run.missing = 0; return 0 },
  }
  const kit = {
    name: 'block',
    decide: () => ({ emitKey: 'one', fades: new Float32Array(R.FADE_CHANNELS).fill(1) }),
    place(_decision, width, height, _contentScale, boxes) {
      boxes[0] = 0
      boxes[1] = 0
      boxes[2] = width
      boxes[3] = height
    },
    emit(_input, _decision, scene) {
      scene.box(0, R.ROLE.PLOT)
      const red = scene.color(1, 0, 0, 1)
      scene.rect(0, 0, 0, 1, 1, 0, 0, 0, 0, red)
    },
  }
  const backend = R.createWebGLBackend(gl)
  const errors = []
  const surface = R.createSurface(backend, text, (callback) => requestAnimationFrame(callback), {
    onError: (error) => errors.push(String(error)),
  })
  R.attachCanvas(surface, canvas)
  surface.add(kit, {}, 0, 0, 120, 100)
  const ratio = devicePixelRatio
  const read = (x, y) => {
    const out = new Uint8Array(4)
    backend.readPixels(Math.floor(x * ratio), Math.floor(y * ratio), 1, 1, out)
    return Array.from(out)
  }
  const picture = () => ({
    size: [gl.drawingBufferWidth / ratio, gl.drawingBufferHeight / ratio],
    inside: read(5, 5),
    edge: read(110, 50),
    outside: read(150, 50),
    corner: read(190, 140),
    errors: errors.slice(),
  })
  const within = (promise, what) => Promise.race([
    promise,
    new Promise((_, reject) => setTimeout(() => reject(new Error('timed out: ' + what)), 5000)),
  ])
  const frames = (n) => new Promise((resolve) => {
    const step = () => (n-- > 0 ? requestAnimationFrame(step) : resolve())
    step()
  })

  // The buffer is not kept after it is shown, so a frame is drawn and read in one task.
  window.__ready = () => within(surface.whenIdle(), 'first frame').then(() => {
    surface.frame(performance.now())
    return picture()
  })

  // Grows the canvas and reads the buffer in the resize observer callback that runs right after
  // attachCanvas's, in the same task, before the browser paints.
  window.__resizeAndRead = (width, height) => within(new Promise((resolve) => {
    const observer = new ResizeObserver(() => {
      observer.disconnect()
      resolve(picture())
    })
    observer.observe(canvas, { box: 'device-pixel-content-box' })
    canvas.style.width = width + 'px'
    canvas.style.height = height + 'px'
  }), 'resize')

  window.__resizeWhileLost = async (width, height) => {
    const ext = gl.getExtension('WEBGL_lose_context')
    if (!ext) return null
    const lost = new Promise((resolve) => canvas.addEventListener('webglcontextlost', resolve, { once: true }))
    ext.loseContext()
    await within(lost, 'context loss')
    // Restoring is allowed only once the lost event's dispatch has finished.
    await new Promise((resolve) => setTimeout(resolve, 0))
    canvas.style.width = width + 'px'
    canvas.style.height = height + 'px'
    await frames(3)
    const restored = new Promise((resolve) => canvas.addEventListener('webglcontextrestored', resolve, { once: true }))
    ext.restoreContext()
    await within(restored, 'context restore')
    await within(surface.whenIdle(), 'frame after restore')
    return picture()
  }

  window.__missing = () => {
    const other = document.createElement('canvas')
    other.getContext('2d')
    try {
      R.openWebGLContext(other)
      return ''
    } catch (error) {
      return String(error)
    }
  }
})()
`

let browser: Browser | null = null
let page: Page | null = null
let unavailable = ''

beforeAll(async () => {
  try {
    const bundle = await build({
      stdin: {
        contents: [
          "export { createSurface } from './src/lib/render/board/surface'",
          "export { attachCanvas } from './src/lib/render/board/attach'",
          "export { createWebGLBackend, openWebGLContext } from './src/lib/render/gl/backend'",
          "export { FADE_CHANNELS, ROLE } from './src/lib/render/scene'",
        ].join('\n'),
        resolveDir: REPO,
        loader: 'ts',
      },
      bundle: true,
      write: false,
      format: 'iife',
      globalName: 'R',
    })
    const code = bundle.outputFiles[0].text
    for (const args of [[], ['--use-angle=swiftshader', '--enable-unsafe-swiftshader']]) {
      browser = await chromium.launch({ channel: 'chrome', headless: true, args })
      page = await browser.newPage()
      page.on('console', (message) => console.log(`page: ${message.text()}`))
      page.on('pageerror', (error) => console.log(`page error: ${error.message}`))
      await page.setContent('<style>body { margin: 0 } canvas { display: block; width: 100px; height: 80px }</style><canvas></canvas>')
      await page.addScriptTag({ content: code })
      await page.addScriptTag({ content: PAGE_SCRIPT })
      if (await page.evaluate(() => typeof Reflect.get(globalThis, '__ready') === 'function')) return
      await browser.close()
      browser = null
      page = null
    }
    unavailable = 'Chrome gave no WebGL2 context'
  } catch (error) {
    unavailable = `no browser: ${String(error).split('\n')[0]}`
    page = null
  }
}, 60_000)

afterAll(async () => {
  await browser?.close()
})

function ready(ctx: TestContext): Page {
  if (!page) {
    console.warn(`attach skipped: ${unavailable}`)
    ctx.skip()
  }
  if (!page) throw new Error(unavailable)
  return page
}

interface Picture {
  size: number[]
  inside: number[]
  edge: number[]
  outside: number[]
  corner: number[]
  errors: string[]
}

// The tests run in order on one page: each starts from the canvas the one before left.
describe('attachCanvas in Chrome', () => {
  it('sizes the buffer from the layout and draws the plot', async (ctx) => {
    const p = ready(ctx)
    const picture: Picture = await p.evaluate('window.__ready()')
    expect(picture.size).toEqual([100, 80])
    expect(picture.inside).toEqual(RED)
    expect(picture.errors).toEqual([])
  })

  it('draws in the same task as a resize: the grown buffer is never blank', async (ctx) => {
    const p = ready(ctx)
    const picture: Picture = await p.evaluate('window.__resizeAndRead(160, 120)')
    expect(picture.size).toEqual([160, 120])
    expect(picture.inside).toEqual(RED)
    expect(picture.edge).toEqual(RED)
    expect(picture.outside).toEqual(CLEAR)
  })

  it('gives the right picture after a restore when the canvas was resized while the context was lost', async (ctx) => {
    const p = ready(ctx)
    const picture: Picture | null = await p.evaluate('window.__resizeWhileLost(200, 150)')
    if (picture === null) {
      console.warn('attach: no WEBGL_lose_context, loss not tested')
      ctx.skip()
      return
    }
    expect(picture.size).toEqual([200, 150])
    expect(picture.inside).toEqual(RED)
    expect(picture.edge).toEqual(RED)
    expect(picture.outside).toEqual(CLEAR)
    expect(picture.corner).toEqual(CLEAR)
    expect(picture.errors).toEqual([])
  })

  it('says plainly when a canvas gives no WebGL2 context', async (ctx) => {
    const p = ready(ctx)
    expect(await p.evaluate('window.__missing()')).toMatch(/WebGL2 is not available/)
  })
})
