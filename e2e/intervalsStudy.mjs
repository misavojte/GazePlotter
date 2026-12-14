/**
 * A synthetic study with events, for a plot's Time range section. Four
 * stimuli, 30 people:
 * - "Screen Recording 1": 12 nested lasting events (Block 1 holding Task 1
 *   to 5, Block 2 holding Task 6 to 10); P19 has no Task 5, P07's Block 1
 *   ends before its Task 5 does, P02 meets Task 3 twice. A Response, an
 *   instant, at the end of every task.
 * - "Trials": 60 trials as lasting events, one after another.
 * - "Scene video": a glasses recording with snapshot events, some with
 *   long names, met once or twice.
 * - "Calibration": gaze only, no events.
 * Lasting events come with their own durations. Deterministic: same
 * files every run. Returns the upload files as { name, type, text }.
 */
export function intervalsFiles() {
  let seed = 5
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  const people = Array.from({ length: 30 }, (_, i) => `P${String(i + 1).padStart(2, '0')}`)
  const SCREEN = 'Screen Recording 1'
  const TRIALS = 'Trials'
  const SCENE = 'Scene video'
  const CALIBRATION = 'Calibration'
  const extent = { [SCREEN]: 24000, [TRIALS]: 30000, [SCENE]: 20000, [CALIBRATION]: 3000 }
  const aois = ['Instructions', 'Answer', 'Image', 'Menu']

  const gaze = ['Time,AOI,Participant,Stimulus,x,y']
  for (const person of people)
    for (const stimulus of [SCREEN, TRIALS, SCENE, CALIBRATION]) {
      let aoi = aois[0]
      for (let t = 0; t < extent[stimulus]; t += 100) {
        if (rand() < 0.2) aoi = rand() < 0.1 ? '' : aois[Math.floor(rand() * aois.length)]
        gaze.push(`${t},${aoi},${person},${stimulus},${Math.round(rand() * 1920)},${Math.round(rand() * 1080)}`)
      }
    }

  const events = ['stimulus,participant,eventName,start,duration']
  people.forEach((person, p) => {
    const jitter = () => Math.round(rand() * 200)
    events.push(`${SCREEN},${person},Block 1,1000,${p === 6 ? 8000 : 10000}`)
    events.push(`${SCREEN},${person},Block 2,12000,10000`)
    for (let k = 1; k <= 10; k++) {
      if (k === 5 && p === 18) continue
      const onset = (k <= 5 ? 1000 : 12000) + 2000 * ((k - 1) % 5) + jitter()
      events.push(`${SCREEN},${person},Task ${k},${onset},1500`)
      events.push(`${SCREEN},${person},Response,${onset + 1500},0`)
      if (k === 3 && p === 1) events.push(`${SCREEN},${person},Task ${k},${onset + 1600},300`)
    }
    for (let i = 0; i < 60; i++) events.push(`${TRIALS},${person},Trial ${String(i + 1).padStart(2, '0')},${i * 500},400`)
    const snapshots = ['Shelf A', 'Shelf B', 'Checkout counter with the promotional display on the left', 'Price tag']
    let t = 500
    snapshots.forEach((name, s) => {
      if ((p + s) % 7 === 3) return // not looked at by everyone
      for (let k = 0; k < 1 + ((p + s) % 2); k++) {
        const duration = Math.round(800 + rand() * 1500)
        events.push(`${SCENE},${person},${name},${Math.round(t)},${duration}`)
        t += duration + 300 + rand() * 800
      }
    })
  })

  return [
    { name: 'intervals-gaze.csv', type: 'text/csv', text: gaze.join('\n') },
    { name: 'intervals-events.csv', type: 'text/csv', text: events.join('\n') },
  ]
}
