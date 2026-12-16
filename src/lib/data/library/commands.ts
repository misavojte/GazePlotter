import { nameKey, writtenName } from '$lib/data/parts/table'
import type { Hit } from '$lib/data/aois/reach'
import type {
  Effect,
  EffectSelection,
  Flow,
  FlowRow,
  Focus,
  FocusScreen,
  LibraryAoi,
  LibraryCommand,
  PlanCommand,
  LibraryStimulus,
  StimulusId,
} from '$lib/prepare/aoi-library/libraryData'
import { namePattern } from '$lib/data/library/format'
import { renameByPattern, type NamedWords } from '$lib/data/library/namedItems'
import { absentByName, absentNames, editSelections } from '$lib/data/library/selectionEdit'
import type { KitSelection } from '$lib/prepare/kit/libraryData'
import type { StoredSelection } from '$lib/data/types'
import { EDGE, outlineEditVerb, outlineName, REFUSE, takenWords, type NoticeStudy } from '$lib/data/library/words'
import { applyChange, changeOf, isTimeBound, sameTrack } from '$lib/data/aois/outlines'
import type { Track } from '$lib/data/hits/types'
import type { AoiLibraryData } from '$lib/data/library/aoiLibraryData'

/**
 * What the AOI library works out about a command before making it: whether
 * it can run, the verb Undo names, the object it touches before and after,
 * the stimuli it reaches and how names follow it; and how its Effect is
 * measured.
 */
export interface Plan {
  /** The verb Undo and Redo name ("Delete undone."). */
  undoLabel: string
  /** The object before the change (where Undo returns) and after it (where Redo returns). */
  before: Focus
  after: Focus
  /** The AOI whose fixations the change moves, as it is named before and after; null when none. */
  subject: { before: string | null; after: string | null }
  /** The stimuli whose fixations the Effect reads; empty when it accounts for none. */
  reach: readonly StimulusId[]
  /** How a name before the change is named after it (null: the AOI is gone). */
  rename: (name: string) => string | null
  /**
   * The focus object of the account (the flow table): the AOI as named
   * before (null: it is new) and after (null: it is gone), and the AOI its
   * fixations go to (a join, a move, an own AOI), else null.
   */
  flow: { before: string | null; after: string | null; dest: string | null } | null
}

export type Planned = { ok: true; plan: Plan } | { ok: false; reason: string }

const same = (a: string, b: string) => nameKey(a) === nameKey(b)
const keep = (name: string) => name

export function findAoiIn(aois: readonly LibraryAoi[], name: string): LibraryAoi | null {
  const key = nameKey(name)
  return aois.find(a => nameKey(a.name) === key) ?? null
}

/** A join changes counting when an AOI counting the file's marks (rows `ids`) joins one counting its outlines (row `into`): it stops counting those marks. */
export function aoiJoinNote(aois: readonly LibraryAoi[], ids: readonly number[], into: number): string | null {
  const target = aois.find(a => a.id === into)
  if (!target || target.countBy !== 'outline') return null
  return ids.some(id => aois.find(a => a.id === id)?.countBy === 'given') ? EDGE.targetCountsOutlines(target.name) : null
}

/**
 * The AOI that holds a name other than `self`: by its own name, or as one
 * of the imported names it gathers. Either way the name is taken: typing it
 * is a join, never a silent rename.
 */
export function nameOwner(
  aois: readonly LibraryAoi[],
  partNames: (aoi: string) => readonly string[],
  name: string,
  self: string | null
): { aoi: LibraryAoi; imported: boolean } | null {
  const key = nameKey(name)
  const notSelf = (a: LibraryAoi) => self === null || !same(a.name, self)
  const own = aois.find(a => notSelf(a) && nameKey(a.name) === key)
  if (own) return { aoi: own, imported: false }
  const holder = aois.find(a => notSelf(a) && partNames(a.name).some(n => nameKey(n) === key))
  return holder ? { aoi: holder, imported: true } : null
}

/** The AOI library's nouns, as the kit's list, pages and tasks say them. */
export const AOI_WORDS: NamedWords = { one: 'AOI', many: 'AOIs' }

/**
 * The AOI rows' ids: one per AOI name for as long as the library is open,
 * never saved. A rename carries
 * the id to the new name (an undo of it brings the old name back to it); a
 * join keeps the id of the AOI joined into; a name given up and taken again
 * by another AOI while both exist gets a fresh id. Ids stay unique.
 */
export class AoiRows {
  /** The id each name had last, and the name that holds each id now. */
  #idOf = new Map<string, number>()
  #holder = new Map<number, string>()
  #next = 1

  /** The AOIs in study order, each with its row id. */
  items<A extends { name: string }>(aois: readonly A[]): (A & { id: number })[] {
    const present = new Set(aois.map(a => nameKey(a.name)))
    const used = new Set<number>()
    return aois.map(aoi => {
      const key = nameKey(aoi.name)
      let id = this.#idOf.get(key)
      const holder = id === undefined ? undefined : this.#holder.get(id)
      if (id === undefined || used.has(id) || (holder !== undefined && holder !== key && present.has(holder))) {
        id = this.#next++
        this.#idOf.set(key, id)
      }
      used.add(id)
      this.#holder.set(id, key)
      return { ...aoi, id }
    })
  }

  /** After a done command: a renamed AOI's id follows its new name. `before`: the AOIs as they were. */
  carry(command: PlanCommand, before: readonly { name: string }[]): void {
    const moves =
      command.kind === 'rename' ? [{ from: command.aoi, to: command.to }] : command.kind === 'rename-names' ? renameByPattern(before, command.find, command.to).renamed : []
    for (const { from, to } of moves) {
      const id = this.#idOf.get(nameKey(from))
      if (id === undefined) continue
      this.#idOf.set(nameKey(to), id)
      this.#holder.set(id, nameKey(to))
    }
  }

  /** The saved selections as the rows they hold, in list order, and the names they keep that no AOI has. */
  selections(saved: readonly StoredSelection<string>[], items: readonly LibraryAoi[]): KitSelection[] {
    const absent = absentByName(items)
    return saved.map(g => {
      const keys = new Set(g.members.map(nameKey))
      return { id: g.id, name: g.name, rows: items.flatMap(i => (keys.has(nameKey(i.name)) ? [i.id] : [])), absent: absentNames(g.members, absent) }
    })
  }

  /**
   * The command with its rows named (an id naming no AOI names none, so the
   * planner refuses it). A selection change edits that selection only; a
   * saved member naming no AOI is kept as it is.
   * `aois` is read only by the commands that carry row ids.
   */
  named(command: LibraryCommand, aois: () => readonly LibraryAoi[], saved: readonly StoredSelection<string>[]): PlanCommand {
    if (command.kind !== 'rename' && command.kind !== 'join' && command.kind !== 'reorder' && command.kind !== 'selection') return command
    const items = aois()
    const name = (id: number) => items.find(i => i.id === id)?.name ?? ''
    switch (command.kind) {
      case 'rename':
        return { kind: 'rename', aoi: name(command.id), to: command.to }
      case 'join':
        return { kind: 'join', aois: command.ids.map(name), into: typeof command.into === 'number' ? name(command.into) : command.into, keep: command.keep === true }
      case 'reorder':
        return { kind: 'reorder', names: command.ids.map(name) }
      case 'selection': {
        const after = editSelections(saved, command.edit, rows => rows.map(name).filter(n => n !== ''), absentByName(items))
        return { kind: 'selection', after, undoLabel: command.undoLabel }
      }
    }
  }
}

const focus = (screen: FocusScreen, extra: Partial<Omit<Focus, 'screen'>> = {}): Focus => ({
  screen,
  stimulus: extra.stimulus ?? null,
  participant: extra.participant ?? null,
  selected: extra.selected ?? null,
  time: extra.time ?? null,
  flash: extra.flash ?? null,
})

const aoiFocus = (name: string, extra: Partial<Omit<Focus, 'screen'>> = {}) => focus({ kind: 'aoi', name }, { flash: name, ...extra })

const stimulusName = (stimuli: readonly LibraryStimulus[], id: StimulusId): string => stimuli.find(s => s.id === id)?.name ?? `Stimulus ${id}`

/** Checks a command against the study as the library reads it before the change, and names what it does. */
export function planCommand(command: PlanCommand, library: AoiLibraryData): Planned {
  const aois = library.items()
  const outlines = (stimulus: StimulusId, aoi: string) => library.outlines(stimulus, aoi)
  const ownerOf = (name: string, self: string | null) => nameOwner(aois, aoi => library.partNames(aoi), name, self)
  const refuse = (reason: string): Planned => ({ ok: false, reason })
  // What a command leaves out: it moves no fixation and renames nothing.
  const ok = (plan: Pick<Plan, 'undoLabel' | 'before' | 'after'> & Partial<Plan>): Planned => ({
    ok: true,
    plan: { subject: { before: null, after: null }, reach: [], rename: keep, flow: null, ...plan },
  })
  /** The account of an AOI that keeps its name, and the AOI its fixations go to. */
  const accountOf = (name: string, dest: string | null = null) => ({ subject: { before: name, after: name }, flow: { before: name, after: name, dest } })
  const aoiOf = (name: string) => findAoiIn(aois, name)

  switch (command.kind) {
    case 'create': {
      const name = writtenName(command.name)
      if (name === '') return refuse(REFUSE.noName)
      if (ownerOf(name, null)) return refuse(takenWords(name))
      return ok({
        undoLabel: 'New AOI',
        before: focus({ kind: 'list' }),
        after: aoiFocus(name, { stimulus: command.stimulus, selected: 0 }),
        subject: { before: null, after: name },
        reach: [command.stimulus],
        flow: { before: null, after: name, dest: null },
      })
    }
    case 'addOutline': {
      const aoi = aoiOf(command.aoi)
      if (!aoi) return refuse(REFUSE.noAoi(command.aoi))
      const index = outlines(command.stimulus, aoi.name).length
      return ok({
        undoLabel: 'Add outline',
        before: aoiFocus(aoi.name, { stimulus: command.stimulus }),
        after: aoiFocus(aoi.name, { stimulus: command.stimulus, selected: index }),
        ...accountOf(aoi.name),
        reach: [command.stimulus],
      })
    }
    case 'editOutline': {
      const aoi = aoiOf(command.aoi)
      if (!aoi) return refuse(REFUSE.noAoi(command.aoi))
      const edit = command.edit
      const removed = edit.kind === 'remove'
      // Undo seeks where the edit was made (a moved keyframe: where it was), Redo where it lands, only when the outline is bound to time before or after it (timed keys or hidden spans): a still outline's edit seeks nowhere.
      const track = outlines(command.stimulus, aoi.name).at(command.part)
      const change = track && 'timeUs' in edit ? changeOf(track, edit) : null
      const timed = change !== null && track !== undefined && (isTimeBound(track) || isTimeBound(applyChange(track, change)))
      const after = timed && 'timeUs' in edit ? edit.timeUs : null
      const before = timed && edit.kind === 'move-keyframe' ? edit.fromUs : after
      return ok({
        undoLabel: outlineEditVerb(edit),
        before: aoiFocus(aoi.name, { stimulus: command.stimulus, selected: command.part, time: before }),
        after: aoiFocus(aoi.name, { stimulus: command.stimulus, selected: removed ? null : command.part, time: after }),
        ...accountOf(aoi.name),
        reach: [command.stimulus],
      })
    }
    case 'copyOutline': {
      const aoi = aoiOf(command.aoi)
      if (!aoi) return refuse(REFUSE.noAoi(command.aoi))
      if (command.to.length === 0) return refuse(REFUSE.noStimulus)
      if (!outlines(command.from, aoi.name)[command.part]) return refuse(REFUSE.noOutline(outlineName(command.part)))
      if (command.to.includes(command.from)) return refuse(REFUSE.ownStimulus)
      // A tick always means a change: a target that has this outline already is never one.
      const there = command.to.length - copyGains(outlines, command).length
      if (there > 0) return refuse(REFUSE.alreadyThere(there))
      return ok({
        undoLabel: 'Copy',
        before: aoiFocus(aoi.name, { stimulus: command.from, selected: command.part }),
        after: aoiFocus(aoi.name, { stimulus: command.from, selected: command.part }),
        ...accountOf(aoi.name),
        reach: command.to,
      })
    }
    case 'moveOutline': {
      const aoi = aoiOf(command.aoi)
      if (!aoi) return refuse(REFUSE.noAoi(command.aoi))
      if (!outlines(command.stimulus, aoi.name)[command.part]) return refuse(REFUSE.noOutline(outlineName(command.part)))
      const name = writtenName(command.to)
      if (name === '') return refuse(REFUSE.noName)
      const target = aoiOf(name)
      if (target === aoi) return refuse(REFUSE.alreadyIn(outlineName(command.part), aoi.name))
      if (!target && ownerOf(name, null)) return refuse(takenWords(name))
      const to = target?.name ?? name
      return ok({
        undoLabel: 'Move',
        before: aoiFocus(aoi.name, { stimulus: command.stimulus, selected: command.part }),
        after: aoiFocus(to, { stimulus: command.stimulus, selected: target ? outlines(command.stimulus, target.name).length : 0 }),
        ...accountOf(aoi.name, to),
        reach: [command.stimulus],
      })
    }
    case 'rename': {
      const aoi = aoiOf(command.aoi)
      if (!aoi) return refuse(REFUSE.noAoi(command.aoi))
      const to = writtenName(command.to)
      if (to === '') return refuse(REFUSE.noName)
      if (to === aoi.name) return refuse(REFUSE.sameName(to))
      if (ownerOf(to, aoi.name)) return refuse(takenWords(to))
      return ok({
        undoLabel: 'Rename',
        before: aoiFocus(aoi.name),
        after: aoiFocus(to),
        subject: { before: aoi.name, after: to },
        rename: name => (same(name, aoi.name) ? to : name),
      })
    }
    case 'join': {
      const intoName = writtenName(command.into)
      if (command.keep && intoName === '') return refuse(REFUSE.noName)
      const into = aoiOf(intoName)
      // Only a join that keeps its AOIs may name a new AOI to count them.
      if (!into && (!command.keep || ownerOf(intoName, null))) return refuse(command.keep ? takenWords(intoName) : REFUSE.noAoi(command.into))
      const joining: LibraryAoi[] = []
      for (const name of command.aois) {
        const aoi = aoiOf(name)
        if (!aoi) return refuse(REFUSE.noAoi(name))
        if (aoi !== into && !joining.includes(aoi)) joining.push(aoi)
      }
      if (joining.length === 0) return refuse(REFUSE.joinItself(into?.name ?? intoName))
      const reach = [...new Set([...joining.flatMap(a => a.stimuli), ...(into?.stimuli ?? [])])].sort((a, b) => a - b)
      // The AOI that counts `aoi`, other than those the join changes.
      const keeperOf = (aoi: LibraryAoi) => aois.find(c => c !== into && !joining.includes(c) && c.keeps.some(n => same(n, aoi.name)))
      if (command.keep) {
        // One level only: a part counts no others, and the AOI that counts them is counted in none.
        const category = joining.find(a => a.keeps.length > 0)
        if (category) return refuse(REFUSE.keepsOthers(category.name))
        const keeper = into && keeperOf(into)
        if (into && keeper) return refuse(REFUSE.isKept(into.name, keeper.name))
        const kept = into?.keeps ?? []
        if (into && joining.every(a => kept.some(n => same(n, a.name)))) return refuse(REFUSE.alreadyIn(joining[0].name, into.name))
        const target = into?.name ?? intoName
        return ok({
          undoLabel: 'Join',
          before: joining.length === 1 ? aoiFocus(joining[0].name) : focus({ kind: 'list' }),
          after: aoiFocus(target),
          subject: { before: into?.name ?? null, after: target },
          reach,
          flow: { before: into?.name ?? null, after: target, dest: null },
        })
      }
      if (!into) return refuse(REFUSE.noAoi(command.into))
      // The joined AOI counts what all of them counted: it may then not be counted in another.
      const category = [into, ...joining].find(a => a.keeps.length > 0)
      const keptOne = [into, ...joining].find(a => keeperOf(a) !== undefined)
      const keeper = keptOne && keeperOf(keptOne)
      if (category && keptOne && keeper) return refuse(keptOne === into ? REFUSE.keepsOthers(category.name) : REFUSE.isKept(keptOne.name, keeper.name))
      // An AOI that counts some of the joined ones and the target but not all would gain or lose fixations: its numbers would change.
      const joined = [into, ...joining]
      for (const c of aois) {
        if (joined.includes(c)) continue
        const counted = joined.filter(a => c.keeps.some(n => same(n, a.name)))
        if (counted.length > 0 && counted.length < joined.length) return refuse(REFUSE.isKept(counted[0].name, c.name))
      }
      // Rows stay by name, so the Check says what the AOI it joins gains.
      if (joining.length === 1) {
        const aoi = joining[0]
        return ok({
          undoLabel: 'Join',
          before: aoiFocus(aoi.name),
          after: aoiFocus(into.name),
          subject: { before: into.name, after: into.name },
          reach,
          flow: { before: aoi.name, after: null, dest: into.name },
        })
      }
      // Several: the account is on the AOI they join, the fixations it gains.
      return ok({
        undoLabel: 'Join',
        before: focus({ kind: 'list' }),
        after: aoiFocus(into.name),
        ...accountOf(into.name),
        reach,
      })
    }
    case 'unkeep': {
      const aoi = aoiOf(command.aoi)
      if (!aoi) return refuse(REFUSE.noAoi(command.aoi))
      const part = aoiOf(command.part)
      if (!part) return refuse(REFUSE.noAoi(command.part))
      if (!aoi.keeps.some(n => same(n, part.name))) return refuse(REFUSE.notApplied)
      return ok({
        undoLabel: 'Own AOI',
        before: aoiFocus(aoi.name),
        after: aoiFocus(aoi.name),
        ...accountOf(aoi.name),
        reach: part.stimuli,
      })
    }
    case 'copyToPeople': {
      const aoi = aoiOf(command.aoi)
      if (!aoi) return refuse(REFUSE.noAoi(command.aoi))
      if (command.to.length === 0) return refuse(REFUSE.noParticipant)
      if (!library.screenOutlines(command.stimulus, command.from, aoi.name)[command.part]) return refuse(REFUSE.noOutline(outlineName(command.part)))
      if (command.to.includes(command.from)) return refuse(REFUSE.ownParticipant)
      const screens = library.screens(command.stimulus)
      if (command.to.some(p => !screens.some(s => s.participant === p))) return refuse(REFUSE.noScreen)
      if (library.peopleGains(command.stimulus, aoi.name, command.from, command.part, command.to).length < command.to.length) return refuse(REFUSE.alreadyThereFor(command.to.length))
      const at = aoiFocus(aoi.name, { stimulus: command.stimulus, participant: command.from, selected: command.part })
      return ok({
        undoLabel: 'Copy',
        before: at,
        after: at,
        ...accountOf(aoi.name),
        reach: [command.stimulus],
      })
    }
    case 'looksRight': {
      if (library.unchecked(command.stimulus, command.participant).length === 0) return refuse(REFUSE.nothingUnchecked)
      // A look needs something to look at.
      if (!library.screens(command.stimulus).some(s => s.participant === command.participant && s.video)) return refuse(REFUSE.noVideoToCheck)
      const at = focus({ kind: 'list' }, { stimulus: command.stimulus, participant: command.participant })
      return ok({ undoLabel: 'Looks right', before: at, after: at })
    }
    case 'recolor': {
      const aoi = aoiOf(command.aoi)
      if (!aoi) return refuse(REFUSE.noAoi(command.aoi))
      if (aoi.color.toLowerCase() === command.color.toLowerCase()) return refuse(REFUSE.sameColour(aoi.name))
      return ok({
        undoLabel: 'Colour change',
        before: aoiFocus(aoi.name),
        after: aoiFocus(aoi.name),
      })
    }
    case 'reorder': {
      const current = aois.map(a => a.name)
      const names = command.names
      const listed = new Set(names.map(nameKey))
      if (names.length !== current.length || current.some(n => !listed.has(nameKey(n)))) return refuse(REFUSE.orderIncomplete)
      const moved = names.find((n, i) => !same(current[i], n))
      if (moved === undefined) return refuse(REFUSE.sameOrder)
      return ok({
        undoLabel: 'Change order',
        before: focus({ kind: 'list' }, { flash: moved }),
        after: focus({ kind: 'list' }, { flash: moved }),
        // A fixation counts in every AOI that covers it: the order moves none.
      })
    }
    case 'setCountBy': {
      const aoi = aoiOf(command.aoi)
      if (!aoi) return refuse(REFUSE.noAoi(command.aoi))
      if (aoi.countBy === command.countBy) return refuse(REFUSE.sameRule(aoi.name))
      return ok({
        undoLabel: 'Counting switch',
        before: aoiFocus(aoi.name),
        after: aoiFocus(aoi.name),
        ...accountOf(aoi.name),
        reach: aoi.stimuli,
      })
    }
    case 'separate': {
      const aoi = aoiOf(command.aoi)
      if (!aoi) return refuse(REFUSE.noAoi(command.aoi))
      const where = stimulusName(library.stimuli(), command.stimulus)
      if (!aoi.stimuli.includes(command.stimulus)) return refuse(REFUSE.notOn(aoi.name, where))
      const name = writtenName(command.name)
      if (name === '') return refuse(REFUSE.noName)
      if (ownerOf(name, null)) return refuse(takenWords(name))
      return ok({
        undoLabel: 'Own AOI',
        before: aoiFocus(aoi.name, { stimulus: command.stimulus }),
        after: aoiFocus(name, { stimulus: command.stimulus }),
        ...accountOf(aoi.name, name),
        reach: [command.stimulus],
      })
    }
    case 'movePart': {
      // From null: a name in the file that points at no AOI (its AOI was deleted); its fixations come from No AOI.
      const from = command.from === null ? null : aoiOf(command.from)
      if (command.from !== null && !from) return refuse(REFUSE.noAoi(command.from))
      const name = writtenName(command.to)
      if (name === '') return refuse(REFUSE.noName)
      const target = aoiOf(name)
      if (from && target === from) return refuse(REFUSE.alreadyIn(command.part, from.name))
      if (!target && ownerOf(name, from?.name ?? null)) return refuse(takenWords(name))
      const to = target?.name ?? name
      if (!from) {
        const noAoi = focus({ kind: 'bucket', bucket: 'no-aoi' })
        return ok({
          undoLabel: 'Move',
          before: noAoi,
          after: aoiFocus(to),
          subject: { before: null, after: to },
          reach: library.stimuli().map(s => s.id),
          flow: { before: null, after: to, dest: null },
        })
      }
      return ok({
        undoLabel: 'Move',
        before: aoiFocus(from.name),
        after: aoiFocus(from.name, { flash: to }),
        ...accountOf(from.name, to),
        reach: from.stimuli,
      })
    }
    case 'deleteAoi': {
      const aoi = aoiOf(command.aoi)
      if (!aoi) return refuse(REFUSE.noAoi(command.aoi))
      return ok({
        undoLabel: 'Delete',
        before: aoiFocus(aoi.name),
        after: focus({ kind: 'list' }),
        subject: { before: aoi.name, after: null },
        reach: aoi.stimuli,
        rename: name => (same(name, aoi.name) ? null : name),
        flow: { before: aoi.name, after: null, dest: null },
      })
    }
    case 'rename-names': {
      const result = renameByPattern(aois, command.find, command.to)
      if (result.moves.length === 0) {
        return refuse(result.problem ?? (namePattern(command.find) ? REFUSE.noMatch : REFUSE.noPattern))
      }
      const map = new Map(result.moves.map(r => [nameKey(r.row.name), r.to] as const))
      return ok({
        undoLabel: 'Rename or join',
        before: focus({ kind: 'list' }),
        after: focus({ kind: 'list' }),
        rename: name => map.get(nameKey(name)) ?? name,
      })
    }
    case 'selection':
      if (!command.after.ok) return refuse(command.after.reason)
      return ok({ undoLabel: command.undoLabel, before: focus({ kind: 'list' }), after: focus({ kind: 'list' }) })
    case 'renameNoAoi': {
      const name = writtenName(command.name)
      if (name === '') return refuse(REFUSE.noName)
      if (ownerOf(name, null)) return refuse(takenWords(name))
      const noAoi = library.noAoi()
      const renamed = name !== noAoi.name
      if (!renamed && command.color.toLowerCase() === noAoi.color.toLowerCase()) return refuse(REFUSE.unchanged(name))
      return ok({
        undoLabel: renamed ? 'Rename' : 'Colour change',
        before: focus({ kind: 'bucket', bucket: 'no-aoi' }),
        after: focus({ kind: 'bucket', bucket: 'no-aoi' }),
      })
    }
  }
}

/**
 * The stimuli of `to` where the AOI has no outline the same as outline
 * `part` on `from` yet: the ones a copy can add it to. A copy only adds, and
 * never stacks the same outline twice.
 */
export function copyGains(
  outlines: (stimulus: StimulusId, aoi: string) => readonly Track[],
  command: { aoi: string; from: StimulusId; part: number; to: readonly StimulusId[] }
): StimulusId[] {
  const source = outlines(command.from, command.aoi)[command.part]
  if (!source) return []
  return command.to.filter(s => !outlines(s, command.aoi).some(o => sameTrack(o, source)))
}

/** What the notice table reads of the study before a command (names as they are, counts of a rename by name). */
export function noticeStudyOf(study: { aois: readonly LibraryAoi[]; stimuli: readonly LibraryStimulus[] }): NoticeStudy {
  return {
    aoiName: name => findAoiIn(study.aois, name)?.name ?? name,
    stimulusName: id => stimulusName(study.stimuli, id),
    patternCounts: (find, to) => {
      const result = renameByPattern(study.aois, find, to)
      const results = new Set(result.moves.map(m => nameKey(m.to))).size
      return { changed: result.moves.length, results, joins: result.joined.length > 0 }
    },
  }
}

/** Whether a fixation counts in the AOI `name` (null: in none). */
const countsFor = (hit: Hit, name: string | null): boolean => name !== null && hit !== 'skip' && hit !== 'outside' && hit.some(n => same(n, name))

/**
 * Measures an Effect: fed every fixation on the reached stimuli with where
 * it counts before and after the change, it lists what moved. Selections
 * are compared by member only.
 */
export class EffectBuilder {
  private readonly selections: EffectSelection[]
  private readonly gained: number[] = []
  private readonly lost: number[] = []
  private readonly perStimulus = new Map<StimulusId, { before: number; after: number }>()
  private readonly goes = new Map<string, FlowRow>()
  private readonly comes = new Map<string, FlowRow>()
  private goesTotal = 0
  private comesTotal = 0
  private goesOverlap = false
  private comesOverlap = false
  private keptElsewhere = 0
  private readonly notCounted = new Map<StimulusId, number>()

  constructor(
    private readonly plan: Plan,
    selectionsBefore: readonly StoredSelection<string>[],
    selectionsAfter: readonly StoredSelection<string>[],
    private readonly noAoiName: string
  ) {
    const rename = plan.rename
    this.selections = selectionsAfter.flatMap(after => {
      const before = selectionsBefore.find(g => g.id === after.id)
      if (!before) return []
      const was = before.members.flatMap(m => {
        const to = rename(m)
        return to === null ? [] : [to]
      })
      const added = after.members.filter(m => !was.some(x => same(x, m)))
      const removed = before.members.filter(m => {
        const to = rename(m)
        return to === null || !after.members.some(x => same(x, to))
      })
      return added.length > 0 || removed.length > 0 ? [{ name: after.name, added, removed }] : []
    })
  }

  add(stimulus: StimulusId, key: number, before: Hit, after: Hit): void {
    const inBefore = countsFor(before, this.plan.subject.before)
    const inAfter = countsFor(after, this.plan.subject.after)
    if (inAfter && !inBefore) this.gained.push(key)
    if (inBefore && !inAfter) this.lost.push(key)
    this.account(stimulus, before, after)
    if (inBefore || inAfter) {
      const s = this.perStimulus.get(stimulus) ?? { before: 0, after: 0 }
      if (inBefore) s.before++
      if (inAfter) s.after++
      this.perStimulus.set(stimulus, s)
    }
  }

  /** One row of a side, keyed by kind and name. */
  private flowRow(side: Map<string, FlowRow>, kind: FlowRow['kind'], name: string): void {
    const key = `${kind}\u0000${nameKey(name)}`
    const row = side.get(key)
    if (row) row.fixations++
    else side.set(key, { kind, name, fixations: 1 })
  }

  /**
   * The flow on the focus object: a fixation it loses goes where it counts
   * after (the destination AOI, the AOIs that keep it, No AOI, Outside, or
   * Not counted); a fixation it gains comes from where it counted before.
   */
  private account(stimulus: StimulusId, before: Hit, after: Hit): void {
    const flow = this.plan.flow
    if (!flow) return
    const { rename } = this.plan
    const inBefore = countsFor(before, flow.before)
    const inAfter = countsFor(after, flow.after)
    if (inBefore && !inAfter) {
      this.goesTotal++
      if (after === 'skip') {
        this.flowRow(this.goes, 'not-counted', 'Not counted')
        this.notCounted.set(stimulus, (this.notCounted.get(stimulus) ?? 0) + 1)
      } else if (after === 'outside') this.flowRow(this.goes, 'outside', 'Outside the stimulus')
      else if (after.length === 0) this.flowRow(this.goes, 'no-aoi', this.noAoiName)
      else {
        let rows = 0
        let elsewhere = false
        for (const name of after) {
          if (flow.dest !== null && same(name, flow.dest)) this.flowRow(this.goes, 'aoi', name)
          else {
            this.flowRow(this.goes, 'also', name)
            elsewhere = true
          }
          rows++
        }
        if (elsewhere) this.keptElsewhere++
        if (rows > 1) this.goesOverlap = true
      }
    }
    if (inAfter && !inBefore) {
      this.comesTotal++
      if (before === 'skip') this.flowRow(this.comes, 'not-counted', 'Not counted')
      else if (before === 'outside') this.flowRow(this.comes, 'outside', 'Outside the stimulus')
      else if (before.length === 0) this.flowRow(this.comes, 'no-aoi', this.noAoiName)
      else {
        let rows = 0
        for (const name of before) {
          const now = rename(name) ?? name
          if (countsFor(after, now)) this.flowRow(this.comes, 'also', now)
          else this.flowRow(this.comes, 'aoi', now)
          rows++
        }
        if (rows > 1) this.comesOverlap = true
      }
    }
  }

  private flow(): Flow | null {
    if (!this.plan.flow) return null
    // Destinations first, then where they stay through overlap, then the buckets.
    const order: Record<FlowRow['kind'], number> = { aoi: 0, also: 1, 'no-aoi': 2, outside: 3, 'not-counted': 4 }
    const sorted = (side: Map<string, FlowRow>) => [...side.values()].sort((a, b) => order[a.kind] - order[b.kind] || b.fixations - a.fixations)
    return {
      goes: { total: this.goesTotal, rows: sorted(this.goes), overlap: this.goesOverlap },
      comes: { total: this.comesTotal, rows: sorted(this.comes), overlap: this.comesOverlap },
      keptElsewhere: this.keptElsewhere,
      notCounted: [...this.notCounted].map(([stimulus, fixations]) => ({ stimulus, fixations })),
    }
  }

  finish(): Effect {
    return {
      selections: this.selections,
      keys: { gained: this.gained, lost: this.lost },
      perStimulus: [...this.perStimulus].filter(([, n]) => n.before !== n.after).map(([stimulus, n]) => ({ stimulus, ...n })),
      flow: this.flow(),
    }
  }
}
