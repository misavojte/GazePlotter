import type { ColourCommand, EventChannelCommand, EventLibraryData } from '$lib/data/library/partLibraryData'
import type { AxisMediaCommand, StimulusLibraryData } from '$lib/data/library/stimulusLibraryData'
import type { NamedCommand, NamedItem } from '$lib/data/library/namedItems'
import type { KitOutcome } from './kit/libraryData'
import type { LibraryUi } from './kit/libraryUi.svelte'
import type { IntervalsDraft } from './intervalsDraft.svelte'
import type { EventDeleteTask } from './eventDelete.svelte'
import type { Trial } from '$lib/data/media/screenChange'
import type { AttachTask } from './attachTask.svelte'
import type { AnotherScreenTask } from './surfaces/anotherScreen.svelte'
import type { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'

/** The Events library's own tasks: derive interval channels, or delete an imported one. Their answers and their step (`place`) outlive the dialog. */
export type EventTask = IntervalsTask | EventDeleteTask
export type IntervalsTask = { kind: 'intervals'; draft: IntervalsDraft; place: StepPlace }

/** What the Events library shows: the channels, study-wide. */
export type EventLibraryUi = LibraryUi<NamedItem, NamedCommand | ColourCommand | EventChannelCommand, EventTask, KitOutcome, number, EventLibraryData>

/** What the Stimuli library shows; its own tasks attach several files, or say what was on another screen. */
export type StimulusLibraryUi = LibraryUi<NamedItem, NamedCommand | AxisMediaCommand, StimulusTask, KitOutcome, number, StimulusLibraryData, StimulusScreen>
export type StimulusTask = AttachTask | AnotherScreenTask

/**
 * The Stimuli library's own screens, where a surface's checks are answered:
 * the `surface` a trial's gaze was measured on (the study's first without
 * one; a trial, as a screen is its values and those change here), how some
 * stimuli's pictures were placed, or how some people's gaze is counted.
 */
export type StimulusScreen = { view: 'surface'; at: Trial | null } | { view: 'placement'; stimuli: readonly number[] } | { view: 'coordinates'; participants: readonly number[] }
