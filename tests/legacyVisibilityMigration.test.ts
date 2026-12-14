/**
 * Legacy hidden-visibility sets → named SELECTIONS migration.
 *
 * The retired mechanism (hiddenAois / hiddenChannels / hiddenCategories)
 * silently narrowed every plot; its removal must NOT change what an already
 * created workspace renders. The migration converts each affected stimulus's
 * hidden set into a keep-list selection (stimuli with identical keep-lists
 * share one), applies it to every existing plot showing that stimulus, and
 * consumes the legacy fields so the pass is idempotent.
 *
 * Same contract for the v5 → v6 layer-off seeding, which retires 1.9.2's `-1`
 * selection sentinel.
 */
import { describe, expect, it } from 'vitest'
import {
  CURRENT_SCHEMA_VERSION,
  seededCategoriesSelection,
  seededEventsSelection,
} from '../src/lib/data/types'
import { runMigrations as runMigrationsTyped } from '../src/lib/data/ingest/workspace/migrations'
const runMigrations = runMigrationsTyped as (parsedJson: unknown) => any

function buildFile(
  data: Record<string, unknown>,
  gridItems: unknown[] = []
): Record<string, unknown> {
  return {
    version: 5,
    data: {
      stimuli: {
        data: [
          ['S1', 'Stim One'],
          ['S2', 'Stim Two'],
        ],
        orderVector: [0, 1],
      },
      participants: { data: [['P1']], orderVector: [0] },
      participantsSelections: [],
      categories: { data: [['Fixation', 'Fixation', '#000']], orderVector: [0] },
      noAoiTreatment: { color: '#cbd5e1', displayedName: 'No AOI' },
      isOrdinalOnly: false,
      metricInstances: [],
      aois: { data: [[], []], orderVector: [[], []] },
      ...data,
    },
    gridItems,
    fileMetadata: null,
  }
}

const plot = (id: string, type: string, settings: Record<string, unknown>) => ({
  id,
  type,
  x: 0,
  y: 0,
  w: 8,
  h: 8,
  settings,
})

const THREE_AOIS = [
  ['A', 'A', '#1'],
  ['B', 'B', '#2'],
  ['C', 'C', '#3'],
]

describe('legacy hidden AOIs → aois.selections', () => {
  it('stimuli with the same keep-list share one selection, applied per plot stimulus', () => {
    const file = buildFile(
      {
        aois: {
          data: [THREE_AOIS, THREE_AOIS],
          orderVector: [[0, 1, 2], [0, 1, 2]],
          hiddenAois: [[2], [2]],
          // Pre-existing user selection — ids must allocate above it.
          selections: [{ id: 5, name: 'Mine', names: ['C'] }],
        },
      },
      [
        plot('scarf-1', 'scarf', { stimulusId: 0, groupId: -1 }),
        // Retired mark-named key on purpose: an old file carries 'barPlot', and
        // the selection stamping runs AFTER the legacy-type rewrite, so this
        // also pins that 'barPlot' → 'aoiComparison' happens first.
        plot('bar-1', 'barPlot', { stimulusId: 1, groupId: -1 }),
        // Unsupported type: no aoiSelectionId key exists — left untouched.
        plot('sp-1', 'scanpath', { stimulusId: 0, groupId: -1 }),
        // Explicit user pick predates the migration — left untouched.
        plot('bar-2', 'barPlot', { stimulusId: 0, groupId: -1, aoiSelectionId: 5 }),
      ]
    )
    const m = runMigrations(file)

    expect(m.data.aois.hiddenAois).toBeUndefined()
    expect(m.data.aois.selections).toEqual([
      { id: 5, name: 'Mine', members: ['C'] },
      { id: 6, name: 'Migrated visibility', members: ['A', 'B'] },
    ])
    const byId = Object.fromEntries(m.gridItems.map((g: any) => [g.id, g.settings]))
    expect(byId['scarf-1'].aoiSelectionId).toBe(6)
    expect(byId['bar-1'].aoiSelectionId).toBe(6)
    expect('aoiSelectionId' in byId['sp-1']).toBe(false)
    expect(byId['bar-2'].aoiSelectionId).toBe(5)
  })

  it('distinct keep-lists become distinct selections named by stimulus', () => {
    const file = buildFile(
      {
        aois: {
          data: [THREE_AOIS, THREE_AOIS],
          orderVector: [[0, 1, 2], [0, 1, 2]],
          hiddenAois: [[0], [2]],
        },
      },
      [
        plot('scarf-1', 'scarf', { stimulusId: 0, groupId: -1 }),
        plot('scarf-2', 'scarf', { stimulusId: 1, groupId: -1 }),
      ]
    )
    const m = runMigrations(file)

    expect(m.data.aois.selections).toEqual([
      { id: 1, name: 'Migrated visibility (Stim One)', members: ['B', 'C'] },
      { id: 2, name: 'Migrated visibility (Stim Two)', members: ['A', 'B'] },
    ])
    const byId = Object.fromEntries(m.gridItems.map((g: any) => [g.id, g.settings]))
    expect(byId['scarf-1'].aoiSelectionId).toBe(1)
    expect(byId['scarf-2'].aoiSelectionId).toBe(2)
  })

  it('keep-list follows the display order and dedupes merged (same-name) entities', () => {
    const file = buildFile({
      aois: {
        data: [
          [
            ['x', 'Shared', '#1'],
            ['y', 'Shared', '#2'],
            ['z', 'Solo', '#3'],
          ],
          [],
        ],
        orderVector: [[2, 0, 1], []],
        hiddenAois: [[1], []],
      },
    })
    const m = runMigrations(file)
    expect(m.data.aois.selections).toEqual([
      { id: 1, name: 'Migrated visibility', members: ['Solo', 'Shared'] },
    ])
  })

  it('stale hidden ids (no matching entity) create nothing; the field is still consumed', () => {
    const file = buildFile(
      {
        aois: {
          data: [[['A', 'A', '#1']], []],
          orderVector: [[0], []],
          hiddenAois: [[5], []],
        },
      },
      [plot('scarf-1', 'scarf', { stimulusId: 0, groupId: -1 })]
    )
    const m = runMigrations(file)
    expect(m.data.aois.hiddenAois).toBeUndefined()
    expect(m.data.aois.selections).toBeUndefined()
    expect(m.gridItems[0].settings.aoiSelectionId).toBeUndefined()
  })
})

describe('legacy hidden event channels → eventsSelections', () => {
  it('creates the keep-list selection and stamps scarf plots on the affected stimulus', () => {
    const file = buildFile(
      {
        eventData: {
          data: [
            [
              ['click', 'Click', '#1'],
              ['blink', 'Blink', '#2'],
            ],
            [],
          ],
          orderVector: [[0, 1], []],
          hiddenChannels: [[1], []],
          events: [[], []],
        },
      },
      [
        plot('scarf-1', 'scarf', { stimulusId: 0, groupId: -1 }),
        plot('scarf-2', 'scarf', { stimulusId: 1, groupId: -1 }),
      ]
    )
    const m = runMigrations(file)

    expect(m.data.eventData).toBeUndefined()
    // The v5 → v6 seeding runs first, so the keep-list allocates above it.
    expect(m.data.eventsSelections).toEqual([
      seededEventsSelection(1),
      { id: 2, name: 'Migrated visibility', members: ['Click'] },
    ])
    const byId = Object.fromEntries(m.gridItems.map((g: any) => [g.id, g.settings]))
    expect(byId['scarf-1'].eventSelectionId).toBe(2)
    // Stimulus 1 hid nothing — its plot stays on "All".
    expect(byId['scarf-2'].eventSelectionId).toBeUndefined()
  })
})

describe('retired scarf hideEvents flag → the seeded "No events" selection', () => {
  it('converts hideEvents:true to the seeded row, drops the flag everywhere', () => {
    const file = buildFile({}, [
      plot('scarf-1', 'scarf', { stimulusId: 0, groupId: -1, hideEvents: true }),
      plot('scarf-2', 'scarf', { stimulusId: 0, groupId: -1, hideEvents: false }),
      plot('scarf-3', 'scarf', { stimulusId: 0, groupId: -1, eventSelectionId: 4 }),
    ])
    const m = runMigrations(file)

    const byId = Object.fromEntries(m.gridItems.map((g: any) => [g.id, g.settings]))
    expect(m.data.eventsSelections).toEqual([seededEventsSelection(1)])
    expect(byId['scarf-1'].eventSelectionId).toBe(1)
    // `false` was the default — no narrowing stamped, flag still consumed.
    expect(byId['scarf-2'].eventSelectionId).toBeUndefined()
    // An explicit selection without the flag stays untouched.
    expect(byId['scarf-3'].eventSelectionId).toBe(4)
    for (const g of m.gridItems) expect('hideEvents' in g.settings).toBe(false)
  })

  it('wins over a migrated hidden-channels keep-list — events stay off', () => {
    const file = buildFile(
      {
        eventData: {
          data: [
            [
              ['click', 'Click', '#1'],
              ['blink', 'Blink', '#2'],
            ],
            [],
          ],
          orderVector: [[0, 1], []],
          hiddenChannels: [[1], []],
          events: [[], []],
        },
      },
      [plot('scarf-1', 'scarf', { stimulusId: 0, groupId: -1, hideEvents: true })]
    )
    const m = runMigrations(file)
    expect(m.gridItems[0].settings.eventSelectionId).toBe(1)
    expect(m.data.eventsSelections).toContainEqual(seededEventsSelection(1))
  })
})

describe('retired -1 sentinel → the seeded layer-off rows', () => {
  it('heals a current-version file, which stamped 6 while the sentinel was live', () => {
    const m = runMigrations({
      ...buildFile({}, [
        plot('scarf-1', 'scarf', {
          stimulusId: 0,
          groupId: -1,
          categorySelectionId: -1,
          eventSelectionId: -1,
        }),
      ]),
      version: 6,
    })
    expect(m.version).toBe(CURRENT_SCHEMA_VERSION)
    expect(m.gridItems[0].settings).toMatchObject({
      categorySelectionId: 1,
      eventSelectionId: 1,
    })
  })

  it('writes each axis its OWN seeded id, so a cross-axis mix-up cannot pass', () => {
    // Distinct ids per axis: the category row lands above the user's rows while
    // the event row is still free at 1.
    const m = runMigrations(
      buildFile(
        {
          categoriesSelections: [
            { id: 1, name: 'Mine', memberIds: [0] },
            { id: 2, name: 'Also mine', memberIds: [1] },
          ],
        },
        [
          plot('scarf-1', 'scarf', {
            stimulusId: 0,
            groupId: -1,
            categorySelectionId: -1,
            eventSelectionId: -1,
          }),
        ]
      )
    )
    expect(m.data.categoriesSelections).toContainEqual(seededCategoriesSelection(3))
    expect(m.data.eventsSelections).toEqual([seededEventsSelection(1)])
    expect(m.gridItems[0].settings).toMatchObject({
      categorySelectionId: 3,
      eventSelectionId: 1,
    })
  })

  it('adopts a same-named row a 1.9.2 user built by hand instead of duplicating it', () => {
    const m = runMigrations(
      buildFile(
        {
          categoriesSelections: [
            { id: 1, name: 'Just fixations', memberIds: [0] },
          ],
        },
        [
          plot('scarf-1', 'scarf', {
            stimulusId: 0,
            groupId: -1,
            categorySelectionId: -1,
          }),
        ]
      )
    )
    expect(m.data.categoriesSelections).toEqual([
      { id: 1, name: 'Just fixations', members: [0] },
    ])
    expect(m.gridItems[0].settings.categorySelectionId).toBe(1)
  })

  it('survives a selections field that is not an array', () => {
    const m = runMigrations(
      buildFile({ categoriesSelections: 'corrupt' as never }, [
        plot('scarf-1', 'scarf', { stimulusId: 0, groupId: -1 }),
      ])
    )
    expect(m.data.categoriesSelections).toEqual([seededCategoriesSelection(1)])
  })

  it('seeds both rows once and retargets a stored -1 on BOTH fields', () => {
    const once = runMigrations(
      buildFile({}, [
        plot('scarf-1', 'scarf', {
          stimulusId: 0,
          groupId: -1,
          categorySelectionId: -1,
          eventSelectionId: -1,
        }),
      ])
    )
    expect(once.version).toBe(CURRENT_SCHEMA_VERSION)
    expect(once.data.categoriesSelections).toEqual([seededCategoriesSelection(1)])
    expect(once.data.eventsSelections).toEqual([seededEventsSelection(1)])
    // Left at -1 both ids would fall through to `<= 0 → All`, switching the
    // hidden layers back on.
    expect(once.gridItems[0].settings).toMatchObject({
      categorySelectionId: 1,
      eventSelectionId: 1,
    })

    // Re-importing the v6 result re-seeds nothing — the rows are user data now.
    const twice = runMigrations(JSON.parse(JSON.stringify(once)))
    expect(twice.data.categoriesSelections).toEqual(once.data.categoriesSelections)
    expect(twice.data.eventsSelections).toEqual(once.data.eventsSelections)
  })

  it('a stored -1 survives the legacy keep-list stamped by the same load', () => {
    // The two passes meet here: seeding allocates first, then the hidden-category
    // keep-list stamps plots still on "All". A plot that asked for the layer off
    // must keep that, so `stampSelectionOnPlots` skipping non-zero is load-bearing.
    const m = runMigrations(
      buildFile(
        {
          categories: {
            data: [
              ['Fixation', 'Fixation', '#000'],
              ['Saccade', 'Saccade', '#111'],
            ],
            orderVector: [0, 1],
            hiddenCategories: [1],
          },
        },
        [
          plot('scarf-1', 'scarf', {
            stimulusId: 0,
            groupId: -1,
            categorySelectionId: -1,
          }),
          plot('scarf-2', 'scarf', { stimulusId: 0, groupId: -1 }),
        ]
      )
    )
    const byId = Object.fromEntries(m.gridItems.map((g: any) => [g.id, g.settings]))
    expect(m.data.categoriesSelections).toEqual([
      seededCategoriesSelection(1),
      { id: 2, name: 'Migrated visibility', members: [0] },
    ])
    expect(byId['scarf-1'].categorySelectionId).toBe(1)
    expect(byId['scarf-2'].categorySelectionId).toBe(2)
  })

  it('a current-version file that deleted a seeded row keeps it deleted', () => {
    const m = runMigrations({
      ...buildFile({
        categoriesSelections: [{ id: 4, name: 'My types', memberIds: [0, 1] }],
        eventsSelections: [],
      }),
      version: CURRENT_SCHEMA_VERSION,
    })
    expect(m.data.categoriesSelections).toEqual([
      { id: 4, name: 'My types', members: [0, 1] },
    ])
    expect(m.data.eventsSelections).toEqual([])
  })
})

describe('legacy hidden categories → categoriesSelections (global)', () => {
  it('creates one id-keyed selection (fixation INCLUDED — the legacy model always drew fixations) applied to every scarf', () => {
    const file = buildFile(
      {
        categories: {
          data: [
            ['Fixation', 'Fixation', '#000'],
            ['Saccade', 'Saccade', '#111'],
            ['Blink', 'Blink', '#222'],
          ],
          orderVector: [0, 1, 2],
          // 0 (fixation) and 9 (stale) must be ignored; only 2 counts.
          hiddenCategories: [0, 2, 9],
        },
      },
      [
        plot('scarf-1', 'scarf', { stimulusId: 0, groupId: -1 }),
        plot('scarf-2', 'scarf', { stimulusId: 1, groupId: -1 }),
      ]
    )
    const m = runMigrations(file)

    expect(m.data.categories.hiddenCategories).toBeUndefined()
    // Id 0 rides along: the fixation baseline joined the SELECTION domain,
    // and a migrated selection without it would blank every fixation layer.
    expect(m.data.categoriesSelections).toEqual([
      seededCategoriesSelection(1),
      { id: 2, name: 'Migrated visibility', members: [0, 1] },
    ])
    // Hidden categories were global — every scarf gets the selection.
    const byId = Object.fromEntries(m.gridItems.map((g: any) => [g.id, g.settings]))
    expect(byId['scarf-1'].categorySelectionId).toBe(2)
    expect(byId['scarf-2'].categorySelectionId).toBe(2)
  })
})

describe('migration hygiene', () => {
  it('is idempotent — the legacy fields are consumed on the first pass', () => {
    const file = buildFile(
      {
        aois: {
          data: [THREE_AOIS, []],
          orderVector: [[0, 1, 2], []],
          hiddenAois: [[2], []],
        },
      },
      [plot('scarf-1', 'scarf', { stimulusId: 0, groupId: -1 })]
    )
    const once = runMigrations(file)
    const twice = runMigrations(JSON.parse(JSON.stringify(once)))
    expect(twice.data.aois.selections).toEqual(once.data.aois.selections)
    expect(twice.gridItems).toEqual(once.gridItems)
  })

  it('invents no keep-lists for files without legacy fields (only the seeded rows)', () => {
    const file = buildFile(
      {
        aois: {
          data: [THREE_AOIS, []],
          orderVector: [[0, 1, 2], []],
          selections: [{ id: 3, name: 'Mine', names: ['A'] }],
        },
      },
      [plot('scarf-1', 'scarf', { stimulusId: 0, groupId: -1 })]
    )
    const m = runMigrations(file)
    expect(m.data.aois.selections).toEqual([{ id: 3, name: 'Mine', members: ['A'] }])
    expect(m.data.eventsSelections).toEqual([seededEventsSelection(1)])
    expect(m.data.categoriesSelections).toEqual([seededCategoriesSelection(1)])
    expect(m.gridItems[0].settings.aoiSelectionId).toBeUndefined()
  })
})

describe('saved selections hold their members as `members`', () => {
  // Migrations change a file in place: each test takes its own copy.
  const oldKeys = {
    participantsSelections: [{ id: 1, name: 'Experts', participantsIds: [0] }],
    stimuliSelections: [{ id: 2, name: 'First', memberIds: [0] }],
    categoriesSelections: [{ id: 3, name: 'Types', memberIds: [0] }],
    eventsSelections: [{ id: 4, name: 'Clicks', names: ['Click'] }],
  }
  const expected = {
    participantsSelections: [{ id: 1, name: 'Experts', members: [0] }],
    stimuliSelections: [{ id: 2, name: 'First', members: [0] }],
    categoriesSelections: [{ id: 3, name: 'Types', members: [0] }],
    eventsSelections: [{ id: 4, name: 'Clicks', members: ['Click'] }],
  }
  const lists = (m: any) => ({
    participantsSelections: m.data.participantsSelections,
    stimuliSelections: m.data.stimuliSelections,
    categoriesSelections: m.data.categoriesSelections,
    eventsSelections: m.data.eventsSelections,
  })

  it('moves participantsIds, memberIds and names of a version 5 file to members', () => {
    const m = runMigrations(buildFile({ ...structuredClone(oldKeys), aois: { data: [[], []], orderVector: [[], []], selections: [{ id: 5, name: 'Faces', names: ['Face'] }] } }))
    expect(lists(m)).toEqual({
      ...expected,
      categoriesSelections: [...expected.categoriesSelections, seededCategoriesSelection(4)],
      eventsSelections: [...expected.eventsSelections, seededEventsSelection(5)],
    })
    expect(m.data.aois.selections).toEqual([{ id: 5, name: 'Faces', members: ['Face'] }])
  })

  it('moves them in a current-version file saved before, and again changes nothing', () => {
    const m = runMigrations({ ...buildFile(structuredClone(oldKeys)), version: CURRENT_SCHEMA_VERSION })
    expect(lists(m)).toEqual(expected)
    expect(lists(runMigrations(structuredClone(m)))).toEqual(expected)
  })

  it('reads the participant rows of the older participantsGroups list', () => {
    const m = runMigrations(buildFile({ participantsSelections: undefined, participantsGroups: structuredClone(oldKeys.participantsSelections) }))
    expect(m.data.participantsSelections).toEqual(expected.participantsSelections)
    expect(m.data.participantsGroups).toBeUndefined()
  })
})
