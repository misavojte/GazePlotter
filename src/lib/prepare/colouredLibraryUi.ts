import type { AxisLibraryData, AxisMediaCommand, ColourCommand, EventChannelCommand, EventLibraryData } from '$lib/data/library/partLibraryData'
import type { NamedCommand, NamedItem } from '$lib/data/library/namedItems'
import type { KitOutcome } from './kit/libraryData'
import type { LibraryUi } from './kit/libraryUi.svelte'
import type { IntervalsDraft } from './intervalsDraft.svelte'
import type { EventDeleteTask } from './eventDelete.svelte'
import type { AttachTask } from './attachTask.svelte'
import type { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'

/** The Events library's own tasks: derive interval channels, or delete an imported one. Their answers and their step (`place`) outlive the dialog. */
export type EventTask = IntervalsTask | EventDeleteTask
export type IntervalsTask = { kind: 'intervals'; draft: IntervalsDraft; place: StepPlace }

/** What the Events library shows: the channels, study-wide. */
export type EventLibraryUi = LibraryUi<NamedItem, NamedCommand | ColourCommand | EventChannelCommand, EventTask, KitOutcome, number, EventLibraryData>

/** What the Participants or Stimuli library shows; Stimuli's own task attaches several files. */
export type AxisLibraryUi = LibraryUi<NamedItem, NamedCommand | AxisMediaCommand, AttachTask, KitOutcome, number, AxisLibraryData, AxisScreen>

/** The Stimuli library's own screen: the screen the gaze was measured on. */
export type AxisScreen = 'screen'
