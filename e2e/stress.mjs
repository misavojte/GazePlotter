/** The stimulus whose AOIs overlap: one fixation in two AOIs. */
export const OVERLAPPING = 'S3'

/**
 * A study at the scale where layouts break: 45 people with long names,
 * four stimuli (one with a long name, one person missing on some), 30
 * AOIs (on S3, AOI 1 and AOI 2 share every AOI 1 fixation), and 131 event
 * channels (suffix pairs, IntervalStart/End pairs, a pair with errors, long
 * names, and Task: an interval with its own duration, met two or three times
 * in a trial). Deterministic: same files every run.
 * Returns the two upload files as { name, text }.
 */
export function stressFiles() {
  let seed = 7
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)

  const people = Array.from({ length: 45 }, (_, i) => `Recording ${i + 1} Participant ${i + 1}`)
  const stimuli = ['scenevideo.mp4', 'Cartography visible map with a long stimulus name final version.png', 'S3', 'Remote sensing.jpg']
  const aois = Array.from({ length: 30 }, (_, i) => (i % 7 === 3 ? `Area of interest with a long name ${i + 1}` : `AOI ${i + 1}`))
  const extent = 30000

  const gaze = ['Time,AOI,Participant,Stimulus,x,y']
  people.forEach((person, p) => {
    stimuli.forEach((stimulus, s) => {
      if ((p + s) % 11 === 5) return // not recorded on this stimulus
      const length = extent * (0.6 + 0.4 * rand())
      let aoi = aois[Math.floor(rand() * aois.length)]
      for (let t = 0; t < length; t += 100) {
        if (rand() < 0.15) aoi = rand() < 0.1 ? '' : aois[Math.floor(rand() * aois.length)]
        const hit = stimulus === OVERLAPPING && aoi === 'AOI 1' ? 'AOI 1|AOI 2' : aoi
        gaze.push(`${t},${hit},${person},${stimulus},${Math.round(rand() * 1920)},${Math.round(rand() * 1080)}`)
      }
    })
  })

  const channels = []
  for (let g = 1; g <= 20; g++) for (const l of ['a', 'b', 'c']) channels.push([`${String(g).padStart(2, '0')}-${l}-0`, `${String(g).padStart(2, '0')}-${l}-1`])
  for (let g = 1; g <= 4; g++) channels.push([`${String(g).padStart(2, '0')}-walk IntervalStart`, `${String(g).padStart(2, '0')}-walk IntervalEnd`])
  channels.push(['Cartography visible', 'Remote sensing visible'])

  const events = ['stimulus,participant,eventName,start,duration']
  channels.forEach(([start, end], c) => {
    people.forEach((person, p) => {
      if ((p * 7 + c) % 5 === 0) return // some people never have it
      const stimulus = stimuli[c % 3 === 0 ? 0 : c % stimuli.length]
      const count = 1 + Math.floor(rand() * 3)
      let t = 500 + rand() * 2000
      for (let k = 0; k < count; k++) {
        events.push(`${stimulus},${person},${start},${Math.round(t)},0`)
        if (c === 7 && k === 0) events.push(`${stimulus},${person},${start},${Math.round(t + 50)},0`) // starts again before it ends
        t += 300 + rand() * 4000
        events.push(`${stimulus},${person},${end},${Math.round(t)},0`)
        t += 200 + rand() * 2000
      }
    })
  })

  // Task lasts, and recurs: two or three times in most trials.
  people.forEach((person, p) => {
    stimuli.forEach(stimulus => {
      if ((p + 3) % 9 === 0) return // some people never have it
      let t = 1000 + rand() * 2000
      for (let k = 0; k < 2 + (p % 2); k++) {
        const duration = Math.round(1500 + rand() * 3000)
        events.push(`${stimulus},${person},Task,${Math.round(t)},${duration}`)
        t += duration + 500 + rand() * 3000
      }
    })
  })

  return [
    { name: 'stress-gaze.csv', text: gaze.join('\n') },
    { name: 'stress-events.csv', text: events.join('\n') },
  ]
}

/**
 * A table about the stress study's participants, as a spreadsheet writes
 * it: 8 columns, the names first. Group has two values, School five long
 * ones, Age one that is not a number (5 let), Score -99 three times,
 * Education a long column name, Note a different text for everyone, and
 * Session differs within the one person with two rows. Participant 7 is
 * called P07, Guest is nobody, and the last two participants have no row.
 * Its values come from the row alone, so `stressFiles` stays as it is.
 */
export function stressTable() {
  const schools = ['Gymnasium and secondary school of art, North campus', 'Primary school with a nursery at the river', 'Technical college', 'School of applied cartography and geoinformatics', 'None of these']
  const levels = ['Primary', 'Secondary', 'University']
  const subjects = ['glasses', 'left-handed', 'calibrated twice', 'late start', 'tired', 'map reader', 'no map experience', 'moved during the task', 'asked about the legend']
  const rows = Array.from({ length: 43 }, (_, i) => {
    const n = i + 1
    const age = n === 5 ? '5 let' : 19 + ((n * 7) % 23)
    const score = [12, 24, 36].includes(n) ? -99 : 40 + ((n * 37) % 59)
    return [n === 7 ? 'P07' : `Recording ${n} Participant ${n}`, n % 3 === 0 ? 'Control' : 'Dyslexia', schools[(n * 3) % 5], age, score, n % 9 === 0 ? '' : levels[(n * 5) % 3], `${subjects[n % 9]}, seat ${n}`, 1]
  })
  rows.splice(4, 0, [...rows[3].slice(0, -1), 2])
  rows.push(['Guest', 'Control', schools[2], 30, 71, 'Secondary', 'came with a friend', 1])
  const head = ['Participant', 'Group', 'School', 'Age', 'Score', 'Highest completed level of education at the time of recording', 'Note', 'Session']
  return { name: 'stress-participants.csv', text: [head, ...rows].map(cells => cells.map(cell => (String(cell).includes(',') ? `"${cell}"` : cell)).join(',')).join('\n') }
}
