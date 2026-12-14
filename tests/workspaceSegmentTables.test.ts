import { describe, expect, it } from 'vitest'
import { processAndValidateData } from '$lib/data/ingest/workspace/validator'
import type { Evidence } from '$lib/data/evidence/types'
import type { RawIngestPayload } from '$lib/data/types'
import { makeDataType } from './helpers/dataTypeFixtures'

// Every reader loop is sized by the evidence's row ranges and records. A
// damaged range or a record pointing past the dataset would hang or crash
// the import; the validator refuses the file instead.

function payload(tamper: (evidence: Evidence) => void): RawIngestPayload {
  const data = makeDataType([
    [
      [
        [0, 100, 0, 0],
        [100, 200, 0, 0],
      ],
      [[0, 50, 0, 0]],
    ],
    [[[0, 80, 0, 0]]],
  ])
  tamper(data.evidence)
  return { ...data }
}

const invalid = /Invalid workspace file/

describe('workspace evidence tables must agree with their records', () => {
  it('accepts evidence whose ranges match the rows', () => {
    expect(() => processAndValidateData(payload(() => {}))).not.toThrow()
  })

  it('refuses row ranges that reach past the rows or run backwards', () => {
    expect(() => processAndValidateData(payload(e => (e.segments.rowStart[1] = 4_000_000_000)))).toThrow(invalid)
    expect(() =>
      processAndValidateData(
        payload(e => {
          e.segments.rowStart[1] = 2
          e.segments.rowStart[2] = 1
        })
      )
    ).toThrow(invalid)
  })

  it('refuses a range table of another length than the recordings', () => {
    expect(() => processAndValidateData(payload(e => (e.segments.rowStart = e.segments.rowStart.slice(0, 2))))).toThrow(invalid)
  })

  it('refuses a recording of a participant or stimulus the dataset has not', () => {
    expect(() => processAndValidateData(payload(e => (e.recordings[0].participant = 9)))).toThrow(invalid)
    expect(() => processAndValidateData(payload(e => (e.recordings[0].sections[0].stimulus = 9)))).toThrow(invalid)
  })

  it('refuses two recordings of one participant on one stimulus', () => {
    expect(() =>
      processAndValidateData(
        payload(e => {
          e.recordings[1].participant = 0
        })
      )
    ).toThrow(invalid)
  })

  it('refuses columns of another length than the rows', () => {
    expect(() => processAndValidateData(payload(e => (e.segments.category = new Uint32Array(1))))).toThrow(invalid)
  })
})
