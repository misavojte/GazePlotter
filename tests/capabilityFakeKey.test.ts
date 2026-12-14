/**
 * One registry entry is all a new capability needs to reach every surface:
 * `help capabilities`, `inspect`'s document, the UI words and the remedy.
 * A fake key is appended to the registry for this file only (its own module
 * instance), as the seventh bit.
 */
import { describe, expect, it } from 'vitest'
import { CAPABILITIES, bitOf, lacking, needsWords, type CapabilityDef } from '$lib/data/capabilities'
import { capabilitiesHelp } from '../src/cli/help'
import { inspect } from '$lib/data/analysis'
import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { remedyOf } from '$lib/data/ingest/formats/registry'
import { makeDataType } from './helpers/dataTypeFixtures'

const FAKE: CapabilityDef = JSON.parse(
  JSON.stringify({
    key: 'pupilDiameter',
    scope: 'recording',
    what: 'pupil diameter',
    meaning: 'The gaze samples have the diameter of each pupil.',
    remedy: { text: 'Import the recordings with pupil columns.' },
  })
)
;(CAPABILITIES as CapabilityDef[]).push(FAKE)
const FAKE_BIT = 1 << (CAPABILITIES.length - 1)

describe('a capability added to the registry', () => {
  it('has the next bit and its words', () => {
    expect(FAKE_BIT).toBe(64)
    expect(bitOf(FAKE.key)).toBe(64)
    expect(lacking(0, FAKE_BIT)).toBe(FAKE)
    expect(needsWords(FAKE)).toBe('Needs pupil diameter')
    expect(FAKE.what).toBe('pupil diameter')
    expect(remedyOf(FAKE)).toEqual({ text: 'Import the recordings with pupil columns.' })
  })

  it('is in help capabilities', () => {
    expect(capabilitiesHelp()).toContain(
      'pupilDiameter (per recording): The gaze samples have the diameter of each pupil.\n  To get it: Import the recordings with pupil columns.'
    )
  })

  it("is in inspect's document, lacked by every recording, with its remedy", async () => {
    const engine = new DataEngine()
    engine.loadDataset(makeDataType([[[[0, 100, 0]], [[0, 80, 0]]]]))
    const seen = await inspect(engine)
    expect(seen.capabilities.keys.map(k => k.key)).toContain(FAKE.key)
    expect(seen.capabilities.keys.find(k => k.key === FAKE.key)).toMatchObject({
      scope: 'recording',
      meaning: FAKE.meaning,
      remedy: 'Import the recordings with pupil columns.',
      trials: 0,
      recordings: 0,
    })
  })
})
