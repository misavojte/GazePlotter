import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import type { WorkspaceCommandBus } from '$lib/workspace/commands/bus'
import type { GridState } from '$lib/workspace/grid/gridState.svelte'
import { EventLibraryData, EyeMovementLibraryData } from '$lib/data/library/partLibraryData'
import { ParticipantLibraryData } from '$lib/data/library/participantLibraryData'
import { StimulusLibraryData } from '$lib/data/library/stimulusLibraryData'
import { AoiLibraryData } from '$lib/data/library/aoiLibraryData'
import { referencedSelectionIds } from '$lib/data/selectionIds'
import { LibraryUi, type Notices } from './kit/libraryUi.svelte'
import { AoiLibraryUi } from './aoi-library/ui.svelte'
import type { EventLibraryUi, StimulusLibraryUi } from './colouredLibraryUi'
import { ParticipantLibraryUi } from './participants/participantUi.svelte'
import { EyeMovementLibraryUi } from './eyeMovementUi.svelte'
import type { TakenStep } from '$lib/data/library/stepLog'

export interface LibraryUisDeps {
  engine: DataEngine
  workspace: WorkspaceCommandBus
  notices: Notices
  grid: GridState
  /** An Undo or Redo in one library took a step another made: Prepare opens that one on it. */
  land: (step: TakenStep) => void
}

type SelectionKey = 'stimulusSelectionId' | 'participantSelectionId' | 'eventSelectionId' | 'categorySelectionId' | 'aoiSelectionId'

/**
 * What each library shows, kept by Prepare across its dialog: the open
 * page, a running task with its answers and the start Undo stops at. Each
 * is made on its library's first open and stays until the data is
 * replaced, so closing Prepare and opening it again finds it as it was.
 * Each is made under its own effect root: made inside the dialog that
 * first opens it, its derived reads would otherwise die with that dialog.
 */
export class LibraryUis {
  readonly #deps: LibraryUisDeps
  #stimuli: StimulusLibraryUi | null = null
  #participants: ParticipantLibraryUi | null = null
  #events: EventLibraryUi | null = null
  #eyeMovements: EyeMovementLibraryUi | null = null
  #aois: AoiLibraryUi | null = null
  /** The effect roots the uis were made under, ended when the data is replaced. */
  #roots: (() => void)[] = []

  constructor(deps: LibraryUisDeps) {
    this.#deps = deps
  }

  get stimuli(): StimulusLibraryUi {
    const { engine, workspace, notices, land } = this.#deps
    return (this.#stimuli ??= this.#own(() => new LibraryUi(new StimulusLibraryData(engine, workspace), notices, this.#plots('stimulusSelectionId'), land)))
  }

  get participants(): ParticipantLibraryUi {
    const { engine, workspace, notices, land } = this.#deps
    return (this.#participants ??= this.#own(() => new ParticipantLibraryUi(new ParticipantLibraryData(engine, workspace), notices, this.#plots('participantSelectionId'), land)))
  }

  get events(): EventLibraryUi {
    const { engine, workspace, notices, grid, land } = this.#deps
    return (this.#events ??= this.#own(() => new LibraryUi(new EventLibraryData(engine, workspace, () => grid.items), notices, this.#plots('eventSelectionId'), land)))
  }

  get eyeMovements(): EyeMovementLibraryUi {
    const { engine, workspace, notices, land } = this.#deps
    return (this.#eyeMovements ??= this.#own(() => new EyeMovementLibraryUi(new EyeMovementLibraryData(engine, workspace), notices, this.#plots('categorySelectionId'), land)))
  }

  get aois(): AoiLibraryUi {
    const { engine, workspace, notices, land } = this.#deps
    return (this.#aois ??= this.#own(() => new AoiLibraryUi(new AoiLibraryData(engine, workspace), null, notices, this.#plots('aoiSelectionId'), land)))
  }

  /** The data was replaced: every library starts afresh on its next open. */
  forget(): void {
    this.#aois?.dispose()
    this.#stimuli = this.#participants = this.#events = this.#eyeMovements = this.#aois = null
    for (const end of this.#roots) end()
    this.#roots = []
  }

  /** Makes a ui under an effect root of its own, which lives until {@link forget}. */
  #own<U>(make: () => U): U {
    const made: { ui: U | null } = { ui: null }
    this.#roots.push($effect.root(() => void (made.ui = make())))
    if (made.ui === null) throw new Error('A library ui was not made')
    return made.ui
  }

  /** The selection ids the plots name, which a new selection never takes. */
  #plots(key: SelectionKey): () => Iterable<number> {
    return () => referencedSelectionIds(this.#deps.grid.items, key)
  }
}
