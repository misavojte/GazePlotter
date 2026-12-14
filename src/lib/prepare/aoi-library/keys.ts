/**
 * Where a key was pressed in the AOI library: the picture or the body
 * background, a text field, the video bar's buttons or its other controls
 * (the time ruler, a trim edge, the lanes window), or any other control.
 */
export type KeyPlace = 'picture' | 'text' | 'bar-button' | 'bar-control' | 'control'

/**
 * Whether the library's single-key shortcuts take `key` pressed at `place`.
 * The picture takes every key; text fields and controls outside the video
 * bar take none (2.10). Inside the video bar K, H and Delete work from any
 * control, and Space too, except on a button: a focused button keeps Space
 * and Enter, so it is pressed exactly once.
 */
export function takesKey(place: KeyPlace, key: string): boolean {
  if (place === 'picture') return true
  if (place === 'text' || place === 'control') return false
  if (key === ' ') return place === 'bar-control'
  return key === 'k' || key === 'K' || key === 'h' || key === 'H' || key === 'Delete' || key === 'Backspace'
}
