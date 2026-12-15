// The tile kit (render/chrome/tile.ts): the kit rules, the band's share of the tile, the name cut
// with an ellipsis before it leaves the band, the tooltips of the name and of what it shows, and
// one shadow look per state.
import { describe, expect, it } from 'vitest'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { paint, toRgba8 } from '$lib/render/paint/painter'
import { encodePng } from '$lib/render/paint/png'
import { overlayPlacement } from '$lib/render/placement'
import { checkKit } from '$lib/render/kit/rules'
import { plotStill } from '$lib/render/kit/still'
import { createTypesetter, openFont } from '$lib/render/text/font'
import { BOX_STRIDE, PALETTE_STRIDE } from '$lib/render/scene'
import { CHROME_COLOR_COUNT } from '$lib/render/chrome/tokens'
import { TILE_REACH, tileKit, type TileInput, type TileState } from '$lib/render/chrome/tile'
import { GRID_ITEM_HEADER_HEIGHT } from '$lib/workspace/grid/const'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const font = openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength))
const text = createTypesetter(font)
/** Set KIT_STILLS to a folder to keep the PNGs this file renders: the tile on the board's grey. */
const STILLS = process.env.KIT_STILLS
const BOARD = [0.945, 0.949, 0.96]
const MARGIN = 40
/** A point on the name's line at rest, tile px: in the band, 12 px over the sheet. */
const NAME_LINE = TILE_REACH + GRID_ITEM_HEADER_HEIGHT - 12

const REST: TileState = { selected: false, hovered: false, menu: false, grips: false, dragging: false }

function input(over: Partial<TileInput> = {}): TileInput {
  return {
    title: 'Scarf plot',
    subtitle: [
      { label: 'Stimulus', value: 'Picture one' },
      { label: 'Group', value: 'All participants' },
    ],
    failure: null,
    height: 400,
    ...over,
  }
}

function decide(i: TileInput, width: number) {
  return tileKit.decide(i, { width, height: i.height, text })
}

describe('tile kit', () => {
  it('keeps the kit rules', () => {
    expect(checkKit(tileKit, input(), text)).toEqual([])
    expect(checkKit(tileKit, input({ title: 'A rather long name for a plot that will not fit', failure: 'Scarf plot could not be drawn.' }), text)).toEqual([])
    expect(checkKit(tileKit, input({ subtitle: [] }), text)).toEqual([])
  })

  it('gives the reach and the band their board px at every scale: the sheet is the plot rectangle', () => {
    for (const scale of [0.5, 1, 2]) {
      const still = plotStill(tileKit, input(), text, 600, 400, scale, REST)
      const boxes = still.placement.boxes
      expect(boxes[BOX_STRIDE + 1]).toBeCloseTo((TILE_REACH + GRID_ITEM_HEADER_HEIGHT) * scale, 4)
      expect(boxes[BOX_STRIDE + 3]).toBeCloseTo((400 - TILE_REACH - GRID_ITEM_HEADER_HEIGHT) * scale, 4)
    }
  })

  it('cuts what the plot shows first, then the name, with an ellipsis inside the band', () => {
    const wide = decide(input(), 600)
    expect(wide.title).toBe('Scarf plot')
    expect(wide.subtitle).toBe('Picture one, All participants')
    expect(wide.partsWhole).toBe(2)

    const narrow = decide(input(), 160)
    expect(narrow.title).toBe('Scarf plot')
    expect(narrow.subtitle.endsWith('…')).toBe(true)
    expect(narrow.partsWhole).toBeLessThan(2)

    const tiny = decide(input(), 48)
    expect(tiny.clipped).toBe(true)
    expect(tiny.title.endsWith('…')).toBe(true)
    expect(tiny.subtitle).toBe('')
    expect(tiny.titleWidth).toBeLessThanOrEqual(48 - 8)
  })

  it('names a cut name in full and each part of what it shows', () => {
    const i = input({ title: 'A rather long name for a plot that will not fit' })
    const width = 240
    const d = decide(i, width)
    const still = plotStill(tileKit, i, text, width, 400, 1, REST)
    const probe = (x: number) => tileKit.hit?.(i, d, { scene: still.scene, placement: still.placement, x, y: NAME_LINE, text })
    expect(probe(20)?.rows).toEqual([{ key: '', value: i.title }])
    expect(tileKit.hit?.(i, d, { scene: still.scene, placement: still.placement, x: 20, y: 200, text })).toBeNull()

    const j = input()
    const dj = decide(j, 600)
    const sj = plotStill(tileKit, j, text, 600, 400, 1, REST)
    const at = (x: number) => tileKit.hit?.(j, dj, { scene: sj.scene, placement: sj.placement, x, y: NAME_LINE, text })
    expect(at(20)).toBeNull()
    const start = 4 + dj.titleWidth + 8
    expect(at(start + 4)?.rows).toEqual([{ key: '', value: 'Stimulus' }])
    expect(at(start + dj.partEnds[1] - 4)?.rows).toEqual([{ key: '', value: 'Group' }])
  })

  it('holds the name over the sheet zoomed out, risen over the reach: what it shows gives way first, then the name, both named on hover', () => {
    const i = input()
    const top = (TILE_REACH + GRID_ITEM_HEADER_HEIGHT) / i.height
    // A stepped content size as decide sees it under a zoom out: the band in content px shrinks.
    const at = (scale: number) => tileKit.decide(i, { width: 600, height: i.height * scale, text })
    const rest = at(1)
    expect([rest.fades[0], rest.fades[1]]).toEqual([1, 1])
    const shown = (scale: number) => [at(scale).fades[0], at(scale).fades[1]]
    let last = [1, 1]
    for (let scale = 1; scale >= 0.2; scale -= 0.01) {
      const now = shown(scale)
      // The subtitle never outlives the name, and neither comes back as the band shrinks.
      expect(now[1]).toBeLessThanOrEqual(now[0])
      expect(now[0]).toBeLessThanOrEqual(last[0])
      expect(now[1]).toBeLessThanOrEqual(last[1])
      last = now
    }
    expect(last).toEqual([0, 0])
    // The baseline stands 8 content px over the sheet at every size the name shows at.
    for (const scale of [1, 0.6, 0.4, 0.3]) {
      const cs = Math.pow(Math.min(Math.max(scale, 0.5), 1), 0.26)
      const still = plotStill(tileKit, i, text, 600 * scale, i.height * scale, cs, REST)
      const boxes = still.placement.boxes
      expect(boxes[3 * BOX_STRIDE + 3], `at ${scale}`).toBeCloseTo(still.placement.height * top - 8 * cs, 3)
    }
    // The name hidden: the whole band names it and what it shows.
    const hidden = at(0.2)
    // A still small enough that the name is hidden in it too, probed in the band's middle.
    const still = plotStill(tileKit, i, text, 120, 50, 0.66, REST)
    const hit = tileKit.hit?.(i, hidden, { scene: still.scene, placement: still.placement, x: 30, y: (still.placement.height * (TILE_REACH + GRID_ITEM_HEADER_HEIGHT / 2)) / i.height, text })
    expect(hit?.rows).toEqual([{ key: '', value: 'Scarf plot' }, { key: 'Stimulus', value: 'Picture one' }, { key: 'Group', value: 'All participants' }])
  })

  it('shows one look of shadows per state', () => {
    const i = input()
    const d = decide(i, 600)
    const still = plotStill(tileKit, i, text, 600, 400, 1, REST)
    const alphas = (state: TileState) => {
      const palette = new Float32Array(still.scene.palette)
      tileKit.tint?.(i, d, state, palette)
      const out: number[] = []
      for (let k = CHROME_COLOR_COUNT; k < palette.length / PALETTE_STRIDE; k++) out.push(palette[k * PALETTE_STRIDE + 3])
      return out
    }
    const shown = (state: TileState) => alphas(state).filter((a) => a > 0).length
    const total = alphas(REST).length
    expect(shown(REST)).toBeGreaterThan(0)
    expect(shown(REST)).toBeLessThan(total)
    expect(shown({ ...REST, selected: true })).toBeGreaterThan(0)
    expect(alphas({ ...REST, selected: true })).not.toEqual(alphas(REST))
    expect(alphas({ ...REST, dragging: true })).not.toEqual(alphas(REST))
  })

  it('draws the selection ring for any selected tile and adds corner grips only when grips is set', () => {
    const i = input()
    const rest = plotStill(tileKit, i, text, 600, 400, 1, REST)
    const multi = plotStill(tileKit, i, text, 600, 400, 1, { ...REST, selected: true, grips: false })
    const sole = plotStill(tileKit, i, text, 600, 400, 1, { ...REST, selected: true, grips: true })

    expect(rest.overlay?.markCount ?? 0).toBe(0)
    expect(multi.overlay?.markCount).toBe(1)
    expect(sole.overlay?.markCount).toBeGreaterThan(1)
  })

  it.skipIf(!STILLS)('draws stills of every state', async () => {
    const states: [string, TileState][] = [
      ['rest', REST],
      ['hover', { ...REST, hovered: true }],
      ['selected', { ...REST, selected: true, grips: true }],
      ['dragging', { ...REST, selected: true, grips: true, dragging: true }],
    ]
    const cases: [string, TileInput, number][] = [
      ['wide', input(), 600],
      ['cut', input({ title: 'A rather long name for a plot that will not fit' }), 260],
      ['failure', input({ failure: 'Scarf plot could not be drawn.' }), 400],
    ]
    for (const scale of [1, 2, 0.5]) {
      for (const [name, i, width] of cases) {
        for (const [stateName, state] of states) {
          const still = plotStill(tileKit, i, text, width, 400, scale, state)
          still.placement.x = MARGIN * scale
          still.placement.y = MARGIN * scale
          const w = Math.ceil((width + 2 * MARGIN) * scale)
          const h = Math.ceil((400 + 2 * MARGIN) * scale)
          const data = new Float32Array(w * h * 4)
          for (let p = 0; p < data.length; p += 4) data.set([BOARD[0], BOARD[1], BOARD[2], 1], p)
          const raster = { width: w, height: h, data }
          paint(still.scene, still.placement, font, raster, undefined)
          if (still.overlay) paint(still.overlay, overlayPlacement(still.placement, still.overlay), font, raster, undefined)
          mkdirSync(STILLS ?? '', { recursive: true })
          writeFileSync(join(STILLS ?? '', `tile-${name}-${stateName}-${scale}.png`), await encodePng(toRgba8(raster), w, h))
        }
      }
    }
  })
})
