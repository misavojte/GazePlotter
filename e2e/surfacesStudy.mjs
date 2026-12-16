/**
 * A synthetic study measured on several surfaces, for the checks of the
 * Stimuli library: a gaze CSV of 14 people on 10 maps shown on screens (its
 * format states no screen), and a Tobii glasses export of 4 people whose
 * gaze was mapped onto 3 real pictures. Deterministic, no participant data.
 */
export const SURFACE_MAPS = ['Choropleth population', 'Heat map noise', 'Topographic 1 to 25 000', 'Isoline rainfall', 'Dot map farms', 'Bivariate income', 'Tourist map Olomouc', 'Cartogram votes', 'Tablet route', 'Tablet weather']
export const REAL_PICTURES = ['Printed atlas', 'Wall map', 'Information board']

export function surfacesStudy() {
  let seed = 7
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  // Rather towards the middle, as people look.
  const about = (middle, spread) => middle + (rand() + rand() + rand() - 1.5) * spread

  const csv = ['From,To,Participant,Stimulus,AOI,x,y']
  SURFACE_MAPS.forEach((map, m) => {
    const tablet = map.startsWith('Tablet')
    for (let p = 1; p <= 14; p++) {
      if ((m * 3 + p) % 11 === 0) continue
      const fixations = 16 + Math.floor(rand() * 20)
      for (let k = 0, t = 0; k < fixations; k++) {
        const end = t + 180 + Math.floor(rand() * 300)
        csv.push(`${t},${end},P${String(p).padStart(2, '0')},${map},Map,${about(tablet ? 640 : 960, tablet ? 620 : 1000).toFixed(0)},${about(tablet ? 400 : 540, tablet ? 380 : 540).toFixed(0)}`)
        t = end + 40
      }
    }
  })

  const mapped = name => [`Mapped eye movement type [${name}]`, `Mapped eye movement type index [${name}]`, `Mapped fixation X [${name}]`, `Mapped fixation Y [${name}]`]
  const header = ['Recording timestamp', 'Sensor', 'Participant name', 'Recording name', 'Event', 'Eye movement type', 'Eye movement type index', 'Presented Stimulus name', 'Recording media name', 'Fixation point X', 'Fixation point Y', ...REAL_PICTURES.flatMap(mapped)]
  const row = cells => header.map(name => cells[name] ?? '').join('\t')
  const lines = [header.join('\t')]
  for (const person of ['G01', 'G02', 'G03', 'G04']) {
    let t = 1_000_000
    let index = 1
    const base = () => ({ 'Recording timestamp': String(t), 'Participant name': person, 'Recording name': `R ${person}`, 'Recording media name': 'Scene.mp4' })
    for (const picture of REAL_PICTURES) {
      lines.push(row({ ...base(), Event: `${picture} IntervalStart` }))
      for (let k = 0; k < 24; k++) {
        const x = about(600, 620).toFixed(0)
        const y = about(400, 400).toFixed(0)
        for (let i = 0; i < 2; i++) {
          t += 100_000
          lines.push(
            row({
              ...base(),
              Sensor: 'Eye Tracker',
              'Eye movement type': 'Fixation',
              'Eye movement type index': String(index),
              'Fixation point X': '800',
              'Fixation point Y': '500',
              [`Mapped eye movement type [${picture}]`]: 'Fixation',
              [`Mapped eye movement type index [${picture}]`]: String(index),
              [`Mapped fixation X [${picture}]`]: x,
              [`Mapped fixation Y [${picture}]`]: y,
            })
          )
        }
        index++
      }
      t += 50_000
      lines.push(row({ ...base(), Event: `${picture} IntervalEnd` }))
      t += 500_000
    }
  }
  return [
    { name: 'surfaces-gaze.csv', type: 'text/csv', text: csv.join('\n') },
    { name: 'surfaces-glasses.tsv', type: 'text/tab-separated-values', text: lines.join('\n') },
  ]
}

/** A gaze CSV of 7 people whose gaze counts as shares of the screen, from a corner the file does not say. */
export function sharesStudy() {
  let seed = 5
  const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648)
  const csv = ['From,To,Participant,Stimulus,AOI,x,y']
  for (const map of SURFACE_MAPS.slice(0, 2)) for (let p = 1; p <= 7; p++) for (let k = 0; k < 24; k++) csv.push(`${k * 300},${k * 300 + 250},P${p},${map},Map,${(0.1 + rand() * 0.5).toFixed(4)},${(0.1 + rand() * 0.45).toFixed(4)}`)
  return [{ name: 'shares-gaze.csv', type: 'text/csv', text: csv.join('\n') }]
}
