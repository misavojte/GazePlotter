// The font tables in a browser: fetched once from the bundled file and opened. The CLI reads the
// same file from disk.
import type { Font, Typesetter } from '../font'
import { createTypesetter, openFont } from './font'
import url from './figtree.fonttable?url'

let loading: Promise<{ font: Font; text: Typesetter }> | null = null

/** The font and its typesetter, loaded at the first call; a failed load is tried again at the next. */
export function loadText(): Promise<{ font: Font; text: Typesetter }> {
  loading ??= fetch(url)
    .then((response) => {
      if (!response.ok) throw new Error(`The font tables could not be loaded (${response.status}).`)
      return response.arrayBuffer()
    })
    .then((buffer) => {
      const font = openFont(new Uint8Array(buffer))
      return { font, text: createTypesetter(font) }
    })
    .catch((error: unknown) => {
      loading = null
      throw error
    })
  return loading
}
