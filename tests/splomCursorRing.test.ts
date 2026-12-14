/**
 * The SPLOM's PLOT CURSOR ring, drawn by the matrix kit's overlay. The ring and
 * the dot come out of one projection (splomPoint), so a ring sits exactly on a
 * dot of the scene. The ring reads the vectors per participant, so a participant
 * with a missing value rings only the cells where the pair is complete.
 */
import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import type { MetricCorrelationResult } from '$lib/plots/metric-correlation/types'
import { matrixSceneKit, type MatrixInput } from '$lib/plots/shared/matrix/sceneKit'
import { splomCells } from '$lib/plots/shared/matrix/sceneSplom'
import { smoothRamp } from '$lib/color/scale'
import { PARKED_PLAYBACK } from '$lib/render/chrome/playback'
import { plotStill } from '$lib/render/kit/still'
import { HEAD, headKind, MARK, MARK_F_STRIDE, MARK_I_STRIDE, P0, type Scene } from '$lib/render/scene'
import { createTypesetter, openFont } from '$lib/render/text/font'

const fontBytes = readFileSync(resolve(process.cwd(), 'src/lib/render/text/figtree.fonttable'))
const text = createTypesetter(openFont(new Uint8Array(fontBytes.buffer, fontBytes.byteOffset, fontBytes.byteLength)))

/** 3 metrics x 3 participants. Participant 22 has a NaN on metric c. */
function result(): MetricCorrelationResult {
  const vectors = [
    { metricId: 'a', values: [1, 2, 3] },
    { metricId: 'b', values: [10, 20, 30] },
    { metricId: 'c', values: [100, Number.NaN, 300] },
  ]
  const cells = []
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) cells.push({ rowMetricId: vectors[row].metricId, colMetricId: vectors[col].metricId, r: 0.5, n: 3 })
  }
  return {
    metrics: vectors.map(v => ({ id: v.metricId, label: v.metricId, unit: '' })),
    vectors,
    cells,
    correlationMethod: 'pearson',
    sampleSize: 3,
    participantIds: [11, 22, 33],
  }
}

function input(): MatrixInput {
  return {
    matrix: new Float64Array([1, 0.5, 0.5, 0.5, 1, 0.5, 0.5, 0.5, 1]),
    labels: ['a', 'b', 'c'],
    xAxisTitle: 'Metric',
    yAxisTitle: 'Metric',
    colorRamp: smoothRamp(['#eef1f7', '#f5f6f8', '#f8eeee']),
    colorValueRange: [-1, 1],
    maskDiagonal: true,
    legendTitle: 'Pearson correlation coefficient',
    legendTitleOnly: true,
    getCellTooltip: () => [],
    splom: splomCells(result()),
  }
}

/** Each disc's anchor floats (the mark's points, before its radius). */
function discs(scene: Scene | null): string[] {
  const out: string[] = []
  if (scene === null) return out
  for (let m = 0; m < scene.markCount; m++) {
    if (headKind(scene.markI[m * MARK_I_STRIDE + HEAD]) !== MARK.DISC) continue
    out.push(Array.from(scene.markF.subarray(m * MARK_F_STRIDE, m * MARK_F_STRIDE + P0)).join(','))
  }
  return out
}

function overlayFor(participants: readonly number[]) {
  return plotStill(matrixSceneKit, input(), text, 600, 520, 1, {
    hover: null,
    highlights: [],
    cursor: { times: [], participants },
    playback: PARKED_PLAYBACK,
  })
}

describe('splom cursor ring', () => {
  it('rings exactly where that participant dot was drawn (one projection)', () => {
    const s = overlayFor([33])
    // Participant 33 has no NaN, so all three lower-triangle cells ring it: a halo and a ring each.
    const rings = discs(s.overlay)
    expect(rings).toHaveLength(3 * 2)
    const dots = discs(s.scene)
    for (const ring of rings) expect(dots).toContain(ring)
  })

  it('skips a cell where that participant has an incomplete pair', () => {
    // Participant 22 is NaN on metric c, so the two cells pairing c drop out.
    expect(discs(overlayFor([22]).overlay)).toHaveLength(1 * 2)
  })

  it('draws nothing for a participant this plot does not show', () => {
    expect(discs(overlayFor([999]).overlay)).toHaveLength(0)
  })

  it('rings both of a cursor pair, in every cell where each has a pair', () => {
    // 11 rings 3 cells; 22 rings 1.
    expect(discs(overlayFor([11, 22]).overlay)).toHaveLength(4 * 2)
  })
})
