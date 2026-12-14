/**
 * A format's question as data: one answer grammar for the app, the command
 * line and the record, and every asking format's question in `QUESTIONS`.
 */
import { describe, expect, test } from 'vitest'
import { answerForms, answerText, answerWords, readAnswer } from '$lib/data/ingest/kernel/question'
import { BEGAZE_EYE, QUESTIONS, TOBII_STIMULI } from '$lib/data/ingest/formats/questions'
import { TOBII_INTERVAL_MARKERS, tobiiConfig } from '$lib/data/ingest/formats/lib/rows/tobiiParsingConfig'
import { tobiiFormat } from '$lib/data/ingest/formats/tobii'
import { FORMAT_REGISTRY } from '$lib/data/ingest/formats/registry'

describe('an answer', () => {
  test('is a choice word, then its free-text parts after a space, separated by ;', () => {
    expect(readAnswer(BEGAZE_EYE, 'right')).toEqual({ word: 'right', params: [] })
    expect(readAnswer(TOBII_STIMULI, ' web ')).toEqual({ word: 'web', params: [] })
  })

  test('is refused when the word or the number of parts is not a choice', () => {
    for (const text of ['', 'both', 'Right', 'right x', 'media x'])
      expect(readAnswer(text.startsWith('m') ? TOBII_STIMULI : BEGAZE_EYE, text), text).toBeNull()
    // The 1.x choices are no live answers.
    for (const text of ['intervals', 'markers _start;_end']) expect(readAnswer(TOBII_STIMULI, text), text).toBeNull()
  })

  test('is written back as read', () => {
    for (const text of ['media', 'web'])
      expect(answerText(readAnswer(TOBII_STIMULI, text)!)).toBe(text)
  })

  test('forms and words name every choice', () => {
    expect(answerForms(TOBII_STIMULI)).toEqual(['media', 'web'])
    expect(answerWords(BEGAZE_EYE)).toBe('left or right')
  })
})

describe('the Tobii stimuli answer', () => {
  // Each choice, with the parser config it names: the format's interval markers bound frame lanes in both.
  test.each([
    ['media', { web: false, markers: TOBII_INTERVAL_MARKERS }],
    ['web', { web: true, markers: TOBII_INTERVAL_MARKERS }],
  ])('%s', (text, config) => {
    expect(tobiiConfig(readAnswer(TOBII_STIMULI, text))).toEqual(config)
  })

  test('no answer (no Event column) is media parsing', () => {
    expect(tobiiConfig(null)).toEqual({ web: false, markers: TOBII_INTERVAL_MARKERS })
  })

  test('the parser bounds frames by the markers the format declares', () => {
    expect(tobiiFormat.intervalMarkers).toBe(TOBII_INTERVAL_MARKERS)
  })
})

test('QUESTIONS holds every question a format asks, once', () => {
  const asked = FORMAT_REGISTRY.stream.flatMap(f => (f.ask ? [f.ask.question] : []))
  expect(asked).toEqual([...QUESTIONS])
  expect(new Set(QUESTIONS.map(q => q.id)).size).toBe(QUESTIONS.length)
})
