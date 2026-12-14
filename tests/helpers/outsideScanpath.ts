import { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { EventStore } from '$lib/data/events/store'
import { stillTrack } from '$lib/data/aois/outlines'
import { makeDataType } from './dataTypeFixtures'
import { tableOfRows } from './libraryTables'
import { aoisFromRows } from './aoiTable'
import { evidenceOf } from './evidenceFixtures'
import { mediaTable } from './media'
import { box } from './outlines'

/**
 * One recording on a 400 x 200 picture with one drawn AOI, Box, over its
 * left half. Fixations of 100 ms, in order: in Box; on the picture in no
 * AOI; off the picture; without a gaze position (Missing, as Box judges
 * points); in Box twice. Its scanpath is `A-+AA`.
 */
export function outsideScanpathEngine(): DataEngine {
  const rows = [0, 100, 200, 300, 400, 500].map(t => [t, t + 100, 0])
  const points = [[50, 50], [300, 50], [900, 50], null, [50, 50], [60, 60]]
  const evidence = evidenceOf([[rows]], [[points]])
  const engine = new DataEngine()
  engine.loadDataset(
    makeDataType([], {
      stimuli: tableOfRows([['S0', 'S0']]),
      participants: tableOfRows([['P0', 'P0']]),
      ...aoisFromRows([[]], [], evidence, {
        catalog: [{ name: 'Box', color: '#ff0000', countBy: 'outline' }],
        outlines: { 0: { Box: [stillTrack(box(100, 100, 200, 200))] } },
      }),
      events: EventStore.empty(),
      media: mediaTable([{ stimulus: 0, name: 'scene.png', width: 400, height: 200 }]),
    })
  )
  return engine
}
