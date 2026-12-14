/**
 * The twin rule (board Q1): names that are one name (`nameKey`) written
 * apart join when no counterpart was recorded by both, and stay apart under
 * a free name when one was. It runs at import (participants, stimuli and the
 * file's AOI names) and when an older file opens; each join and rename is
 * one line of the report, never a toast. The manual Join keeps refusing.
 */
import { describe, expect, it } from 'vitest'
import { ingest } from '$lib/data/ingest/ingest'
import { IngestJob } from '$lib/data/ingest/kernel/job'
import { FORMAT_REGISTRY } from '$lib/data/ingest/formats/registry'
import { blobSource } from '$lib/data/ingest/kernel/source'
import { processJsonFileWithGrid } from '$lib/data/ingest/workspace/parser'
import type { DataType } from '$lib/data/types'
import type { PartTable } from '$lib/data/parts/table'

const csv = (rows: readonly string[]) => new File([['Time,Participant,Stimulus,AOI', ...rows].join('\n')], 'rec.csv')

const names = (table: PartTable) => Array.from(table.order, id => table.itemName[id])

async function imported(rows: readonly string[]): Promise<{ data: DataType; warnings: string[] }> {
  const { engine, warnings } = await ingest([csv(rows)])
  const data = engine.toDataType()
  if (!data) throw new Error('no data')
  return { data, warnings }
}

describe('at import', () => {
  it('joins participants written apart who never recorded one stimulus together', async () => {
    const { data, warnings } = await imported(['0,P01,Shelf,A', '0,p01,Desk,A'])
    expect(names(data.participants)).toEqual(['P01'])
    expect(warnings).toContain('Joined p01 into P01')
  })

  it('keeps participants apart under a free name when both recorded one stimulus', async () => {
    const { data, warnings } = await imported(['0,P01,Shelf,A', '0,p01,Shelf,A', '0,p01,Desk,A'])
    expect(names(data.participants).sort()).toEqual(['P01', 'p01 (2)'])
    expect(warnings).toContain('p01 and P01 both recorded Shelf, kept apart as p01 (2)')
  })

  it('joins disjoint stimuli and keeps overlapping ones apart', async () => {
    const disjoint = await imported(['0,P1,Shelf,A', '0,P2,shelf ,A'])
    expect(names(disjoint.data.stimuli)).toEqual(['Shelf'])
    expect(disjoint.warnings).toContain('Joined shelf into Shelf')
    const overlapping = await imported(['0,P1,Shelf,A', '0,P1,shelf,A'])
    expect(names(overlapping.data.stimuli).sort()).toEqual(['Shelf', 'shelf (2)'])
    expect(overlapping.warnings).toContain('shelf and Shelf were both seen by P1, kept apart as shelf (2)')
  })

  it('lists every collision at once', async () => {
    const { warnings } = await imported(['0,P01,Shelf,A', '0,p01,Shelf,A', '0,P02,Desk,A', '0,p02,Desk,A', '0,P03,Desk,A', '0,p03,Shelf,A'])
    expect(warnings.filter(w => w.includes('kept apart') || w.startsWith('Joined'))).toEqual([
      'p01 and P01 both recorded Shelf, kept apart as p01 (2)',
      'p02 and P02 both recorded Desk, kept apart as p02 (2)',
      'Joined p03 into P03',
    ])
  })

  it('applies the rule to the AOI names of the file', async () => {
    const disjoint = await imported(['0,P1,Shelf,Face', '0,P1,Desk,face'])
    expect(disjoint.data.aois.list.map(e => e.name)).toEqual(['Face'])
    expect(disjoint.warnings).toContain('Joined face into Face')
    const overlapping = await imported(['0,P1,Shelf,Face', '1,P1,Shelf,face'])
    expect(overlapping.data.aois.list.map(e => e.name).sort()).toEqual(['Face', 'face (2)'])
    expect(overlapping.warnings).toContain('face and Face are both on Shelf, kept apart as face (2)')
  })

  it('says the lines in the report only, never as toasts', async () => {
    const job = new IngestJob(['rec.csv'], FORMAT_REGISTRY, { prompt: async () => '', reportBytes: () => {}, skipBytes: () => {} })
    const result = await job.add(blobSource('rec.csv', csv(['0,P01,Shelf,A', '0,p01,Shelf,A'])))
    if (result?.kind !== 'dataset') throw new Error('no dataset')
    expect(result.report).toEqual(['p01 and P01 both recorded Shelf, kept apart as p01 (2)'])
    expect(result.warnings ?? []).not.toContain('p01 and P01 both recorded Shelf, kept apart as p01 (2)')
  })
})

describe('opening a version 6 file', () => {
  // Two participant rows written apart; `segments[stimulus][participant]`.
  const WRITTEN_APART = [['P01', 'P01'], ['p01', 'p01'], ['P02', 'P02']]
  const v6 = (segments: unknown, participants: unknown = WRITTEN_APART) =>
    JSON.stringify({
      version: 6,
      data: {
        stimuli: { data: [['Shelf', 'Shelf'], ['Desk', 'Desk']], orderVector: [0, 1] },
        participants: { data: participants, orderVector: [0, 1, 2] },
        participantsSelections: [],
        categories: { data: [['Fixation', 'Fixation', '#000000']], orderVector: [0] },
        noAoiTreatment: { color: '#cbd5e1', displayedName: 'No AOI' },
        isOrdinalOnly: false,
        metricInstances: [],
        aois: { data: [[], []], orderVector: [[], []] },
        segments,
      },
      gridItems: [],
      fileMetadata: {
        status: 'success',
        fileNames: ['rec.csv'],
        fileSizes: [1],
        parseSettings: { type: 'csv', userInputSetting: '', rowDelimiter: '\n', columnDelimiter: ',', encoding: 'utf-8' },
        parseDate: '2026-01-01T00:00:00.000Z',
        parseDuration: 1,
        gazePlotterVersion: '1.11.0',
        clientUserAgent: 'test',
      },
    })
  const row = [[0, 100, 0]]

  it('joins disjoint twins and notes it in the file report', () => {
    const opened = processJsonFileWithGrid(v6([[row, [], row], [[], row, []]]))
    expect(names(opened.data.participants)).toEqual(['P01', 'P02'])
    expect(opened.reads.map(read => read.status === 'success' && read.warnings)).toEqual([['Joined p01 into P01']])
    expect(opened.warnings ?? []).not.toContain('Joined p01 into P01')
  })

  it('keeps overlapping twins apart under a free name, and opens', () => {
    const opened = processJsonFileWithGrid(v6([[row, row, row], [[], [], []]]))
    expect(names(opened.data.participants)).toEqual(['P01', 'p01 (2)', 'P02'])
    expect(opened.reads.map(read => read.status === 'success' && read.warnings)).toEqual([['p01 and P01 both recorded Shelf, kept apart as p01 (2)']])
  })

  // Two rows shown under one name, as version 6 showed them as one participant.
  const SHOWN_ALIKE = [['A1', 'Anna'], ['A2', 'Anna'], ['P02', 'P02']]

  it('joins rows shown alike when they never recorded one stimulus together', () => {
    const opened = processJsonFileWithGrid(v6([[row, [], row], [[], row, []]], SHOWN_ALIKE))
    expect(names(opened.data.participants)).toEqual(['Anna', 'P02'])
    expect(opened.reads.flatMap(read => (read.status === 'success' && read.warnings) || [])).toEqual([])
  })

  it('keeps rows shown alike apart under a free name when both recorded one stimulus, and opens', () => {
    const opened = processJsonFileWithGrid(v6([[row, row, row], [[], [], []]], SHOWN_ALIKE))
    expect(names(opened.data.participants)).toEqual(['Anna', 'Anna (2)', 'P02'])
    expect(opened.reads.map(read => read.status === 'success' && read.warnings)).toEqual([['Anna and Anna both recorded Shelf, kept apart as Anna (2)']])
  })

  it('joins rows shown alike that the merge log joined', () => {
    const json = JSON.parse(v6([[row, [], row], [[], row, []]], SHOWN_ALIKE))
    json.data.merges = [{ op: 'merge', axis: 'participant', representativeId: 0, members: [{ id: 1 }] }]
    const opened = processJsonFileWithGrid(JSON.stringify(json))
    expect(names(opened.data.participants)).toEqual(['Anna', 'P02'])
  })
})
