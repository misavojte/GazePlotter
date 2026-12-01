import { didYouMean, matcher, survivor } from '$lib/data/analysis'
import type { DataEngine } from '$lib/data/engine/dataEngine.svelte'
import { getAllParticipants, getAois, getStimuli } from '$lib/data/engine/selectors'
import { ALL_SELECTION_LABEL } from '$lib/data/types'

/** The nearest known names (for a pattern, those it covers but for their
 *  case), or all of them when they are few. */
export function nearOrAll(name: string, known: string[]): string {
  const covers = matcher(name.toLowerCase())
  const cased = name.includes('*') ? known.filter(k => covers(k.toLowerCase())).slice(0, 6) : []
  if (cased.length > 0) return ` Names are case-sensitive: ${cased.join(', ')}.`
  return didYouMean(name, known) || (known.length > 0 && known.length <= 12 ? ` There is ${known.join(', ')}.` : '')
}

/**
 * Comma-separated items, each a saved selection, a name, or a pattern where
 * `*` is any run of characters. What an item matches is its keys: ids, or
 * names for AOIs. An item is reported in `unmatched`, and matches nothing,
 * when it matches nothing, when its selection is empty, or when its name is
 * that of two selections or of a selection and an entity: which is meant
 * cannot be told. `one` and `many` are what the messages call the things;
 * `asked` is what an item that matched nothing was taken to be.
 */
function resolve<T>(
  [one, many, asked]: [string, string, string],
  selections: { name: string; keys: T[] }[],
  entities: { name: string; key: T }[],
  text: string,
  unmatched: string[]
): { name: string; keys: T[] }[] {
  const named = (name: string) => selections.filter(sel => sel.name === name)
  const near = [...new Set([...entities.map(e => e.name), ...selections.map(s => s.name)])]
  // A selection or a name may itself hold a comma: the whole text is tried first.
  const items = named(text).length > 0 || entities.some(e => e.name === text) ? [text] : text.split(',')
  // An item asked for twice is one item.
  return [...new Set(items.map(item => item.trim()))].flatMap(name => {
    if (!name) return []
    const sels = named(name)
    if (sels.length > 1) {
      unmatched.push(`${sels.length} ${one} selections are named ${name}: which is meant cannot be told; rename one`)
      return []
    }
    // A selection and an entity of one name: guessing which is meant would change who is in the table.
    if (sels.length === 1 && entities.some(e => e.name === name)) {
      unmatched.push(`${name} is both a ${one} selection and a ${one}: which is meant cannot be told; rename one`)
      return []
    }
    if (sels.length === 1) {
      if (sels[0].keys.length === 0) unmatched.push(`selection ${name} has no ${many}`)
      return [sels[0]]
    }
    const exact = entities.filter(e => e.name === name)
    const matches = matcher(name)
    const hits = exact.length > 0 ? exact : entities.filter(e => matches(e.name))
    if (hits.length === 0)
      unmatched.push(`no ${asked} ${name}.${nearOrAll(name, near) || ' inspect lists the names.'}`)
    return [{ name, keys: hits.map(e => e.key) }]
  })
}

/**
 * `--participants`, `--stimuli`: the entities asked for, item by item, each
 * with the name it was asked by; `All` for the default, every visible one.
 */
export function entityGroups(
  engine: DataEngine,
  axis: 'participants' | 'stimuli',
  text: string | undefined,
  unmatched: string[]
): { name: string; keys: number[] }[] {
  const list = axis === 'participants' ? getAllParticipants(engine) : getStimuli(engine)
  if (!text) return [{ name: ALL_SELECTION_LABEL, keys: list.map(e => e.id) }]
  const meta = engine.metadata!
  const one = axis === 'stimuli' ? 'stimulus' : 'participant'
  const saved =
    axis === 'participants'
      ? meta.participantsSelections.map(s => ({ name: s.name, members: s.participantsIds }))
      : (meta.stimuliSelections ?? []).map(s => ({ name: s.name, members: s.memberIds }))
  // Merged away members stand for the one they became, and only visible ones count.
  const selections = saved.map(s => ({
    name: s.name,
    keys: [...new Set(s.members.map(survivor(meta.merges, one)))].filter(id => list.some(e => e.id === id)),
  }))
  return resolve([one, axis, one], selections, list.map(e => ({ name: e.displayedName, key: e.id })), text, unmatched)
}

/**
 * `--aois`: the AOIs a table ranges over, as a plot's AOI selection does:
 * fixations on the others count as No AOI. Each item is a saved AOI selection
 * or an AOI's displayed name (or a pattern), whichever stimulus has it. Unset:
 * every AOI.
 */
export function aoiNames(engine: DataEngine, text: string | undefined, unmatched: string[]): Set<string> | undefined {
  if (!text) return undefined
  const known = [...new Set(getStimuli(engine).flatMap(s => getAois(engine, s.id).map(a => a.displayedName)))]
  const selections = (engine.metadata!.aois.selections ?? []).map(s => ({ name: s.name, keys: s.names }))
  const found = resolve(['AOI', 'AOIs', 'AOI or AOI selection'], selections, known.map(name => ({ name, key: name })), text, unmatched)
  return new Set(found.flatMap(f => f.keys))
}
