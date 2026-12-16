import { getContext, setContext, type Snippet } from 'svelte'
import type { Library } from '../panelState.svelte'

/**
 * What the library page gives the library inside it: what the panel's head
 * needs (the study's identity, the way back out of the library, the stimulus
 * picker), the grey surface its data goes to, and whether the page is the
 * front one (a library under another keeps its keys still, its data hidden).
 */
export interface LibraryHost {
  readonly isActive: boolean
  /** Not the front library: its data is out of sight. */
  readonly covered: boolean
  /** The grey surface over the board, where the frame puts the library's data. */
  readonly stage: HTMLElement | null
  readonly library: Library
  /** The library's name: the title of its list. */
  readonly name: string
  /** The host's identity of the study, the panel's first line (as over a plot's settings). */
  readonly lead: Snippet<[boolean]> | undefined
  /** Where the library was opened from, when that is another library and the screen shown is the one it opened on (or the list): the way back there. Null: up a level, then to the study. */
  readonly from: { label: string; onselect: () => void } | null
  readonly close: () => void
  /** The stimulus picker, under the title, for the libraries that are scoped to one. */
  readonly scope: Snippet | null
}

const KEY = Symbol('library-host')

export const setLibraryHost = (host: LibraryHost): void => {
  setContext(KEY, host)
}

export const getLibraryHost = (): LibraryHost | undefined => getContext<LibraryHost | undefined>(KEY)
