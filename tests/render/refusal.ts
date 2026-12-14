import type { Decision } from '$lib/render/kit'
import { isRefusal, PLACEHOLDER_ID, type Refusal } from '$lib/render/chrome/placeholder'
import { ROLE, SEM_FIRST_MARK, SEM_ID, SEM_MARKS, SEM_ROLE, SEMANTIC_STRIDE, type Scene } from '$lib/render/scene'

/** The kit's own decision; throws on a refusal. */
export function drawn<D extends Decision>(d: D | Refusal): D {
  if (isRefusal(d)) throw new Error(`the input was refused: ${JSON.stringify(d.refusal)}`)
  return d
}

/** The reason of a refused decision; throws when the plot draws. */
export function refusalOf<D extends Decision>(d: D | Refusal): Refusal['refusal'] {
  if (!isRefusal(d)) throw new Error('the input was drawn')
  return d.refusal
}

/** Whether a mark is the placeholder's (emitted under its fades in every scene with a fit guard). */
export function inPlaceholder(scene: Scene, mark: number): boolean {
  const S = scene.semantic
  for (let at = 0; at < S.length; at += SEMANTIC_STRIDE) {
    if (S[at + SEM_ROLE] !== ROLE.ANNOTATION || S[at + SEM_ID] !== PLACEHOLDER_ID) continue
    if (mark >= S[at + SEM_FIRST_MARK] && mark < S[at + SEM_FIRST_MARK] + S[at + SEM_MARKS]) return true
  }
  return false
}

/** Whether a semantic entry is the placeholder's. */
export function isPlaceholderEntry(role: number, id: number): boolean {
  return role === ROLE.ANNOTATION && id === PLACEHOLDER_ID
}
