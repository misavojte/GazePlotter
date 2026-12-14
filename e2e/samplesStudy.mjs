/**
 * A synthetic study with gaze samples, for the Fixations views: a Tobii Pro
 * Lab TSV export with the per-eye sample columns (six recordings at 300 Hz,
 * three at 60 Hz, the file's own fixations, blinks, one recording that loses
 * the eyes often), and a gaze CSV of two more people with fixations only.
 * Two stimuli, Shelf then Map, four seconds each. Deterministic: same files
 * every run. Returns the upload files as { name, type, text }.
 */
export function samplesFiles() {
  let seed = 11
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)

  const W = 1920
  const H = 1080
  const MM = 0.25
  const STIMULI = ['Shelf', 'Map']
  const SECTION_US = 4_000_000

  const header = [
    'Recording timestamp',
    'Sensor',
    'Participant name',
    'Recording name',
    'Eye movement type',
    'Eye movement type index',
    'Presented Stimulus name',
    'Fixation point X',
    'Fixation point Y',
    'Gaze point X',
    'Gaze point Y',
    'Recording resolution width [px]',
    'Recording resolution height [px]',
  ]
  for (const side of ['left', 'right']) {
    header.push(`Gaze point ${side} X [DACS px]`, `Gaze point ${side} Y [DACS px]`, `Validity ${side}`, `Pupil diameter ${side} [mm]`)
    for (const axis of ['X', 'Y', 'Z']) header.push(`Eye position ${side} ${axis} [DACS mm]`)
    for (const axis of ['X', 'Y']) header.push(`Gaze point ${side} ${axis} [DACS mm]`)
  }
  const at = Object.fromEntries(header.map((name, i) => [name, i]))

  const lines = [header.join('\t')]
  const people = [
    ...Array.from({ length: 6 }, (_, i) => ({ name: `P${String(i + 1).padStart(2, '0')}`, hz: 300, lossy: i === 2 })),
    ...Array.from({ length: 3 }, (_, i) => ({ name: `P${String(i + 7).padStart(2, '0')}`, hz: 60, lossy: false })),
  ]
  for (const person of people) {
    const step = 1e6 / person.hz
    let t = 1_000_000
    let index = 0
    for (const stimulus of STIMULI) {
      const end = t + SECTION_US
      let x = W * (0.2 + 0.6 * rand())
      let y = H * (0.2 + 0.6 * rand())
      while (t < end) {
        // A fixation of 180 to 420 ms, then a saccade of 30 to 50 ms to the next point.
        const fixEnd = Math.min(end, t + 180_000 + 240_000 * rand())
        const blink = rand() < (person.lossy ? 0.6 : 0.08)
        index++
        for (; t < fixEnd; t += step) {
          const lost = blink && fixEnd - t < 150_000
          lines.push(row(person, t, stimulus, lost ? 'EyesNotFound' : 'Fixation', index, x, y, x + (rand() - 0.5) * 6, y + (rand() - 0.5) * 6, !lost))
        }
        const nx = W * (0.1 + 0.8 * rand())
        const ny = H * (0.1 + 0.8 * rand())
        const sacEnd = Math.min(end, t + 30_000 + 20_000 * rand())
        const sacStart = t
        for (; t < sacEnd; t += step) {
          const f = (t - sacStart) / (sacEnd - sacStart)
          lines.push(row(person, t, stimulus, 'Saccade', index, null, null, x + (nx - x) * f, y + (ny - y) * f, true))
        }
        x = nx
        y = ny
      }
    }
  }

  function row(person, t, stimulus, type, index, fx, fy, gx, gy, valid) {
    const cells = new Array(header.length).fill('')
    const set = (name, value) => (cells[at[name]] = String(value))
    set('Recording timestamp', Math.round(t))
    set('Sensor', 'Eye Tracker')
    set('Participant name', person.name)
    set('Recording name', `Recording ${person.name}`)
    set('Eye movement type', type)
    set('Eye movement type index', index)
    set('Presented Stimulus name', stimulus)
    if (fx !== null) {
      set('Fixation point X', Math.round(fx))
      set('Fixation point Y', Math.round(fy))
    }
    set('Recording resolution width [px]', W)
    set('Recording resolution height [px]', H)
    for (const [side, dx, ex] of [['left', 0, 210], ['right', 8, 270]]) {
      set(`Validity ${side}`, valid ? 'Valid' : 'Invalid')
      if (!valid) continue
      const px = gx + dx
      set(`Gaze point ${side} X [DACS px]`, px.toFixed(1))
      set(`Gaze point ${side} Y [DACS px]`, gy.toFixed(1))
      set(`Pupil diameter ${side} [mm]`, '3.4')
      set(`Eye position ${side} X [DACS mm]`, ex)
      set(`Eye position ${side} Y [DACS mm]`, 140)
      set(`Eye position ${side} Z [DACS mm]`, 640)
      set(`Gaze point ${side} X [DACS mm]`, (px * MM).toFixed(3))
      set(`Gaze point ${side} Y [DACS mm]`, (gy * MM).toFixed(3))
    }
    return cells.join('\t')
  }

  const gaze = ['Time,AOI,Participant,Stimulus,x,y']
  for (const person of ['P10', 'P11']) {
    for (const stimulus of STIMULI) {
      for (let t = 0; t < 4000; t += 250) gaze.push(`${t},${t % 500 === 0 ? 'Left' : 'Right'},${person},${stimulus},${Math.round(rand() * W)},${Math.round(rand() * H)}`)
    }
  }

  return [
    { name: 'fixations-samples.tsv', type: 'text/tab-separated-values', text: lines.join('\n') },
    { name: 'fixations-gaze.csv', type: 'text/csv', text: gaze.join('\n') },
  ]
}
