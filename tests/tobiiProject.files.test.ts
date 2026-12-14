/**
 * The Tobii Pro Lab project's XML files: the XML reader, tobii.project and
 * its version gate, the .rec recording brief, stimulus, timeline,
 * participant and media files, and their refusals. Synthetic files only.
 */
import { describe, expect, it } from 'vitest'
import { guidBytes, guidFromBytes } from '$lib/data/ingest/formats/tobiiProject/guid'
import { readMediaFile, readParticipant, readStimulus, readTimeline } from '$lib/data/ingest/formats/tobiiProject/experiment'
import { checkProjectVersion, readProjectInfo } from '$lib/data/ingest/formats/tobiiProject/project'
import { readRecordingBrief } from '$lib/data/ingest/formats/tobiiProject/recording'
import { parseXml } from '$lib/data/ingest/formats/tobiiProject/xml'
import { KEYS, mediaXml, participantXml, projectXml, recXml, stimulusXml, timelineXml } from './tobiiProject.fixtures'

describe('parseXml', () => {
  it('reads elements by local name, attributes, entities, CDATA and self-closing tags', () => {
    const root = parseXml('﻿<?xml version="1.0"?><!-- c --><a:Root xmlns:a="x" a:k="v &amp; w"><B i:nil="true"/><C>1 &lt; 2 &#x41;&#66;<![CDATA[<raw>]]></C></a:Root>')
    expect(root.name).toBe('Root')
    expect([...root.attributes]).toEqual([['k', 'v & w']])
    expect(root.children.map(c => c.name)).toEqual(['B', 'C'])
    expect(root.children[0].attributes.get('nil')).toBe('true')
    expect(root.children[1].text).toBe('1 < 2 AB<raw>')
  })

  it('refuses what it does not read', () => {
    expect(() => parseXml('<a><b></a>')).toThrow(/<\/a> closes <b>/)
    expect(() => parseXml('<a>')).toThrow(/<a> is never closed/)
    expect(() => parseXml('<!DOCTYPE a><a/>')).toThrow(/DOCTYPE/)
    expect(() => parseXml('<a/><b/>')).toThrow(/a second root/)
    expect(() => parseXml('x<a/>')).toThrow(/text outside/)
    expect(() => parseXml('<a>&nope;</a>')).toThrow(/unknown entity/)
    expect(() => parseXml('')).toThrow(/no root/)
  })
})

describe('GUID bytes', () => {
  it('reads and writes .NET byte order', () => {
    const bytes = guidBytes(KEYS.recording)
    expect(Buffer.from(bytes).toString('base64url')).toBe('LTxLWg8eG0qcLT5PWmt8jQ')
    expect(guidFromBytes(bytes)).toBe(KEYS.recording)
  })
})

describe('tobii.project', () => {
  it('reads the versions and passes the checked one', () => {
    const info = readProjectInfo(projectXml())
    expect(info).toEqual({
      databaseVersion: 6,
      latestBreakingMigration: '8c48eacf-e220-44b2-ad36-44ee016149a2',
      projectType: 'ScreenBased',
      createdInVersion: '26.18.3334',
      lastSavedInVersion: '26.18.3334',
    })
    expect(() => checkProjectVersion(info)).not.toThrow()
    expect(() => checkProjectVersion(readProjectInfo(projectXml({ software: '26.18.9999' })))).not.toThrow()
  })

  it('refuses unchecked versions and other project types, naming them', () => {
    const check = (o: Parameters<typeof projectXml>[0]) => () => checkProjectVersion(readProjectInfo(projectXml(o)))
    expect(check({ database: 7 })).toThrow(/Pro Lab 26\.18\.3334 last saved this project \(database version 7.*reads projects of Pro Lab 26\.18 \(database version 6\)/)
    expect(check({ software: '25.4.100' })).toThrow(/Pro Lab 25\.4\.100 last saved/)
    expect(check({ migration: '00000000-0000-4000-8000-000000000000' })).toThrow(/breaking migration 00000000-0000-4000-8000-000000000000/)
    expect(check({ type: 'Glasses3' })).toThrow(/Pro Lab Glasses3 project/)
    expect(() => readProjectInfo('<Other/>')).toThrow(/not <ProjectInfo>/)
  })
})

describe('.rec recording brief', () => {
  it('reads keys, counts, timing, screen geometry and sensors', () => {
    const brief = readRecordingBrief(recXml())
    expect(brief).toMatchObject({
      key: KEYS.recording,
      participantId: KEYS.participant,
      externalRecordingId: KEYS.external,
      timelineId: KEYS.timeline,
      softwareVersion: '26.18.3334',
      gazeSamples: 8,
      validGazeSamples: 7,
      durationUs: 2666,
      presentationLatencyUs: 10000,
      displayFrequencyHz: 60,
      faulted: false,
      widthPx: 1920,
      heightPx: 1080,
      screenWidthMm: 528,
      screenHeightMm: 296.9997253417969,
      displayArea: { lowerLeft: { x: -264, y: 10.8065, z: 3.93323 }, upperLeft: { x: -264, y: 289.895, z: 105.513 }, upperRight: { x: 264, y: 289.895, z: 105.513 } },
      tracker: { model: 'Tobii Pro Spectrum', frequencyHz: 300, samplingIntervalUs: 3333 },
      clockId: KEYS.clock,
    })
    expect(brief.sensors.map(s => s.logicalName)).toEqual(['Recorder', 'Eyetracker', 'Keyboard'])
    expect(brief.sensors[1]).toMatchObject({ dataPath: 'LTxLWg8eG0qcLT5PWmt8jQ/Eyetracker.data', indexPath: 'LTxLWg8eG0qcLT5PWmt8jQ/Eyetracker.index' })
  })

  it('refuses a decoded sensor on another clock, a missing tracker and mistyped properties', () => {
    expect(() => readRecordingBrief(recXml({ eyetrackerClock: '00000000-0000-4000-8000-000000000001' }))).toThrow(/sensor Eyetracker runs on another clock/)
    expect(() => readRecordingBrief(recXml({ withoutEyetracker: true }))).toThrow(/no Eyetracker sensor/)
    expect(() => readRecordingBrief(recXml({ latencyType: 'String' }))).toThrow(/PresentationLatency is a String, not a Int64/)
    expect(() => readRecordingBrief(recXml({ faulted: 'maybe' }))).toThrow(/RecordingFaulted is maybe/)
  })
})

describe('experiment files', () => {
  it('reads a visual stimulus and its placement', () => {
    expect(readStimulus(stimulusXml())).toEqual({
      key: KEYS.stimulusA,
      name: 'Shelf & aisle',
      type: 'VisualStimulusTransport',
      channel: 'CompositeChannel',
      background: 0xffd3d3d3,
      placement: { mediaId: KEYS.mediaA, stretch: 'FitToScreen', horizontal: 'Center', vertical: 'Center' },
    })
    expect(readStimulus(stimulusXml({ stretch: 'NativeSize' })).placement?.stretch).toBe('NativeSize')
  })

  it('reads an instructions stimulus without placement, never its text', () => {
    const s = readStimulus(stimulusXml({ type: 'InstructionsStimulusTransport', media: false }))
    expect(s.placement).toBeNull()
    expect(JSON.stringify(s)).not.toContain('Text')
  })

  it('refuses an unknown stretch and a start position other than 0', () => {
    expect(() => readStimulus(stimulusXml({ stretch: 'Fill' }))).toThrow(/Stretch> is Fill, not one of FitToScreen, NativeSize/)
    expect(() => readStimulus(stimulusXml({ start: 5 }))).toThrow(/starts at position 5/)
  })

  it('reads a timeline, a participant without its properties, and a media file', () => {
    expect(readTimeline(timelineXml())).toEqual({ key: KEYS.timeline, stimulusKeys: [KEYS.stimulusA, KEYS.stimulusB], contextIds: [KEYS.context] })
    expect(readParticipant(participantXml())).toEqual({ key: KEYS.participant, name: 'P01' })
    expect(readMediaFile(mediaXml())).toEqual({ key: KEYS.mediaA, kind: 'image', fileName: 'shelf_1.png', fileSize: 1234, width: 1920, height: 1080, durationUs: 0 })
    expect(readMediaFile(mediaXml({ type: 'Video' }))).toMatchObject({ kind: 'video', durationUs: 20043000 })
  })

  it('refuses media of another type or not ready', () => {
    expect(() => readMediaFile(mediaXml({ type: 'Audio' }))).toThrow(/type Audio, not Image or Video/)
    expect(() => readMediaFile(mediaXml({ ready: false }))).toThrow(/not ready/)
  })
})
