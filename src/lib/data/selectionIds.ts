/**
 * Selection ids are never reused. A dissolved selection leaves its id behind
 * on every plot that named it (settings are not rewritten, they self-heal to
 * "All" on read), so those ids stay spent, or the next selection made would
 * inherit them and a plot would silently show it. The app's selection dialogs
 * and the command line's operations both take the next id past these.
 */

/** The plot setting that holds the selection id of each axis. */
export const SELECTION_SETTING = {
  participants: 'participantSelectionId',
  stimuli: 'stimulusSelectionId',
  categories: 'categorySelectionId',
  aois: 'aoiSelectionId',
  events: 'eventSelectionId',
} as const

/** Selection ids the plots point at on one axis. */
export const referencedSelectionIds = (
  items: readonly { settings?: Record<string, unknown> | object }[],
  settingsKey: string
): number[] =>
  items
    .map(i => (i.settings as Record<string, unknown> | undefined)?.[settingsKey])
    .filter((id): id is number => typeof id === 'number' && id > 0)
