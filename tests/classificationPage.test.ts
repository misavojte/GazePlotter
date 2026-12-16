import { describe, expect, it } from 'vitest'
import { bitOf, lacking } from '$lib/data/capabilities'
import type { SampleEyes, Section } from '$lib/data/evidence/types'
import { sectionCounts, summarizeComparison, withCurrentSide, type FixationSpans, type RecordingComparison } from '$lib/data/eyeMovements/compare'
import { CLASSIFIERS, refusalOf, requiredMask } from '$lib/data/eyeMovements/methods'
import { classifiedBy, type ClassificationSource } from '$lib/data/eyeMovements/provenance'
import type { Classifier } from '$lib/data/eyeMovements/setting'
import {
  canDo,
  choices,
  classifiedWords,
  compareTable,
  fromWords,
  notClassifiedWords,
  presetSetting,
  recordingLines,
  sideName,
  type ClassificationStudy,
} from '$lib/prepare/classification'
import { amountLine, loadingProgress } from '$lib/workspace/loadingProgress'

// Every state of the Classification page (recommended.md 4.7) as lines:
// the radio's rows, the Recordings lines with their actions, What
// GazePlotter can do, the dock word and the From cells, from hand-made
// studies. The sources follow the read rule: a recording reads GazePlotter's
// rows when the setting's method classified it, else its file's.

const SAMPLES = bitOf('gazeSamples')
const ANGLE = bitOf('visualAngle')

interface Rec {
  /** The software of its file's fixations, or null without any. */
  software: string | null
  /** Gaze samples at this rate, or none. */
  hz?: number
  eyes?: SampleEyes
  /** With visual angle (default true when it has samples). */
  angle?: boolean
  /** The setting's method classified it (else it keeps its file's). */
  classified?: boolean
}

function studyOf(setting: Classifier | null, recs: Rec[]): ClassificationStudy {
  const bits = Uint8Array.from(recs, r => (r.hz === undefined ? 0 : SAMPLES | (r.angle === false ? 0 : ANGLE)))
  const samples = recs.map((r, i) => (r.hz === undefined ? null : { hz: r.hz, eyes: r.eyes ?? ('both' as SampleEyes), bits: bits[i] }))
  const recordings = recs.map((r, id): ClassificationSource => {
    const file = r.software === null ? null : ('file' as const)
    if (!setting) return { from: file, software: r.software, lacking: file ? null : 'eyeMovements', refusal: null }
    if (r.classified) return { from: 'derived', software: r.software, lacking: null, refusal: null }
    const sample = samples[id]
    const missing = lacking(bits[id], requiredMask(setting))
    if (missing || !sample) return { from: file, software: r.software, lacking: missing?.key ?? 'gazeSamples', refusal: null }
    const refusal = refusalOf(setting, sample.hz, sample.eyes) ?? (setting.version !== CLASSIFIERS[setting.method].version ? { kind: 'older' as const } : null)
    return { from: file, software: r.software, lacking: null, refusal }
  })
  return { setting, sources: { setting, recordings, methods: '' }, samples }
}

const many = (n: number, rec: Rec): Rec[] => Array.from({ length: n }, () => ({ ...rec }))
const IVT = presetSetting('ivt', 'fixation')
const I2MC = presetSetting('i2mc', 'authors')
const idle = { progress: null, failure: null }

/** The radio as lines: label, trailing, description or reason, and whether it is disabled. */
const radio = (study: ClassificationStudy) =>
  choices(study).map(c => [c.label, c.trailing ?? '', c.disabled ? `disabled: ${c.reason}` : (c.description ?? '')].filter(Boolean).join(' | '))

/** The Recordings section as lines, each with its action's words. */
const lines = (study: ClassificationStudy, run: Parameters<typeof recordingLines>[1] = idle) =>
  recordingLines(study, run).lines.map(l => `${l.warn ? '(warn) ' : ''}${l.text}${l.action ? ` [${l.action.words}]` : ''}`)

const word = (study: ClassificationStudy, classifying = false) => classifiedBy(study.sources, classifying)

describe('the Classification page, state by state', () => {
  it('a study without gaze samples: the methods one disabled row each, and what GazePlotter could do', () => {
    const study = studyOf(null, many(3, { software: 'SMI BeGaze' }))
    expect(radio(study)).toMatchInlineSnapshot(`
      [
        "From files, made by SMI BeGaze | As the eye tracker's software classified them.",
        "GazePlotter I-VT | disabled: Needs gaze samples.",
        "GazePlotter I2MC | disabled: Needs gaze samples.",
      ]
    `)
    expect(lines(study)).toEqual([])
    expect(canDo(study)).toMatchInlineSnapshot(`
      {
        "records": false,
        "screen": false,
        "text": "GazePlotter classifies eye movements itself from raw gaze samples. These files have none. Gaze samples come with a Tobii Pro Lab project, or Tobii Pro Lab exports with the gaze point of each eye. Import the recordings again from one of them, in place of these files.",
      }
    `)
    expect(word(study)).toBe('SMI BeGaze')
  })

  it('gaze samples without visual angle: both methods need it, and the page of the screen gives it', () => {
    const study = studyOf(null, many(3, { software: 'Tobii Pro Lab', hz: 300, angle: false }))
    expect(radio(study)).toMatchInlineSnapshot(`
      [
        "From files, made by Tobii Pro Lab | As the eye tracker's software classified them.",
        "GazePlotter I-VT | disabled: Needs visual angle.",
        "GazePlotter I2MC | disabled: Needs visual angle.",
      ]
    `)
    expect(canDo(study)).toMatchInlineSnapshot(`
      {
        "records": true,
        "screen": true,
        "text": "GazePlotter classifies eye movements itself from gaze samples with visual angle. These samples have none. Type the screen's size in pixels and millimetres and the viewing distance, and they have it. Exports that record it themselves: a Tobii Pro Lab project, or Tobii Pro Lab exports with each eye's position and gaze point in millimetres, and the recording resolution.",
      }
    `)
  })

  it('300 Hz with fixations: every row, no trailing count, no line', () => {
    const study = studyOf(null, many(4, { software: 'Tobii Pro Lab', hz: 300 }))
    expect(radio(study)).toMatchInlineSnapshot(`
      [
        "From files, made by Tobii Pro Lab | As the eye tracker's software classified them.",
        "GazePlotter I-VT, Fixation preset | Tobii Pro Lab's default filter, 30 degrees per second.",
        "GazePlotter I-VT, Attention preset | Tobii Pro Lab's Attention filter, 100 degrees per second.",
        "GazePlotter I-VT, custom values",
        "GazePlotter I2MC, authors' values | For noisy data with lost samples, as with infants. Hessels et al. (2017), values suggested for each rate.",
        "GazePlotter I2MC, custom values",
      ]
    `)
    expect(lines(study)).toEqual([])
    expect(canDo(study)).toBeNull()
    expect(word(study)).toBe('Tobii Pro Lab')
  })

  it('raw samples only: the files have no fixations, I-VT classifies every recording', () => {
    const study = studyOf(IVT, many(3, { software: null, hz: 300, classified: true }))
    expect(radio(study)[0]).toBe('From files | disabled: The files have no fixations.')
    expect(lines(study)).toEqual([])
    expect(word(study)).toBe('GazePlotter I-VT')
  })

  it("60 Hz: I-VT's Fixation preset reads none and offers the window that classifies them; I2MC's authors' values read all", () => {
    const files = studyOf(null, many(3, { software: 'Tobii Pro Lab', hz: 60 }))
    expect(radio(files)).toMatchInlineSnapshot(`
      [
        "From files, made by Tobii Pro Lab | As the eye tracker's software classified them.",
        "GazePlotter I-VT, Fixation preset | 0 of 3 | Tobii Pro Lab's default filter, 30 degrees per second.",
        "GazePlotter I-VT, Attention preset | 0 of 3 | Tobii Pro Lab's Attention filter, 100 degrees per second.",
        "GazePlotter I-VT, custom values",
        "GazePlotter I2MC, authors' values | For noisy data with lost samples, as with infants. Hessels et al. (2017), values suggested for each rate.",
        "GazePlotter I2MC, custom values",
      ]
    `)
    expect(lines(studyOf(IVT, many(3, { software: 'Tobii Pro Lab', hz: 60 })))).toMatchInlineSnapshot(`
      [
        "(warn) 3 recordings at 60 Hz are too slow for a 20 ms window, so they keep their files' eye movements. A window of 34 ms or more classifies them. [Use a 34 ms window]",
      ]
    `)
    expect(lines(studyOf(I2MC, many(3, { software: 'Tobii Pro Lab', hz: 60 })))).toEqual([])
    const fix = recordingLines(studyOf(IVT, many(3, { software: 'Tobii Pro Lab', hz: 60 })), idle).lines[0].action?.does
    expect(fix?.kind === 'values' && fix.setting.method === 'ivt' ? fix.setting.params.windowUs : null).toBe(34_000)
  })

  it("I2MC custom values the reference cannot run at 60 Hz: what fails, and the authors' values for 60 Hz", () => {
    const custom = { ...I2MC, params: { ...(I2MC.method === 'i2mc' ? I2MC.params : CLASSIFIERS.i2mc.presets.authors.params), windowUs: 250_000 } } as Classifier
    const study = studyOf(custom, many(3, { software: 'Tobii Pro Lab', hz: 60 }))
    expect(lines(study)).toMatchInlineSnapshot(`
      [
        "(warn) 3 recordings at 60 Hz are too slow for these I2MC values, so they keep their files' eye movements. [Use the authors' values for 60 Hz]",
      ]
    `)
    const fix = recordingLines(study, idle).lines[0].action?.does
    expect(fix?.kind === 'values' && fix.setting.method === 'i2mc' ? fix.setting.params : null).toEqual(CLASSIFIERS.i2mc.presets.authors.params)
    expect(fromWords(study.sources.recordings[0], custom)).toMatchInlineSnapshot(`
      {
        "problem": "At 60 Hz a 250 ms clustering window holds 15 samples; I2MC needs 25 with this filter and down-sampling.",
        "text": "File, too slow at 60 Hz",
      }
    `)
  })

  it('one eye under the strict average: Use Average', () => {
    const strict: Classifier = { ...IVT, params: { ...(IVT.method === 'ivt' ? IVT.params : CLASSIFIERS.ivt.presets.fixation.params), eye: 'strictAverage' } } as Classifier
    expect(lines(studyOf(strict, [{ software: 'Tobii Pro Lab', hz: 300, eyes: 'left' }, { software: 'Tobii Pro Lab', hz: 300, classified: true }]))).toMatchInlineSnapshot(`
      [
        "Eye movements come from 2 sources, so participants across them do not compare.",
        "1 recording holds the left eye only, which the strict average cannot use, so it keeps its file's eye movements. Average or Left classifies it. [Use Average]",
      ]
    `)
  })

  it('a Pro Lab project with its filter: the files disabled, custom values lit with their values in short', () => {
    const custom = { ...IVT, params: { ...CLASSIFIERS.ivt.presets.fixation.params, windowUs: 30_000, thresholdDegPerS: 40 } } as Classifier
    const study = studyOf(custom, many(2, { software: null, hz: 600, classified: true }))
    expect(radio(study)).toMatchInlineSnapshot(`
      [
        "From files | disabled: The files have no fixations.",
        "GazePlotter I-VT, Fixation preset | Tobii Pro Lab's default filter, 30 degrees per second.",
        "GazePlotter I-VT, Attention preset | Tobii Pro Lab's Attention filter, 100 degrees per second.",
        "GazePlotter I-VT, custom values | 30 ms window, 40 degrees per second.",
        "GazePlotter I2MC, authors' values | For noisy data with lost samples, as with infants. Hessels et al. (2017), values suggested for each rate.",
        "GazePlotter I2MC, custom values",
      ]
    `)
  })

  it('a project and a BeGaze export: two sources, the BeGaze recordings keep their files', () => {
    const study = studyOf(IVT, [...many(14, { software: null, hz: 300, classified: true }), ...many(10, { software: 'SMI BeGaze' })])
    expect(radio(study)).toMatchInlineSnapshot(`
      [
        "From files, made by SMI BeGaze | 10 of 24 | As the eye tracker's software classified them.",
        "GazePlotter I-VT, Fixation preset | 14 of 24 | Tobii Pro Lab's default filter, 30 degrees per second.",
        "GazePlotter I-VT, Attention preset | 14 of 24 | Tobii Pro Lab's Attention filter, 100 degrees per second.",
        "GazePlotter I-VT, custom values",
        "GazePlotter I2MC, authors' values | 14 of 24 | For noisy data with lost samples, as with infants. Hessels et al. (2017), values suggested for each rate.",
        "GazePlotter I2MC, custom values",
      ]
    `)
    expect(lines(study)).toMatchInlineSnapshot(`
      [
        "Eye movements come from 2 sources, so participants across them do not compare.",
        "10 recordings have no gaze samples, so they keep their files' eye movements.",
      ]
    `)
    expect(recordingLines(study, idle).sources).toEqual([
      { name: 'GazePlotter I-VT', recordings: 14 },
      { name: 'SMI BeGaze', recordings: 10 },
    ])
    expect(word(study)).toBe('2 sources')
  })

  it('without visual angle under a method: kept or left out, both pointing at the page of the screen', () => {
    const study = studyOf(IVT, [{ software: 'Tobii Pro Lab', hz: 300, angle: false }, { software: null, hz: 300, angle: false }, { software: null, hz: 300, classified: true }])
    expect(lines(study)).toMatchInlineSnapshot(`
      [
        "Eye movements come from 2 sources, so participants across them do not compare.",
        "1 recording has gaze samples without visual angle, so it keeps its file's eye movements. Type the screen's size and the viewing distance to give it. [Set the screen and distance…]",
        "1 recording has gaze samples without visual angle and no fixations in its file, so it is left out. [Set the screen and distance…]",
      ]
    `)
  })

  it('the files lit, some recordings without fixations in them: left out, and I-VT offered to compare', () => {
    const study = studyOf(null, [...many(2, { software: 'Tobii Pro Lab', hz: 300 }), ...many(2, { software: null, hz: 300 })])
    expect(lines(study)).toMatchInlineSnapshot(`
      [
        "2 recordings have no fixations in their files, so they are left out. GazePlotter I-VT classifies them. [Compare with I-VT]",
      ]
    `)
    expect(recordingLines(study, idle).lines[0].action?.does).toEqual({ kind: 'compare', value: 'ivt:fixation' })
    expect(word(study)).toBe('Tobii Pro Lab')
  })

  it('classifying, stopped and an earlier build', () => {
    const study = studyOf(I2MC, many(2, { software: 'Tobii Pro Lab', hz: 300 }))
    expect(lines(study, { progress: { done: 1, total: 2 }, failure: null })).toEqual(['Classifying 1 of 2 recordings.'])
    expect(recordingLines(study, { progress: { done: 1, total: 2 }, failure: null }).lines[0].fraction).toBe(0.5)
    expect(lines(study, { progress: null, failure: 'out of memory' })).toEqual(['I2MC stopped: out of memory [Run again]'])
    const older = studyOf({ ...IVT, version: CLASSIFIERS.ivt.version + 1 }, many(2, { software: 'Tobii Pro Lab', hz: 300 }))
    expect(lines(older)).toEqual(['Made by an earlier GazePlotter. Run again to classify with this one. [Run again]'])
    expect(word(study, true)).toBe('Classifying')
  })

  it('the dock word: several programs or an unnamed one under the files, none at all', () => {
    expect(word(studyOf(null, [{ software: 'Tobii Pro Lab' }, { software: 'SMI BeGaze' }]))).toBe('From files')
    expect(word(studyOf(null, [{ software: null }]))).toBe('None')
    expect(word(studyOf(null, [{ software: 'The file' }]))).toBe('From files')
    expect(word(studyOf(I2MC, many(2, { software: null, hz: 300, classified: true })))).toBe('GazePlotter I2MC')
  })

  it('the From cell: who classified, and under a method why not, with the full sentence', () => {
    const study = studyOf(IVT, [
      { software: 'Tobii Pro Lab', hz: 300, classified: true },
      { software: 'Tobii Pro Lab', hz: 60 },
      { software: 'SMI BeGaze' },
      { software: null, hz: 300, angle: false },
    ])
    expect(study.sources.recordings.map(s => fromWords(s, IVT))).toMatchInlineSnapshot(`
      [
        {
          "problem": null,
          "text": "I-VT",
        },
        {
          "problem": "60 Hz is too slow for a 20 ms velocity window: it holds 2 samples, I-VT needs 3.",
          "text": "File, too slow at 60 Hz",
        },
        {
          "problem": "This recording has no gaze samples.",
          "text": "File, no gaze samples",
        },
        {
          "problem": "The gaze samples of this recording have no visual angle.",
          "text": "None, no visual angle",
        },
      ]
    `)
    expect(fromWords({ from: null, software: null, lacking: 'eyeMovements', refusal: null }, null)).toEqual({ text: 'None', problem: null })
  })

  it('a comparison cell says why a side left a recording, as the From cell does', () => {
    const study = studyOf(IVT, [
      { software: 'Tobii Pro Lab', hz: 60 },
      { software: 'SMI BeGaze' },
      { software: null, hz: 300, angle: false },
      { software: null, hz: 300, classified: true },
    ])
    expect([0, 1, 2].map(id => notClassifiedWords(study, IVT, id))).toEqual(['Too slow at 60 Hz', 'No gaze samples', 'No visual angle'])
    expect(notClassifiedWords(study, null, 3)).toBe('No fixations in the file')
  })
})

describe('who classified, in a figure\'s lead', () => {
  it('names the method in short, then the files that kept their own', () => {
    expect(classifiedWords(studyOf(IVT, many(3, { software: 'Tobii Pro Lab', hz: 120, classified: true })).sources)).toBe('I-VT at 30°/s')
    const mixed = studyOf(IVT, [...many(2, { software: 'Tobii Pro Lab', hz: 120, classified: true }), { software: 'Tobii Pro Lab' }])
    expect(classifiedWords(mixed.sources)).toBe('I-VT at 30°/s, 1 recording by Tobii Pro Lab')
    expect(classifiedWords(studyOf(I2MC, many(2, { software: null, hz: 300, classified: true })).sources)).toBe('I2MC with a cutoff of mean plus 2 SD')
  })

  it('names the files\' software without a method, and nothing without eye movements', () => {
    expect(classifiedWords(studyOf(null, many(2, { software: 'Tobii Pro Lab' })).sources)).toBe('Tobii Pro Lab')
    expect(classifiedWords(studyOf(null, many(2, { software: 'The file' })).sources)).toBe("the eye tracker's software")
    expect(classifiedWords(studyOf(null, many(2, { software: null })).sources)).toBe(null)
  })
})

describe('the comparison table', () => {
  const SECTIONS: Section[] = [{ stimulus: 0, startUs: 0, endUs: 10_000_000 }]
  const spans = (n: number, ms: number): FixationSpans => ({
    count: n,
    startUs: Float64Array.from({ length: n }, (_, i) => i * 400_000),
    endUs: Float64Array.from({ length: n }, (_, i) => i * 400_000 + ms * 1000),
  })
  const comparison = (recording: number, current: FixationSpans | null, compared: FixationSpans | null): RecordingComparison => ({
    recording,
    stimuli: [0],
    current: current !== null,
    compared: compared !== null,
    table: false,
    counts: sectionCounts(SECTIONS, current, compared, null),
  })
  const why = (recording: number, side: 'current' | 'compared') => `${side} left ${recording}`
  const comparisons = [
    comparison(0, spans(20, 200), spans(22, 180)),
    comparison(1, spans(18, 250), spans(18, 250)),
    comparison(2, spans(21, 220), spans(24, 200)),
    comparison(3, spans(19, 210), spans(19, 230)),
    comparison(4, spans(20, 200), spans(9, 300)),
    comparison(5, spans(15, 240), null),
  ]

  it('per recording, the median and all recordings both classify, compared minus current, far differences bold, why a side left one', () => {
    const table = compareTable(summarizeComparison(comparisons), [0, 1, 2, 3, 4, 5], 'fixations', false, why)
    expect(table).toMatchInlineSnapshot(`
      {
        "all": {
          "compared": "92",
          "current": "98",
          "difference": "−6",
        },
        "median": {
          "compared": "19",
          "current": "20",
          "difference": "0",
        },
        "rows": [
          {
            "compared": "22",
            "current": "20",
            "difference": "+2",
            "missing": null,
            "recording": 0,
            "strong": false,
          },
          {
            "compared": "18",
            "current": "18",
            "difference": "0",
            "missing": null,
            "recording": 1,
            "strong": false,
          },
          {
            "compared": "24",
            "current": "21",
            "difference": "+3",
            "missing": null,
            "recording": 2,
            "strong": false,
          },
          {
            "compared": "19",
            "current": "19",
            "difference": "0",
            "missing": null,
            "recording": 3,
            "strong": false,
          },
          {
            "compared": "9",
            "current": "20",
            "difference": "−11",
            "missing": null,
            "recording": 4,
            "strong": true,
          },
          {
            "compared": "compared left 5",
            "current": "15",
            "difference": "",
            "missing": "compared",
            "recording": 5,
            "strong": false,
          },
        ],
      }
    `)
  })

  it('mean duration in ms and time in fixations in percent', () => {
    const summary = summarizeComparison(comparisons)
    expect(compareTable(summary, [0, 1], 'duration', false, why).rows.map(r => [r.current, r.compared, r.difference])).toMatchInlineSnapshot(`
      [
        [
          "200 ms",
          "180 ms",
          "−20 ms",
        ],
        [
          "250 ms",
          "250 ms",
          "0 ms",
        ],
      ]
    `)
    expect(compareTable(summary, [0, 1], 'time', false, why).rows.map(r => [r.current, r.compared, r.difference])).toMatchInlineSnapshot(`
      [
        [
          "40 %",
          "40 %",
          "0 %",
        ],
        [
          "45 %",
          "45 %",
          "0 %",
        ],
      ]
    `)
  })

  it('takes the current side as the study reads it now, the compared side as classified', () => {
    const now = [comparison(0, spans(5, 100), null), comparison(1, null, null)]
    const merged = withCurrentSide([comparisons[0], comparisons[1]], now)
    expect(compareTable(summarizeComparison(merged), [0, 1], 'fixations', false, why).rows.map(r => [r.current, r.compared, r.difference])).toEqual([
      ['5', '22', '+17'],
      ['current left 1', '18', ''],
    ])
  })

  it('reads Classifying on the compared side while it classifies', () => {
    const own = comparisons.map(c => ({ ...c, compared: false }))
    const table = compareTable(summarizeComparison(own), [0, 1], 'fixations', true, why)
    expect(table.rows.map(r => [r.current, r.compared, r.difference])).toEqual([
      ['20', 'Classifying', ''],
      ['18', 'Classifying', ''],
    ])
    expect(table.median.compared).toBe('Classifying')
  })

  it('names the sides by method, by preset when both are one method, and the files as File', () => {
    expect([sideName(IVT, I2MC), sideName(I2MC, IVT), sideName(null, IVT), sideName(IVT, null)]).toEqual(['I-VT', 'I2MC', 'File', 'I-VT'])
    expect(sideName(presetSetting('ivt', 'attention'), IVT)).toBe('Attention preset')
  })
})

describe('the loading card', () => {
  const none = { download: null, reading: null, downloadOrigin: null }

  it('starts, downloads, reads, then classifies', () => {
    expect(loadingProgress(none, null)).toMatchObject({ phase: 'start', title: 'Starting', amount: null, fraction: null })
    const download = loadingProgress({ download: { source: 'data.csv from osf.io', loaded: 1024, total: 4096, waiting: null }, reading: null, downloadOrigin: 'initial' }, { done: 1, total: 4 })
    expect(download).toMatchObject({ phase: 'download', title: 'Downloading data', source: 'data.csv from osf.io', fraction: 0.25, skippable: true })
    expect(amountLine(download, 1024)).toBe('1.0 of 4.0 KiB')
    const read = loadingProgress({ ...none, reading: { source: 'data.csv', loaded: 0, total: null, waiting: null } }, null)
    expect(read).toMatchObject({ phase: 'read', title: 'Reading data', fraction: null })
    expect(amountLine(read, 0)).toBe('')
    const classify = loadingProgress(none, { done: 3, total: 12 })
    expect(classify).toMatchObject({ phase: 'classify', title: 'Classifying eye movements', source: null, fraction: 0.25, skippable: false })
    expect(amountLine(classify, 3)).toBe('3 of 12 recordings')
  })

  it('a link the user typed is not offered to skip', () => {
    expect(loadingProgress({ download: { loaded: 1, total: 2, waiting: 'offline' }, reading: null, downloadOrigin: 'link' }, null)).toMatchObject({ waiting: 'offline', skippable: false })
  })
})
