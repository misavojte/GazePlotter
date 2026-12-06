/**
 * Three properties of the merge log beyond `unmerge(merge(x)) === x`:
 * an entry can be un-merged wherever it stands in the log, what was renamed
 * after a merge survives save and load, and a stimulus selection follows a
 * merged stimulus to the one it was merged into.
 */
import { describe, it, expect } from 'vitest'
import { makeDataType, nestedSegments } from './helpers/dataTypeFixtures'
import { foldMerges, recordedEntry, unfoldMerges, unmergeEntry } from '../src/lib/data/merge/applyMerges'
import { mergeParticipants } from '../src/lib/data/merge/mergeParticipants'
import { mergeStimuli } from '../src/lib/data/merge/mergeStimuli'
import type { DataType } from '../src/lib/data/types'

// Three stimuli, three participants, each participant on a stimulus of their
// own; the AOI a fixation is on has raw id 0 in its stimulus's dictionary.
const study = (): DataType => {
  const data = makeDataType([0, 1, 2].map(s => [0, 1, 2].map(p => (p === s ? [[0, 100, 0, 0], [100, 200, 0, 0]] : []))))
  data.aois.data = [[['A', 'A', '#f00']], [['A', 'A', '#f00'], ['B', 'B', '#0f0']], [['C', 'C', '#00f']]]
  data.aois.orderVector = [[0], [0, 1], [0]]
  return data
}
// Segments by their content: a merge moves index ranges, so where a cell lies in the buffer is no part of it.
const parts = (d: DataType) => ({
  segments: nestedSegments(d),
  aois: d.aois.data,
  aoiOrder: d.aois.orderVector,
  stimuli: [d.stimuli.data, d.stimuli.orderVector],
  participants: [d.participants.data, d.participants.orderVector],
})

describe('merge log', () => {
  it('un-merges an entry that later merges were made on top of', () => {
    // S1 takes S2 (and its AOI C); then P0 takes P2, whose recording now lies in S1.
    const stimuli = mergeStimuli(study(), 1, [2], 1)
    const both = mergeParticipants(stimuli, 0, [2], 2)
    const stimulusEntry = both.merges!.find(e => e.axis === 'stimulus')!
    const after = unmergeEntry(both, stimulusEntry)
    // The same as never having merged the stimuli: only the participants are merged.
    expect(after.merges!.map(e => e.axis)).toEqual(['participant'])
    expect(parts(after)).toEqual(parts(mergeParticipants(study(), 0, [2], 2)))
    // And from there the rest unwinds to the recordings.
    expect(parts(unfoldMerges(after))).toEqual(parts(study()))
    // The other order, and the entry given as the command bus gives it: a copy.
    const other = mergeStimuli(mergeParticipants(study(), 0, [2], 1), 1, [2], 2)
    const copy = { ...other.merges!.find(e => e.axis === 'participant')!, members: [] }
    expect(parts(unmergeEntry(other, copy))).toEqual(parts(mergeStimuli(study(), 1, [2], 2)))
    // An entry the log does not hold changes nothing.
    expect(unmergeEntry(both, { ...stimulusEntry, at: 99 })).toBe(both)
  })

  it('keeps what was renamed after a merge through save and load', () => {
    // S0 takes S1: A is one AOI with S0's own A, B is brought along.
    const merged = mergeStimuli(study(), 0, [1], 1)
    expect(merged.aois.data[0].map(row => row[1])).toEqual(['A', 'B'])
    merged.aois.data[0][0][1] = 'Face' // the one they share
    merged.aois.data[0][1] = ['B', 'Hands', '#123456'] // the one S1 brought
    merged.aois.orderVector[0] = [1, 0] // and shown first
    const file = unfoldMerges(merged)
    const reloaded = foldMerges(file)
    expect(reloaded.aois.data[0]).toEqual(merged.aois.data[0])
    expect(reloaded.aois.orderVector[0]).toEqual([1, 0])
    expect(nestedSegments(reloaded)).toEqual(nestedSegments(merged))
    expect(parts(foldMerges(unfoldMerges(reloaded)))).toEqual(parts(reloaded))
    // The file holds the member as it was recorded; the log holds what its row is called now.
    expect(file.aois.data[1]).toEqual(study().aois.data[1])
    expect(file.merges![0].members[0].aoiRowsAfter).toEqual([['B', 'Hands', '#123456']])
    // Un-merged, each stimulus has its own AOIs again, none made one with another.
    const apart = unmergeEntry(merged, merged.merges![0])
    expect(apart.aois.data[1]).toEqual(study().aois.data[1])
    expect(nestedSegments(apart)).toEqual(nestedSegments(study()))
    // Nothing renamed: the file holds the recordings as they were.
    expect(parts(unfoldMerges(mergeStimuli(study(), 0, [1], 1)))).toEqual(parts(study()))
    // A log from before the rows were written, or one that does not fit, is re-folded by name as it always was.
    const older = { ...file, merges: file.merges!.map(e => ({ ...e, members: e.members.map(({ aoiRowsAfter, channelRowsAfter, ...m }) => m) })) }
    expect(foldMerges(older).aois.data[0].map(row => row[1])).toEqual(['Face', 'A', 'B'])
    // Two members: each one's rows are its own.
    const three = mergeStimuli(study(), 0, [1, 2], 1)
    three.aois.data[0][2][1] = 'Sea' // C, which S2 brought
    const threeFile = unfoldMerges(three)
    expect(threeFile.merges![0].members.map(m => m.aoiRowsAfter)).toEqual([[['B', 'B', '#0f0']], [['C', 'Sea', '#00f']]])
    expect(parts(foldMerges(threeFile))).toEqual(parts(three))
  })

  it('remakes a merge as it was: for an undone un-merge, and for a group a dialog left unchanged', () => {
    const merged = mergeStimuli(study(), 0, [1], 1)
    merged.aois.data[0][0][1] = 'Face'
    merged.aois.data[0][1] = ['B', 'Hands', '#123456']
    merged.aois.orderVector[0] = [1, 0]
    const record = recordedEntry(merged, merged.merges![0])!
    const apart = unmergeEntry(merged, merged.merges![0])
    // Matched by name anew, the renamed rows would come apart: Face, A, B.
    expect(mergeStimuli(apart, 0, [1], 2).aois.data[0].map(row => row[1])).toEqual(['Face', 'A', 'B'])
    // Remade from the record, the merged stimulus is what it was.
    const again = mergeStimuli(apart, 0, [1], 2, record)
    expect(again.aois.data[0]).toEqual(merged.aois.data[0])
    expect(again.aois.orderVector[0]).toEqual([1, 0])
    expect(nestedSegments(again)).toEqual(nestedSegments(merged))
    // A record that does not fit the dictionaries any more is not used.
    const changed = { ...apart, aois: { ...apart.aois, data: apart.aois.data.map((rows, i) => (i === 0 ? [...rows, ['N', 'N', '#000']] : rows)) } }
    expect(mergeStimuli(changed, 0, [1], 2, record).aois.data[0].map(row => row[1])).toEqual(['Face', 'N', 'A', 'B'])
    expect(recordedEntry(merged, { ...merged.merges![0], at: 99 })).toBeUndefined()
  })

  it('un-merges exactly also where a member has two AOIs of one name', () => {
    // S1's two AOIs are both called A (as S0's own is), and its fixations are on one or the other.
    const twins = (): DataType => {
      const data = makeDataType([
        [[[0, 100, 0, 0]], []],
        [[], [[0, 100, 0, 0], [100, 200, 0, 1], [200, 300, 0, 0, 1]]],
      ])
      data.aois.data = [[['A', 'A', '#f00']], [['A', 'A', '#f00'], ['B', 'A', '#0f0']]]
      data.aois.orderVector = [[0], [0, 1]]
      return data
    }
    const merged = mergeStimuli(twins(), 0, [1], 1)
    // Each of the member's rows has a row of its own; rows of one name are one AOI wherever they are read.
    expect(merged.merges![0].members[0].aoiDictRemap).toEqual({ remap: [0, 1], repCountBefore: 1 })
    expect(merged.aois.data[0].map(row => row[1])).toEqual(['A', 'A'])
    expect(parts(unmergeEntry(merged, merged.merges![0]))).toEqual(parts(twins()))
    expect(parts(unfoldMerges(merged))).toEqual(parts(twins()))
    expect(parts(foldMerges(unfoldMerges(merged)))).toEqual(parts(merged))
  })

  it('lets a stimulus selection follow a merged stimulus, and gives it back on un-merge', () => {
    const data = study()
    data.stimuliSelections = [
      { id: 1, name: 'Late', memberIds: [1, 2] },
      { id: 2, name: 'First', memberIds: [0] },
    ]
    const merged = mergeStimuli(data, 0, [1], 1)
    expect(merged.stimuliSelections).toEqual([
      { id: 1, name: 'Late', memberIds: [0, 2] },
      { id: 2, name: 'First', memberIds: [0] },
    ])
    expect(merged.merges![0].stimuliSelectionsBefore).toEqual([{ id: 1, memberIds: [1, 2] }])
    expect(unmergeEntry(merged, merged.merges![0]).stimuliSelections).toEqual(data.stimuliSelections)
    // Saved and loaded, the selection is the same again.
    expect(foldMerges(unfoldMerges(merged)).stimuliSelections).toEqual(merged.stimuliSelections)

    // What is done to a selection after the merge is kept: by save and load, and by an un-merge.
    const edited = { ...merged, stimuliSelections: [{ id: 1, name: 'Late', memberIds: [0] }, { id: 2, name: 'First', memberIds: [0, 2] }] }
    expect(unfoldMerges(edited).stimuliSelections).toEqual(edited.stimuliSelections)
    expect(foldMerges(unfoldMerges(edited)).stimuliSelections).toEqual(edited.stimuliSelections)
    // Un-merged, `Late` (S2 was taken out of it since) gets S1 back in place of S0; `First` had S0 before and keeps what was added.
    expect(unmergeEntry(edited, edited.merges![0]).stimuliSelections).toEqual([
      { id: 1, name: 'Late', memberIds: [1] },
      { id: 2, name: 'First', memberIds: [0, 2] },
    ])
    // A selection the representative was since taken out of is left alone, and so is a new one under an old id.
    const gone = { ...merged, stimuliSelections: [{ id: 1, name: 'New', memberIds: [2] }] }
    expect(unmergeEntry(gone, gone.merges![0]).stimuliSelections).toEqual(gone.stimuliSelections)
    expect(foldMerges(unfoldMerges(gone)).stimuliSelections).toEqual(gone.stimuliSelections)
    // After a load the merge still knows which selections it changed.
    const reloaded = foldMerges(unfoldMerges(merged))
    expect(unmergeEntry(reloaded, reloaded.merges![0]).stimuliSelections).toEqual(data.stimuliSelections)

    // Participants, the same rule.
    const people = study()
    people.participantsSelections = [{ id: 1, name: 'Pair', participantsIds: [1, 2] }]
    const joined = mergeParticipants(people, 0, [1], 1)
    expect(joined.participantsSelections).toEqual([{ id: 1, name: 'Pair', participantsIds: [0, 2] }])
    const grown = { ...joined, participantsSelections: [{ id: 1, name: 'Pair', participantsIds: [0] }] }
    expect(foldMerges(unfoldMerges(grown)).participantsSelections).toEqual(grown.participantsSelections)
    expect(unmergeEntry(grown, grown.merges![0]).participantsSelections).toEqual([{ id: 1, name: 'Pair', participantsIds: [1] }])
    expect(unmergeEntry(joined, joined.merges![0]).participantsSelections).toEqual(people.participantsSelections)
  })
})
