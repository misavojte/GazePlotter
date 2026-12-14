import { refuse } from '../lib/refuse'
import { guidText } from './guid'
import { at, children, parseXml, textAt, wholeAt } from './xml'

/**
 * `tobii.project`, the XML at a Pro Lab project's root: the database
 * version, the last breaking migration, the project type and the Pro Lab
 * versions that created and last saved it. Name, description, author and
 * dates are never read.
 *
 * Pro Lab changed its storage at least once (1.162 wrote .sdf files), so a
 * project is read only when every version here is one this reader was
 * checked against; any other is refused naming it.
 */

export interface TobiiProjectInfo {
  /** `DatabaseVersionNumber`. */
  databaseVersion: number
  /** `LatestBreakingMigration`, lower-case. */
  latestBreakingMigration: string
  /** `ProjectType` property: `ScreenBased` for screen studies. */
  projectType: string
  /** `CreatedInVersion` and `LastSavedInVersion` properties, as written (26.18.3334). */
  createdInVersion: string
  lastSavedInVersion: string
}

/** The versions this reader was checked against, on real projects. */
export const CHECKED_VERSIONS: readonly { databaseVersion: number; latestBreakingMigration: string; software: string }[] = [
  { databaseVersion: 6, latestBreakingMigration: '8c48eacf-e220-44b2-ad36-44ee016149a2', software: '26.18' },
]

const PROJECT_TYPE = 'ScreenBased'

/** Reads `tobii.project`. */
export function readProjectInfo(text: string): TobiiProjectInfo {
  const root = parseXml(text)
  if (root.name !== 'ProjectInfo') refuse(`tobii.project holds <${root.name}>, not <ProjectInfo>`)
  const properties = new Map<string, string>()
  for (const pair of children(at(root, 'Properties', 'tobii.project'), 'KeyValueOfstringstring')) {
    properties.set(textAt(pair, 'Key', 'a project property'), textAt(pair, 'Value', 'a project property'))
  }
  const property = (key: string): string => properties.get(key) ?? refuse(`tobii.project has no ${key} property`)
  return {
    databaseVersion: wholeAt(root, 'DatabaseVersionNumber', 'tobii.project'),
    latestBreakingMigration: guidText(textAt(root, 'LatestBreakingMigration', 'tobii.project'), 'LatestBreakingMigration'),
    projectType: property('ProjectType'),
    createdInVersion: property('CreatedInVersion'),
    lastSavedInVersion: property('LastSavedInVersion'),
  }
}

/** Major and minor of a Pro Lab version (26.18 of 26.18.3334). */
const release = (version: string): string => version.split('.').slice(0, 2).join('.')

/**
 * Refuses a project not written by a checked Pro Lab version, or not a
 * screen-based project, naming what it found.
 */
export function checkProjectVersion(info: TobiiProjectInfo): void {
  if (info.projectType !== PROJECT_TYPE) {
    refuse(`this is a Pro Lab ${info.projectType} project; only screen-based projects are read. Export the data from Pro Lab as TSV instead.`)
  }
  const ok = CHECKED_VERSIONS.some(
    v => v.databaseVersion === info.databaseVersion && v.latestBreakingMigration === info.latestBreakingMigration && v.software === release(info.lastSavedInVersion)
  )
  if (!ok) {
    const checked = CHECKED_VERSIONS.map(v => `Pro Lab ${v.software} (database version ${v.databaseVersion})`).join(', ')
    refuse(
      `Pro Lab ${info.lastSavedInVersion} last saved this project (database version ${info.databaseVersion}, breaking migration ${info.latestBreakingMigration}); GazePlotter reads projects of ${checked}. Export the data from Pro Lab as TSV instead.`
    )
  }
}
