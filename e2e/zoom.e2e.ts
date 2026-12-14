import { test, expect, type Page } from '@playwright/test'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { installMotionProbe } from './motionProbe.mjs'

/**
 * Zoom check: every plot of a board at a ladder of board zooms, measured from
 * what it paints. Two boards: the demo grown by one plot of every type, and a
 * study file of the user's (ZOOM_STUDY=/path/to/file.gazeplotter), loaded as
 * a dropped file. At each zoom every tile is brought into view and its plot
 * area photographed; the photographs are measured in a page of their own:
 *
 *   margins  the empty rows and columns at each side of the plot's ink, as a
 *            share of the plot area (top, bottom, left, right)
 *   gaps     the widest empty band inside the ink, across the whole plot:
 *            rows (gapY) and columns (gapX), as a share of the plot area
 *   ink      the ink's bounding box as a share of the plot area
 *
 * A plot wastes room where a margin or a gap is wide. Contact sheets (rows:
 * plots, columns: zooms) are written for reading by eye; the numbers go to a
 * table and to JSON. The spec fails only on page errors and on the goals
 * below, after writing everything.
 *
 *   npm run zoom                                         the demo board
 *   ZOOM_STUDY=~/Downloads/study.gazeplotter npm run zoom    and a study
 *   ZOOM_URL=http://localhost:5180 npm run zoom          another server
 *
 * Results: node_modules/.zoom.noindex/<board>/ (zoom.json, sheet-*.png)
 */

/** The board zooms photographed: ZOOM_MIN (camera.svelte.ts) is 0.25; a zoom past the board's largest is left out. */
const ZOOMS = [0.25, 0.35, 0.5, 0.7, 1, 1.5]
/** The camera's zoom per wheel pixel (WHEEL_RATE in src/lib/shared/camera/camera.svelte.ts). */
const WHEEL_RATE = 0.002
/** Where the wheel acts: inside the board's frame. */
const POINT = { x: 900, y: 500 }
/**
 * A pixel is ink where some channel is darker than this. The sheet is white; the board's grey
 * (#e6e7eb, 230) shows in the sheet's rounded corners and must not count.
 */
const INK_CHANNEL = 224
/** Ink over less than this share of the plot area is the placeholder's sign alone: listed apart, not as waste. */
const SIGN_INK = 0.05
/** Pixels left out at each edge of a photograph: the sheet's rounded border. */
const EDGE = 3
/** Contact sheet: plots per sheet, and a cell's size in CSS px. */
const SHEET_ROWS = 6
const CELL = { width: 300, height: 190 }

// Goals: a plot that breaks one is listed and fails the run.
/** The widest empty margin at any side, as a share of the plot area's height or width. */
const MAX_MARGIN = 0.22
/** The widest empty band inside the ink, as a share of the plot area. */
const MAX_GAP = 0.18

const OUT = 'node_modules/.zoom.noindex'

interface Box { left: number; top: number; width: number; height: number }
interface Look {
  zoom: number
  frame: Box
  tiles: { name: string; selected: boolean; tile: Box; header: Box }[]
}
interface Recording { settled: boolean }
interface ZoomProbe {
  record(options?: { inputs?: unknown[]; load?: boolean }): Promise<Recording>
  look(): Look
  loaded: Promise<Recording>
}
declare global {
  interface Window {
    __motion: ZoomProbe
  }
}

interface Shot { tile: number; name: string; zoom: number; png: Buffer; width: number; height: number }
interface Measure {
  name: string
  zoom: number
  /** Plot area in CSS px. */
  width: number
  height: number
  /** Shares of the plot area; null without ink. */
  margin: { top: number; bottom: number; left: number; right: number } | null
  gapY: number
  gapX: number
  ink: number
}

const round = (v: number, digits = 3) => Math.round(v * 10 ** digits) / 10 ** digits

async function studyIdle(page: Page) {
  await expect(page.locator('[data-study]')).toHaveAttribute('aria-busy', 'false', { timeout: 180_000 })
}

const look = (page: Page) => page.evaluate(() => window.__motion.look())
const settle = (page: Page, inputs: unknown[]) => page.evaluate(i => window.__motion.record({ inputs: i }), inputs)

/** Wheel steps until the board stands at `zoom` (or at its least zoom). */
async function zoomTo(page: Page, zoom: number): Promise<number> {
  for (let attempt = 0; attempt < 6; attempt++) {
    const now = await look(page)
    if (Math.abs(now.zoom - zoom) < 1e-3) return now.zoom
    await settle(page, [{ type: 'wheel', ...POINT, dy: Math.log(now.zoom / zoom) / WHEEL_RATE, ctrl: true }])
  }
  return (await look(page)).zoom
}

/** Pans until tile `index` is centred in the board's frame. */
async function bringIntoView(page: Page, index: number): Promise<void> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const now = await look(page)
    const t = now.tiles[index]
    if (!t) return
    const off = {
      x: t.tile.left + t.tile.width / 2 - (now.frame.left + now.frame.width / 2),
      y: t.tile.top + t.tile.height / 2 - (now.frame.top + now.frame.height / 2),
    }
    if (Math.abs(off.x) < 1 && Math.abs(off.y) < 1) return
    await settle(page, [{ type: 'wheel', ...POINT, dx: off.x, dy: off.y }])
  }
}

/** The plot area of tile `index` (its mirror), clipped to the board's frame, in CSS px. */
function plotArea(page: Page, index: number): Promise<Box | null> {
  return page.evaluate(i => {
    const el = document.querySelectorAll('.grid-item')[i]
    const mirror = el?.querySelector('.plot-mirror')
    const frame = document.querySelector('.workspace-container')
    if (!mirror || !frame) return null
    const m = mirror.getBoundingClientRect()
    const f = frame.getBoundingClientRect()
    const left = Math.max(m.left, f.left)
    const top = Math.max(m.top, f.top)
    const right = Math.min(m.right, f.right)
    const bottom = Math.min(m.bottom, f.bottom)
    return right - left > 8 && bottom - top > 8 ? { left, top, width: right - left, height: bottom - top } : null
  }, index)
}

/** Plots added through the Add plot menu: one of every type. */
async function addEveryType(page: Page): Promise<void> {
  const add = page.getByRole('button', { name: /^Add plot/ })
  await add.click()
  const types = await page.locator('[role="menuitem"][data-label]').evaluateAll(items => items.map(item => item.getAttribute('data-label') ?? ''))
  await page.keyboard.press('Escape')
  const tiles = page.locator('.grid-item')
  for (const type of types) {
    const have = await tiles.count()
    await add.click()
    await page.locator(`[role="menuitem"][data-label="${type}"]`).click()
    await expect(tiles).toHaveCount(have + 1)
    await page.keyboard.press('Escape')
  }
}

/** Drops a study file on the board like a user's file; the bytes come through a route, not the protocol. */
async function dropStudy(page: Page, path: string): Promise<void> {
  const url = `/__zoom-study/${encodeURIComponent(basename(path))}`
  await page.route(`**${url}`, route => route.fulfill({ body: readFileSync(path), contentType: 'application/octet-stream' }))
  await page.evaluate(async ({ url, name }) => {
    const bytes = await (await fetch(url)).arrayBuffer()
    const recording = window.__motion.record({ load: true })
    const transfer = new DataTransfer()
    transfer.items.add(new File([bytes], name))
    const target = document.querySelector('.workspace-container')
    if (!target) throw new Error('No workspace to drop on')
    for (const type of ['dragenter', 'dragover', 'drop']) target.dispatchEvent(new DragEvent(type, { dataTransfer: transfer, bubbles: true, cancelable: true }))
    await recording
  }, { url, name: basename(path) })
}

/** Measures the photographs in a page of their own (canvas readback), and lays out the contact sheets. */
async function measure(page: Page, shots: Shot[]): Promise<Measure[]> {
  const data = shots.map(s => ({ name: s.name, zoom: s.zoom, width: s.width, height: s.height, src: `data:image/png;base64,${s.png.toString('base64')}` }))
  return page.evaluate(
    async ({ data, inkChannel, edge }) => {
      const out = []
      const canvas = document.createElement('canvas')
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) throw new Error('No 2D context')
      for (const d of data) {
        const img = new Image()
        img.src = d.src
        await img.decode()
        const W = img.naturalWidth
        const H = img.naturalHeight
        canvas.width = W
        canvas.height = H
        ctx.drawImage(img, 0, 0)
        const px = ctx.getImageData(0, 0, W, H).data
        // Photograph px per CSS px, and the border left out.
        const k = W / d.width
        const e = Math.ceil(edge * k)
        const rows = new Uint8Array(H)
        const cols = new Uint8Array(W)
        for (let y = e; y < H - e; y++) {
          for (let x = e; x < W - e; x++) {
            const i = (y * W + x) * 4
            if (Math.min(px[i], px[i + 1], px[i + 2]) < inkChannel) {
              rows[y] = 1
              cols[x] = 1
            }
          }
        }
        const first = (a: Uint8Array) => a.indexOf(1)
        const last = (a: Uint8Array) => a.lastIndexOf(1)
        const widestGap = (a: Uint8Array, from: number, to: number) => {
          let best = 0
          let run = 0
          for (let i = from; i <= to; i++) {
            run = a[i] ? 0 : run + 1
            best = Math.max(best, run)
          }
          return best
        }
        const y0 = first(rows)
        if (y0 < 0) {
          out.push({ name: d.name, zoom: d.zoom, width: d.width, height: d.height, margin: null, gapY: 0, gapX: 0, ink: 0 })
          continue
        }
        const y1 = last(rows)
        const x0 = first(cols)
        const x1 = last(cols)
        out.push({
          name: d.name,
          zoom: d.zoom,
          width: d.width,
          height: d.height,
          margin: { top: y0 / H, bottom: (H - 1 - y1) / H, left: x0 / W, right: (W - 1 - x1) / W },
          gapY: widestGap(rows, y0, y1) / H,
          gapX: widestGap(cols, x0, x1) / W,
          ink: ((y1 - y0 + 1) * (x1 - x0 + 1)) / (W * H),
        })
      }
      return out
    },
    { data, inkChannel: INK_CHANNEL, edge: EDGE }
  )
}

/** Contact sheets: SHEET_ROWS plots per sheet, one column per zoom, each photograph scaled into its cell. */
async function contactSheets(page: Page, shots: Shot[], dir: string): Promise<string[]> {
  const names = [...new Set(shots.map(s => s.name))]
  const zooms = [...new Set(shots.map(s => s.zoom))]
  const files: string[] = []
  for (let start = 0; start < names.length; start += SHEET_ROWS) {
    const rows = names.slice(start, start + SHEET_ROWS)
    const cells = rows.map(name =>
      zooms.map(zoom => {
        const s = shots.find(x => x.name === name && x.zoom === zoom)
        return s ? { src: `data:image/png;base64,${s.png.toString('base64')}` } : null
      })
    )
    await page.setContent(`<!doctype html><html><body style="margin:0;background:#e6e7eb;font:12px system-ui"></body></html>`)
    await page.evaluate(
      async ({ rows, cells, zooms, cell }) => {
        const table = document.createElement('table')
        table.style.borderSpacing = '6px'
        const head = table.insertRow()
        head.insertCell().textContent = ''
        for (const z of zooms) head.insertCell().textContent = `zoom ${z}`
        rows.forEach((name, r) => {
          const row = table.insertRow()
          const label = row.insertCell()
          label.textContent = name
          label.style.width = '90px'
          for (const c of cells[r]) {
            const td = row.insertCell()
            td.style.width = `${cell.width}px`
            td.style.height = `${cell.height}px`
            td.style.textAlign = 'center'
            td.style.verticalAlign = 'middle'
            if (!c) continue
            const img = document.createElement('img')
            img.src = c.src
            img.style.maxWidth = `${cell.width}px`
            img.style.maxHeight = `${cell.height}px`
            img.style.outline = '1px solid #c8c9ce'
            td.appendChild(img)
          }
        })
        document.body.appendChild(table)
        await Promise.all([...document.images].map(i => i.decode()))
      },
      { rows, cells, zooms, cell: CELL }
    )
    const file = `${dir}/sheet-${String(start / SHEET_ROWS + 1).padStart(2, '0')}.png`
    await page.screenshot({ path: file, fullPage: true })
    files.push(file)
  }
  return files
}

function table(rows: Measure[]): string {
  const pct = (v: number) => `${Math.round(v * 100)}`.padStart(3)
  const lines = ['plot                              zoom   w x h      top bot left right gapY gapX ink']
  for (const m of rows) {
    const g = m.margin
    lines.push(
      `${m.name.slice(0, 32).padEnd(33)} ${String(m.zoom).padEnd(5)} ${`${Math.round(m.width)}x${Math.round(m.height)}`.padEnd(10)} ` +
        (!g ? 'no ink' : m.ink < SIGN_INK ? 'sign only' : `${pct(g.top)} ${pct(g.bottom)} ${pct(g.left)}  ${pct(g.right)}  ${pct(m.gapY)}  ${pct(m.gapX)}  ${pct(m.ink)}`)
    )
  }
  return lines.join('\n')
}

function broken(rows: Measure[]): string[] {
  const out: string[] = []
  for (const m of rows) {
    const where = `${m.name} at zoom ${m.zoom}`
    if (!m.margin) {
      out.push(`${where}: no ink`)
      continue
    }
    if (m.ink < SIGN_INK) continue
    for (const [side, v] of Object.entries(m.margin)) if (v > MAX_MARGIN) out.push(`${where}: ${side} margin ${round(v, 2)}`)
    if (m.gapY > MAX_GAP) out.push(`${where}: empty band across ${round(m.gapY, 2)} of the height`)
    if (m.gapX > MAX_GAP) out.push(`${where}: empty band down ${round(m.gapX, 2)} of the width`)
  }
  return out
}

const BOARDS = [{ name: 'demo', file: null as string | null }, ...(process.env.ZOOM_STUDY ? [{ name: 'study', file: process.env.ZOOM_STUDY }] : [])]

for (const board of BOARDS) {
  test(`zoom on the ${board.name} board`, async ({ browser }, info) => {
    const context = await browser.newContext(info.project.use)
    const page = await context.newPage()
    const errors: string[] = []
    page.on('pageerror', error => errors.push(String(error)))
    page.on('console', message => {
      if (message.type() === 'error') errors.push(message.text())
    })
    await page.addInitScript(installMotionProbe)
    await page.goto('/')
    await studyIdle(page)
    await page.evaluate(() => window.__motion.loaded)
    if (board.file) {
      await dropStudy(page, board.file)
      await studyIdle(page)
    } else {
      await addEveryType(page)
    }

    const shots: Shot[] = []
    const count = (await look(page)).tiles.length
    for (const zoom of ZOOMS) {
      const reached = await zoomTo(page, zoom)
    if (shots.some(s => s.zoom === round(reached, 2))) continue
      // The whole board at this zoom, for what stands around the plots (names, playback).
      mkdirSync(`${OUT}/${board.name}`, { recursive: true })
      await page.screenshot({ path: `${OUT}/${board.name}/board-${round(reached, 2)}.png` })
      for (let i = 0; i < count; i++) {
        await bringIntoView(page, i)
        const area = await plotArea(page, i)
        if (!area) continue
        const name = (await look(page)).tiles[i]?.name ?? `Plot #${i}`
        const png = await page.screenshot({ clip: { x: area.left, y: area.top, width: area.width, height: area.height } })
        shots.push({ tile: i, name, zoom: round(reached, 2), png, width: area.width, height: area.height })
      }
    }

    const dir = `${OUT}/${board.name}`
    mkdirSync(dir, { recursive: true })
    const sheetPage = await context.newPage()
    const measures = await measure(sheetPage, shots)
    const sheets = await contactSheets(sheetPage, shots, dir)
    writeFileSync(`${dir}/zoom.json`, JSON.stringify({ zooms: ZOOMS, measures, errors }, null, 1))
    console.log(`\n${board.name} board: ${count} plots\n${table(measures)}\nsheets: ${sheets.join(', ')}`)
    await context.close()

    const problems = [...errors.map(e => `page error: ${e}`), ...broken(measures)]
    if (problems.length > 0) console.log(`\n${problems.length} goals broken:\n${problems.join('\n')}`)
    expect(problems, 'zoom goals').toEqual([])
  })
}
