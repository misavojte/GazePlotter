/**
 * A synthetic Tobii Pro Lab glasses export with snapshot frames, for the
 * Import dialog's Not imported table: four people on one scene video
 * (Scene.mp4), each with Task 1 to 3 marked by IntervalStart and
 * IntervalEnd, and the gaze of Task 2 mapped onto two snapshots, Shelf A and
 * Shelf B. P03's Shelf A and P04's Shelf B start twice, so those frames are
 * not imported and list under the scene they come from. Deterministic, no
 * participant data. Returns the upload files as { name, type, text }.
 */
export function framesFiles() {
  const snapshots = ['Shelf A', 'Shelf B']
  const mapped = name => [`Mapped eye movement type [${name}]`, `Mapped eye movement type index [${name}]`, `Mapped fixation X [${name}]`, `Mapped fixation Y [${name}]`]
  const header = [
    'Recording timestamp',
    'Sensor',
    'Participant name',
    'Recording name',
    'Event',
    'Eye movement type',
    'Eye movement type index',
    'Presented Stimulus name',
    'Recording media name',
    'Fixation point X',
    'Fixation point Y',
    ...snapshots.flatMap(mapped),
  ]
  const row = cells => header.map(name => cells[name] ?? '').join('\t')
  const base = (ts, participant) => ({ 'Recording timestamp': String(ts), 'Participant name': participant, 'Recording name': `R ${participant}`, 'Recording media name': 'Scene.mp4' })
  const event = (ts, participant, name) => row({ ...base(ts, participant), Event: name })
  const gaze = (ts, participant, index, onto) => {
    const cells = { ...base(ts, participant), Sensor: 'Eye Tracker', 'Eye movement type': 'Fixation', 'Eye movement type index': String(index), 'Fixation point X': String(400 + index * 10), 'Fixation point Y': '500' }
    for (const name of onto) {
      cells[`Mapped eye movement type [${name}]`] = 'Fixation'
      cells[`Mapped eye movement type index [${name}]`] = String(index)
      cells[`Mapped fixation X [${name}]`] = String(100 + index)
      cells[`Mapped fixation Y [${name}]`] = '200'
    }
    return row(cells)
  }
  const rows = []
  for (const [p, participant] of ['P01', 'P02', 'P03', 'P04'].entries()) {
    const lines = []
    let t = 1_000_000
    let index = 1
    for (const task of ['Task 1', 'Task 2', 'Task 3']) {
      const onto = task === 'Task 2' ? snapshots : []
      lines.push([t + 5_000, event(t + 5_000, participant, `${task} IntervalStart`)])
      for (const [s, name] of onto.entries()) {
        lines.push([t + 5_000, event(t + 5_000, participant, `${name} IntervalStart`)])
        if (p === 2 + s) lines.push([t + 25_000, event(t + 25_000, participant, `${name} IntervalStart`)])
        lines.push([t + 85_000, event(t + 85_000, participant, `${name} IntervalEnd`)])
      }
      for (let k = 0; k < 10; k++) lines.push([t + k * 10_000, gaze(t + k * 10_000, participant, index + (k >> 1), k > 0 && k < 9 ? onto : [])])
      lines.push([t + 90_000, event(t + 90_000, participant, `${task} IntervalEnd`)])
      index += 5
      t += 100_000
    }
    rows.push(...lines.sort((a, b) => a[0] - b[0]).map(([, line]) => line))
  }
  return [{ name: 'frames-export.tsv', type: 'text/tab-separated-values', text: [header.join('\t'), ...rows].join('\n') }]
}
