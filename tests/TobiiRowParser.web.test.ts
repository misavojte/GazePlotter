/**
 * Tobii web stimuli: each URL visit (URLStart to URLEnd, the URL in Event
 * value) is a section of its recording, the markers paired by strict
 * alternation. A page whose markers do not pair has no section and is
 * recorded as an exclusion. A page with mapped columns of its own reads its
 * mapped type and point. Synthetic exports only.
 *
 * @see $lib/data/ingest/formats/lib/rows/TobiiRowParser.ts
 */
import { describe, expect, it } from 'vitest'
import { tobiiConfig } from '$lib/data/ingest/formats/lib/rows/tobiiParsingConfig'
import { readAnswer } from '$lib/data/ingest/kernel/question'
import { TOBII_STIMULI } from '$lib/data/ingest/formats/questions'
import { TOBII_HEADER, runTobiiParser, tobiiRow } from './helpers/ingestAdapterHarness'

const HEADER = [...TOBII_HEADER, 'Event value', 'Fixation point X', 'Fixation point Y', 'Mapped fixation X [https://b.example]', 'Mapped fixation Y [https://b.example]']
const WEB = tobiiConfig(readAnswer(TOBII_STIMULI, 'web'))

const gaze = (ts: number, index: number, cells: Record<string, string> = {}, participant = 'P1'): string =>
  tobiiRow({ ts, gaze: true, catIdx: index, participant, cells }, HEADER)
const page = (ts: number, marker: 'URLStart' | 'URLEnd', url: string, participant = 'P1'): string =>
  tobiiRow({ ts, event: marker, participant, cells: { 'Event value': url } }, HEADER)

describe('Tobii web pages', () => {
  it('the web answer reads pages', () => {
    expect(WEB.web).toBe(true)
  })

  it('a page from URLStart to URLEnd, named by its URL; units cut at its markers', () => {
    const { outputs, data } = runTobiiParser(
      [gaze(500, 1), page(1000, 'URLStart', 'https://a.example'), gaze(1500, 1), gaze(2500, 2), page(3000, 'URLEnd', 'https://a.example'), gaze(3500, 3)],
      WEB,
      HEADER
    )
    expect(data.stimuli.partName).toEqual(['https://a.example'])
    expect(data.evidence.recordings[0].sections).toEqual([{ stimulus: 0, startUs: 1000, endUs: 3000 }])
    expect(outputs.map(u => [u.start, u.end, u.spatial])).toEqual([
      [0, 1, { x: 500, y: 500 }],
      [1, 2, { x: 500, y: 500 }],
    ])
    expect(data.dataExclusions).toBeUndefined()
  })

  it('a page with mapped columns of its own reads its mapped point', () => {
    const { outputs } = runTobiiParser(
      [page(1000, 'URLStart', 'https://b.example'), gaze(1500, 1, { 'Mapped fixation X [https://b.example]': '7', 'Mapped fixation Y [https://b.example]': '8' }), page(2000, 'URLEnd', 'https://b.example')],
      WEB,
      HEADER
    )
    expect(outputs.map(u => u.spatial)).toEqual([{ x: 7, y: 8 }])
  })

  it('a page whose markers do not pair has no section and is recorded; other pages and participants stay', () => {
    const { data } = runTobiiParser(
      [
        page(1000, 'URLStart', 'https://a.example'),
        gaze(1500, 1),
        page(2000, 'URLStart', 'https://a.example'),
        gaze(2500, 2),
        page(3000, 'URLEnd', 'https://a.example'),
        page(4000, 'URLStart', 'https://c.example'),
        gaze(4500, 3),
        page(5000, 'URLEnd', 'https://c.example'),
        page(1000, 'URLStart', 'https://a.example', 'P2'),
        gaze(1500, 1, {}, 'P2'),
        page(2000, 'URLEnd', 'https://a.example', 'P2'),
      ],
      WEB,
      HEADER
    )
    expect(data.dataExclusions).toEqual([{ stimulus: 'https://a.example', participant: 'P1', issues: [{ kind: 'double-start', timeSeconds: 0.002 }] }])
    const sections = data.evidence.recordings.map(r => r.sections.map(s => data.stimuli.partName[s.stimulus]))
    expect(sections).toEqual([['https://c.example'], ['https://a.example']])
  })

  it('thousands of page visits in one recording: one section each, linear', () => {
    const PAGES = 2000
    const rows: string[] = []
    for (let i = 0; i < PAGES; i++) {
      const base = i * 10_000
      rows.push(page(base, 'URLStart', `https://example.org/${i}`))
      rows.push(gaze(base + 1_000, i))
      rows.push(page(base + 2_000, 'URLEnd', `https://example.org/${i}`))
    }
    const { outputs } = runTobiiParser(rows, WEB, HEADER)
    expect(outputs.length).toBe(PAGES)
    expect(new Set(outputs.map(u => u.stimulus)).size).toBe(PAGES)
  }, 20_000)
})
