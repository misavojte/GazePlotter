/**
 * Tobii Pro Lab TSV gaze samples: the per-eye columns of each recording
 * become its samples (px gaze, eye position and pupil in mm, NaN where the
 * eye is not valid), with the nominal rate and the display plane read off
 * the gaze in px and in DACS mm. Older exports spell units in parentheses
 * (`(DACSmm)`), newer ones in brackets (`[DACS mm]`): every accepted
 * spelling is its own row below. The combined `Gaze point X/Y` is the
 * export filter's output and is never read as samples.
 *
 * @see $lib/data/ingest/formats/lib/rows/tobiiSampleColumns.ts
 */
import { describe, it, expect } from 'vitest'
import { readSamples } from '$lib/data/evidence/samples'
import type { SampleRecord } from '$lib/data/evidence/types'
import { tobiiSampleColumns } from '$lib/data/ingest/formats/lib/rows/tobiiSampleColumns'
import { TOBII_HEADER, tobiiRow, runTobiiParserWithSamples } from './helpers/ingestAdapterHarness'

const MEDIA = 'Presented Stimulus name'
/** mm per px of the synthetic screen, both axes. */
const MM_PER_PX = 0.25

type Spelling = { px: (side: string, axis: string) => string; mm: (name: string) => string; pupil: (side: string) => string; resolution: (axis: string) => string }

const SPELLINGS: Record<string, Spelling> = {
  'older, units in parentheses': {
    px: (side, axis) => `Gaze point ${side} ${axis}`,
    mm: name => `${name} (DACSmm)`,
    pupil: side => `Pupil diameter ${side}`,
    resolution: axis => `Recording resolution ${axis}`,
  },
  'older, px unit in parentheses': {
    px: (side, axis) => `Gaze point ${side} ${axis} (DACSpx)`,
    mm: name => `${name} (DACSmm)`,
    pupil: side => `Pupil diameter ${side} (mm)`,
    resolution: axis => `Recording resolution ${axis}`,
  },
  'newer, units in brackets': {
    px: (side, axis) => `Gaze point ${side} ${axis} [DACS px]`,
    mm: name => `${name} [DACS mm]`,
    pupil: side => `Pupil diameter ${side} [mm]`,
    resolution: axis => `Recording resolution ${axis} [px]`,
  },
  'mixed: bracketed px, parenthesised mm': {
    px: (side, axis) => `Gaze point ${side} ${axis} [DACS px]`,
    mm: name => `${name} (DACSmm)`,
    pupil: side => `Pupil diameter ${side} [mm]`,
    resolution: axis => `Recording resolution ${axis}`,
  },
}

/** Every sample column of both eyes in one spelling, with the combined gaze columns too. */
function sampleHeader(spelling: Spelling, drop: (name: string) => boolean = () => false): string[] {
  const names = [MEDIA, 'Gaze point X', 'Gaze point Y', spelling.resolution('width'), spelling.resolution('height')]
  for (const side of ['left', 'right']) {
    names.push(spelling.px(side, 'X'), spelling.px(side, 'Y'), `Validity ${side}`, spelling.pupil(side))
    for (const axis of ['X', 'Y', 'Z']) names.push(spelling.mm(`Eye position ${side} ${axis}`))
    for (const axis of ['X', 'Y']) names.push(spelling.mm(`Gaze point ${side} ${axis}`))
  }
  return [...TOBII_HEADER, ...names.filter(name => !drop(name))]
}

/** One 300 Hz sample: the left eye looks at (x, y), the right 10 px to its right; the combined columns hold nonsense. */
function sampleRow(header: string[], spelling: Spelling, ts: number, x: number, y: number, rightValid = true, mmOf = (px: number) => String(px * MM_PER_PX)): string {
  const cells: Record<string, string> = {
    [MEDIA]: 'Picture',
    'Gaze point X': '-999',
    'Gaze point Y': '-999',
    [spelling.resolution('width')]: '1920',
    [spelling.resolution('height')]: '1080',
  }
  const eye = (side: string, gx: number, valid: boolean, z: number) => {
    cells[spelling.px(side, 'X')] = String(gx)
    cells[spelling.px(side, 'Y')] = String(y)
    cells[`Validity ${side}`] = valid ? 'Valid' : 'Invalid'
    cells[spelling.pupil(side)] = '3.5'
    cells[spelling.mm(`Eye position ${side} X`)] = String(side === 'left' ? 200 : 260)
    cells[spelling.mm(`Eye position ${side} Y`)] = '150'
    cells[spelling.mm(`Eye position ${side} Z`)] = String(z)
    cells[spelling.mm(`Gaze point ${side} X`)] = mmOf(gx)
    cells[spelling.mm(`Gaze point ${side} Y`)] = mmOf(y)
  }
  eye('left', x, true, 600)
  eye('right', x + 10, rightValid, 610)
  return tobiiRow({ ts, gaze: true, cells }, header)
}

const STEP_US = 3333

function rowsOf(header: string[], spelling: Spelling, count = 12): string[] {
  return Array.from({ length: count }, (_, i) => sampleRow(header, spelling, 1_000_000 + i * STEP_US, 400 + i, 300, i !== 3))
}

async function samplesOf(record: SampleRecord) {
  const { timeUs, columns } = await readSamples(record, ['lx', 'ly', 'rx', 'ry', 'loz', 'roz', 'lp', 'rp'])
  const [lx, ly, rx, ry, loz, roz, lp, rp] = columns
  return { timeUs, lx, ly, rx, ry, loz, roz, lp, rp }
}

describe('Tobii TSV gaze samples: every column spelling', () => {
  it.each(Object.entries(SPELLINGS))('%s', async (_, spelling) => {
    const header = sampleHeader(spelling)
    const columns = tobiiSampleColumns(header)
    expect(columns.eyes).toBe('both')
    expect(columns.origins).toBe(true)
    expect(columns.pupil).toBe(true)
    expect(columns.mmGaze).toBe(true)
    expect(columns.missingGeometry).toEqual([])

    const { data, warnings } = await runTobiiParserWithSamples(rowsOf(header, spelling), {}, header)
    expect(warnings).toEqual([])
    const [record] = data.evidence.samples
    expect(data.evidence.samples).toHaveLength(1)
    expect(record.rows).toBe(12)
    expect(record.eyes).toBe('both')
    expect(record.nominalHz).toBe(300)
    expect(record.display).toEqual({ corners: [0, 0, 0, 1920 * MM_PER_PX, 0, 0, 0, 1080 * MM_PER_PX, 0], widthPx: 1920, heightPx: 1080 })

    const s = await samplesOf(record)
    expect(s.timeUs[1] - s.timeUs[0]).toBe(STEP_US)
    // The per-eye columns, never the combined -999.
    expect(s.lx[0]).toBe(400)
    expect(s.ly[0]).toBe(300)
    expect(s.rx[0]).toBe(410)
    expect(s.loz[0]).toBe(600)
    expect(s.roz[0]).toBe(610)
    expect(s.lp[0]).toBeCloseTo(3.5, 5)
    // Sample 3: the right eye invalid, all its columns NaN; the left kept.
    expect(Number.isNaN(s.rx[3]) && Number.isNaN(s.ry[3]) && Number.isNaN(s.roz[3]) && Number.isNaN(s.rp[3])).toBe(true)
    expect(s.lx[3]).toBe(403)
  })

  it('reads the gaze columns by unit, never a near miss', () => {
    const header = [
      ...TOBII_HEADER,
      'Gaze point X',
      'Gaze point Y',
      'Gaze point left X [MCS norm]',
      'Gaze point left Y [MCS norm]',
      'Gaze point left X (MCSnorm)',
      'Gaze point left Y (MCSnorm)',
      'Gaze point left Xs',
      'Eye position left X',
    ]
    const columns = tobiiSampleColumns(header)
    expect(columns.eyes).toBeNull()
    expect(Object.values(columns.columns).every(c => c === -1)).toBe(true)
  })
})

describe('Tobii TSV gaze samples: what the file lacks', () => {
  const spelling = SPELLINGS['newer, units in brackets']

  it('the combined gaze point alone is no samples', async () => {
    const header = [...TOBII_HEADER, MEDIA, 'Gaze point X [DACS px]', 'Gaze point Y [DACS px]']
    const rows = [0, 1, 2].map(i => tobiiRow({ ts: 1000 + i * STEP_US, gaze: true, cells: { [MEDIA]: 'Picture', 'Gaze point X [DACS px]': '5', 'Gaze point Y [DACS px]': '5' } }, header))
    const { data, warnings } = await runTobiiParserWithSamples(rows, {}, header)
    expect(data.evidence.samples).toEqual([])
    expect(warnings).toEqual([])
  })

  it('without the eye positions and gaze in mm: samples kept, no display plane, I-VT refused naming the columns', async () => {
    const header = sampleHeader(spelling, name => name.startsWith('Eye position') || name.endsWith('[DACS mm]'))
    expect(tobiiSampleColumns(header).missingGeometry).toEqual([
      'Eye position left X [DACS mm]',
      'Eye position left Y [DACS mm]',
      'Eye position left Z [DACS mm]',
      'Gaze point left X [DACS mm]',
      'Gaze point left Y [DACS mm]',
      'Eye position right X [DACS mm]',
      'Eye position right Y [DACS mm]',
      'Eye position right Z [DACS mm]',
      'Gaze point right X [DACS mm]',
      'Gaze point right Y [DACS mm]',
    ])
    const { data, warnings } = await runTobiiParserWithSamples(rowsOf(header, spelling), {}, header)
    const [record] = data.evidence.samples
    expect(record.rows).toBe(12)
    expect(record.display).toBeNull()
    expect(record.columns.map(c => c.name)).toEqual(['timeUs', 'lx', 'ly', 'lp', 'rx', 'ry', 'rp'])
    expect(warnings).toEqual([
      `The gaze samples were read without Eye position left X [DACS mm], Eye position left Y [DACS mm], Eye position left Z [DACS mm], Gaze point left X [DACS mm], Gaze point left Y [DACS mm], Eye position right X [DACS mm], Eye position right Y [DACS mm], Eye position right Z [DACS mm], Gaze point right X [DACS mm], Gaze point right Y [DACS mm], so the file does not give their visual angle: type the screen's size and the viewing distance on the Screen page of Stimuli to classify them.`,
    ])
  })

  it('without the screen size: no display plane', async () => {
    const header = sampleHeader(spelling, name => name.startsWith('Recording resolution'))
    const { data, warnings } = await runTobiiParserWithSamples(rowsOf(header, spelling), {}, header)
    expect(data.evidence.samples[0].display).toBeNull()
    expect(warnings).toEqual([`The gaze samples were read without Recording resolution width [px], Recording resolution height [px], so the file does not give their visual angle: type the screen's size and the viewing distance on the Screen page of Stimuli to classify them.`])
  })

  it('without a Sensor column an event row is no sample', async () => {
    const header = sampleHeader(spelling).filter(name => name !== 'Sensor')
    const rows = rowsOf(header, spelling, 4)
    rows.splice(2, 0, tobiiRow({ ts: 1_000_000 + STEP_US + 1000, event: 'KeyPress' }, header))
    const { data } = await runTobiiParserWithSamples(rows, {}, header)
    expect(data.evidence.samples[0].rows).toBe(4)
  })

  it('one eye: that eye only', async () => {
    const header = sampleHeader(spelling, name => name.includes('right'))
    const { data } = await runTobiiParserWithSamples(rowsOf(header, spelling), {}, header)
    const [record] = data.evidence.samples
    expect(record.eyes).toBe('left')
    expect(record.columns.map(c => c.name)).toEqual(['timeUs', 'lx', 'ly', 'lox', 'loy', 'loz', 'lp'])
    expect(record.display).not.toBeNull()
  })

  it('mm off the line by rounding, with a decimal comma, as Pro Lab writes them: one display plane', async () => {
    // 0.275 mm per px (a 528 mm wide 1920 px screen), each mm 0.15 mm (0.55 px)
    // off the line, as whole px and 0.1 mm rounding leave it: near 100 px the
    // ratio mm / px then varies by more than 1 %, yet every point is one display.
    const scale = 0.275
    const mmOf = (px: number) => (px * scale + (px % 2 === 0 ? 0.15 : -0.15)).toFixed(3).replace('.', ',')
    const header = sampleHeader(spelling)
    const points = [
      [100, 100],
      [101, 1019],
      [955, 101],
      [1903, 1077],
    ]
    const rows = points.map(([x, y], i) => sampleRow(header, spelling, 1_000_000 + i * STEP_US, x, y, true, mmOf))
    const { data, warnings } = await runTobiiParserWithSamples(rows, {}, header)
    expect(warnings).toEqual([])
    const corners = data.evidence.samples[0].display?.corners ?? []
    expect(corners[3] / 1920).toBeCloseTo(scale, 3)
    expect(corners[7] / 1080).toBeCloseTo(scale, 3)
  })

  it('a mm per px that is not one number: no display plane, said', async () => {
    const header = sampleHeader(spelling)
    const rows = rowsOf(header, spelling).map((row, i) => (i === 6 ? row.replace(`\t${(406 * MM_PER_PX).toString()}\t`, `\t${406 * MM_PER_PX * 1.5}\t`) : row))
    const { data, warnings } = await runTobiiParserWithSamples(rows, {}, header)
    expect(data.evidence.samples[0].display).toBeNull()
    expect(warnings).toEqual([`The gaze points in mm and in px of recording R1 are not one scale apart (the screen's resolution may have changed during it), so its screen is not known from the file: type it on the Screen page of Stimuli to classify it; the eye positions the file holds are used with it.`])
  })
})
