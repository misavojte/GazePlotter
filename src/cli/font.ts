import type { Font, Typesetter } from '$lib/render/font'
import { createTypesetter, openFont } from '$lib/render/text/font'
// The browser fetches these tables; the program carries them, as a data URL the build inlines.
import tables from '$lib/render/text/figtree.fonttable?inline'

let loaded: { font: Font; text: Typesetter } | null = null

/** The font and its typesetter, opened once. */
export function cliText(): { font: Font; text: Typesetter } {
  if (loaded) return loaded
  const font = openFont(new Uint8Array(Buffer.from(tables.slice(tables.indexOf(',') + 1), 'base64')))
  return (loaded = { font, text: createTypesetter(font) })
}
