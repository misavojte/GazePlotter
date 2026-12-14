import { getContext, setContext } from 'svelte'
import Trash2 from 'lucide-svelte/icons/trash-2'
import type { Bucket, Focus, LibraryAoi, LibraryCommand, LibraryData, LibraryStimulus, OutlineEdit, Outcome, StimulusId } from './libraryData'
import { findAoiIn, nameOwner, noticeStudyOf } from '$lib/data/library/commands'
import { freeName } from '$lib/data/library/namedItems'
import { noticeOf, spokenOf, paletteSwatches, REFUSE } from '$lib/data/library/words'
import { nameKey } from '$lib/data/parts/table'
import { CONFIRM_MS } from '$lib/shared/motion'
import { VideoPlayer } from '$lib/shared/videoPlayer.svelte'
import { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'
import type { KitHistoryStep } from '../kit/libraryData'
import type { TakenStep } from '$lib/data/library/stepLog'
import type { TaskSteps } from '$lib/workspace/commands/historyRouter.svelte'
import { isKitTask, LibraryUi, type ChangeWords, type KitTask, type Notices } from '../kit/libraryUi.svelte'
import type { PageLink } from '../kit/PageLinks.svelte'
import { afterDraw, afterUndraw, isSketch, redrawBlock, sketch, withCorner, withCornerAgain, withoutCorner, withTool, type SketchTask, type Task, type Tool } from './steps'
import type { OutlineShape } from '$lib/data/types'
import type { Track } from '$lib/data/hits/types'
import { isShownAt, isStill, keyIndexAt, keyShape, stillTrack } from '$lib/data/aois/outlines'
import { fittedPolygon, shapeCrosses } from '$lib/data/aois/shape'
import { clock } from '$lib/data/library/format'
import { writtenName } from '$lib/data/parts/table'

/**
 * What the AOI library shows beyond the kit's LibraryUi (the list, saved
 * selections, Join and Rename several, run, Undo, notices and the live
 * region, all the kit's; an AOI's page is the kit's item page): the open
 * stimulus, a screen of its own (a bucket), the task,
 * the selected outline and its
 * page, the colour being picked, the playhead and the pulse on committed
 * outlines. The AOI's notices and spoken words come from the NOTICE
 * table in words.ts.
 *
 * The list holds no selection: a click on a row, or a press on its outline
 * on the picture, opens its AOI page in place of the list, nothing else.
 */

/** A screen of the library's own over the list: a bucket's page (one definition and its fact rows). */
export type Screen = { kind: 'bucket'; bucket: Bucket }

/** The pulse on outlines after a commit. */
export interface Confirm {
  id: number
  aoi: string
  stimulus: StimulusId
  /** Outline indexes to pulse; empty: all of the AOI's outlines here. */
  parts: readonly number[]
}

export class AoiLibraryUi extends LibraryUi<LibraryAoi, LibraryCommand, Task, Outcome, Focus, LibraryData, Screen> {
  scope = $state<StimulusId | null>(null)
  /** The shape picked last in a drawing task: the next one starts with it. */
  lastTool = $state<Tool | null>(null)
  /** A colour being picked, shown live on the picture before it commits: for an AOI, or a new one (null). */
  colorPreview = $state.raw<{ subject: string | null; color: string } | null>(null)
  /** The selected outline of the open AOI on the open stimulus: it carries handles on the picture. */
  selected = $state<number | null>(null)
  /** Whether the selected outline's page is open (only after the user's own tap on it). */
  outlinePage = $state(false)
  /**
   * Corners mode: the polygon whose corners show instead of its frame (by
   * {@link editKey}), and its selected corner. Another outline, or one that
   * takes this one's index after a deletion, has another key and shows its
   * frame.
   */
  cornerMode = $state.raw<{ key: string; corner: number | null } | null>(null)
  /** The AOI whose row the pointer is over: its outlines light up. */
  hovered = $state<string | null>(null)
  /** The open video's playhead and picture. */
  readonly player = new VideoPlayer({
    blob: () => {
      void this.version
      return this.isVideo && this.scope !== null ? this.data.media(this.scope) : null
    },
    frameUs: () => this.stimulus?.media?.frameDurationUs ?? 40_000,
    durationUs: () => this.stimulus?.media?.durationUs ?? null,
    startUs: () => this.stimulus?.media?.startUs ?? 0,
  })
  confirm = $state.raw<Confirm | null>(null)
  /** The AOI (row id) whose page shows its counting rule open: by its Change, or by a Counted by door elsewhere. */
  ruleOpen = $state<number | null>(null)
  /** Opens where a picture or video is attached to a stimulus (the host's Stimuli library). */
  onattach: ((stimulus: StimulusId) => void) | null = null
  /** Opens another stimulus (the host's stimulus picker); without a host the library switches itself. */
  onstimulus: ((stimulus: StimulusId | null) => void) | null = null
  /** Object URLs for the media Blobs, one per Blob, released on dispose or when the Blob changes. */
  #urls = new Map<StimulusId, { blob: Blob; url: string }>()
  #confirmTimer: ReturnType<typeof setTimeout> | undefined
  #pulses = 0

  /**
   * On a stimulus that shows each participant's own video: whose screen is
   * open; null: All participants (every participant's lane). The data draws
   * on the screen open, or the first participant's on All participants.
   */
  viewer = $state<number | null>(null)

  constructor(data: LibraryData, scope: StimulusId | null, notices: Notices, reservedIds: () => Iterable<number> = () => [], away: (step: TakenStep) => void = () => {}) {
    super(data, notices, reservedIds, away)
    this.scope = scope
    data.viewing = () => this.viewer
  }

  // ── Reads, each following the data's version ──────────────────────────────

  readonly stimuli = $derived.by((): readonly LibraryStimulus[] => {
    void this.version
    return this.data.stimuli()
  })

  /** An AOI's own link after Join into another, on its page and its row's right-click: Delete it (at once, with Undo). */
  deleteLink(aoi: LibraryAoi): PageLink {
    return { label: `Delete ${aoi.name}`, icon: Trash2, danger: true, onclick: () => this.run({ kind: 'deleteAoi', aoi: aoi.name }) }
  }

  /** The AOI a name names (one `nameKey`), or null. */
  aoiNamed(name: string): LibraryAoi | null {
    return findAoiIn(this.items, name)
  }

  /** The row id of an AOI name, or null when no AOI has it. */
  rowOf(name: string): number | null {
    return this.aoiNamed(name)?.id ?? null
  }

  readonly numbers = $derived.by(() => {
    void this.version
    return this.data.numbers(this.scope)
  })

  readonly numbersAll = $derived.by(() => {
    void this.version
    return this.data.numbers(null)
  })

  readonly noAoi = $derived.by(() => {
    void this.version
    return this.data.noAoi()
  })

  readonly software = $derived.by(() => {
    void this.version
    return this.data.importedFrom()
  })

  readonly stimulus = $derived<LibraryStimulus | null>(
    this.scope === null ? null : (this.stimuli.find(s => s.id === this.scope) ?? null)
  )

  readonly isVideo = $derived(this.stimulus?.media?.kind === 'video')

  /** The participants with their own screen on the open stimulus, in study order; empty where it shows one screen for everyone. */
  readonly screens = $derived.by((): readonly { participant: number; name: string; video: boolean }[] => {
    void this.version
    return this.scope === null ? [] : this.data.screens(this.scope)
  })

  /**
   * The participant whose own screen the stage shows; null on a stimulus
   * with one screen for everyone, and on All participants. A drawing or an
   * outline's page needs a screen: on All participants, the one its
   * outlines go on (`viewedOn`).
   */
  readonly onScreen = $derived.by((): number | null => {
    if (this.screens.length === 0 || this.scope === null) return null
    if (this.viewer !== null && this.screens.some(s => s.participant === this.viewer)) return this.viewer
    return this.sketchTask !== null || this.outlinePage ? this.data.viewedOn(this.scope) : null
  })

  /** On All participants: every participant's lane, with the open AOI's shown time and checks. */
  readonly lanes = $derived.by(() => {
    void this.version
    return this.scope === null || this.screens.length === 0 ? [] : this.data.lanes(this.scope, this.openAoi?.name ?? null)
  })

  /** The AOIs with copies not looked at on the screen open. */
  readonly toCheck = $derived.by((): readonly string[] => {
    void this.version
    return this.scope === null || this.onScreen === null ? [] : this.data.unchecked(this.scope, this.onScreen)
  })

  /** The clicks of the participant whose screen is open, µs: the video bar marks them, and C goes to the frame after the next. */
  readonly clicks = $derived.by((): readonly number[] => {
    void this.version
    return this.scope === null || this.onScreen === null ? [] : this.data.clicks(this.scope, this.onScreen)
  })

  /** Opens a participant's own screen, or All participants (null). */
  view(participant: number | null) {
    this.viewer = participant
    this.keep(null)
  }

  /**
   * Looks right: the copies on the screen open were looked at. Then the next
   * participant, in study order, with copies not looked at opens; with none
   * left, the screen stays.
   */
  looksRight() {
    const stimulus = this.scope
    const at = this.onScreen
    if (stimulus === null || at === null) return
    if (!this.run({ kind: 'looksRight', stimulus, participant: at }, { stay: true }).ok) return
    const order = this.screens.map(s => s.participant)
    const from = order.indexOf(at)
    const next = [...order.slice(from + 1), ...order.slice(0, from)].find(p => this.data.unchecked(stimulus, p).length > 0)
    if (next !== undefined) this.view(next)
  }

  // ── The running step task: its names, and the command its Check previews and its commit runs ──

  /** The running step task (New AOI, Add outline, Own AOI, Copy, Move); null with none, or with the kit's Join and Rename several. */
  get stepTask(): Task | null {
    const t = this.task
    return t === null || isKitTask(t) ? null : t
  }

  /**
   * The names the running task asks for: the name typed, as it will be
   * written; Move's own AOI's name (a name in the file keeps its own when
   * free, else gains a number, 3.25; an outline's is the one typed); and the
   * AOI already holding the typed name, when a new AOI would take it.
   */
  readonly taskNames = $derived.by(() => {
    const t = this.stepTask
    const typed = writtenName(t?.kind === 'new-aoi' || t?.kind === 'separate' || t?.kind === 'move' ? t.name : '')
    const movingName = t?.kind === 'move' && t.moving.kind === 'name' ? t.moving.name : null
    const movingOutline = t?.kind === 'move' && t.moving.kind === 'outline'
    const own = movingName !== null && t?.kind === 'move' ? this.freeName(movingName, t.aoi) : movingOutline ? typed : ''
    const asksNew = t?.kind === 'new-aoi' || t?.kind === 'separate' || movingOutline
    return { typed, own, taken: typed !== '' && asksNew ? this.ownerOf(typed, null) : null }
  })

  /** The command the running task commits (null: not answered yet, or a drawing task, which committed as it drew). */
  readonly taskCommand = $derived.by((): LibraryCommand | null => {
    const t = this.stepTask
    if (t === null) return null
    const { typed, own, taken } = this.taskNames
    switch (t.kind) {
      case 'new-aoi':
      case 'outline':
        return null
      case 'copy':
        if (t.ticked.length === 0) return null
        return t.participant === null
          ? { kind: 'copyOutline', aoi: t.aoi, from: t.from, part: t.part, to: [...t.ticked] }
          : { kind: 'copyToPeople', aoi: t.aoi, stimulus: t.from, from: t.participant, part: t.part, to: [...t.ticked] }
      case 'separate':
        return typed && !taken ? { kind: 'separate', aoi: t.aoi, stimulus: t.stimulus, name: typed, color: null } : null
      case 'move': {
        const choice = t.choice
        if (!choice) return null
        const to = choice.kind === 'into' ? choice.aoi : own
        if (t.moving.kind === 'name') return { kind: 'movePart', part: t.moving.name, from: t.aoi, to, color: null }
        if (t.aoi === null || (choice.kind === 'own' && (to === '' || taken))) return null
        return { kind: 'moveOutline', aoi: t.aoi, stimulus: t.moving.stimulus, part: t.moving.index, to, color: null }
      }
    }
  })

  /** The data's preview of {@link taskCommand}: every number of the Check. */
  readonly taskPreview = $derived.by((): Outcome | null => {
    void this.version
    const c = this.taskCommand
    return c ? this.data.preview(c) : null
  })

  /** Gained and lost fixations (dataset rows) ringed on the picture while the running task's Check is open. */
  readonly rings = $derived.by((): { gained: ReadonlySet<number>; lost: ReadonlySet<number> } | null => {
    const p = this.taskPreview
    if (this.stepTask?.place.open !== 'check' || !p?.ok) return null
    return { gained: new Set(p.effect.keys.gained), lost: new Set(p.effect.keys.lost) }
  })

  /** The AOI whose page is open (its outline page too); null on the list and a bucket. */
  readonly openAoi = $derived<LibraryAoi | null>(this.pageOpen && this.screen === null ? this.shown : null)

  /** The open AOI's hits per stimulus (file marks, outlines), for the stimuli grid. */
  readonly openHits = $derived.by(() => {
    void this.version
    const open = this.openAoi
    return open ? this.data.hitsOn(open.name) : null
  })
  /** Whether any stimulus carries gaze X and Y (the band's file or stimulus words). */
  readonly anyGaze = $derived(this.stimuli.some(s => s.hasGazePositions))

  stimulusName = (id: StimulusId) => this.stimuli.find(s => s.id === id)?.name ?? `Stimulus ${id}`

  /** The AOI other than `self` that holds a name, as its own name or as the name of one of its parts. */
  ownerOf(name: string, self: string | null) {
    void this.version
    const names = new Map<string, string[]>()
    const partNames = (aoi: string) => {
      let got = names.get(aoi)
      if (!got) {
        got = this.data.parts(aoi).map(part => part.name)
        names.set(aoi, got)
      }
      return got
    }
    return nameOwner(this.items, partNames, name, self)
  }

  /** A rename to a name another AOI holds, as its own or as an imported name, is a join. */
  protected override takenBy(id: number, name: string): LibraryAoi | null {
    return this.ownerOf(name, this.item(id)?.name ?? null)?.aoi ?? null
  }

  /** A free name for a new AOI: `base`, else "base 2", "base 3", ... (`self`'s imported names do not count). */
  freeName(base: string, self: string | null = null): string {
    return freeName(base, name => this.ownerOf(name, self) !== null || (self !== null && this.aoiNamed(name) !== null))
  }

  /** The colour picker of `subject` (null: No AOI): each palette colour, with which other AOI uses it ("Product B", "3 AOIs"). */
  swatchesFor(subject: string | null) {
    return paletteSwatches(subject === null ? this.items : this.items.filter(a => nameKey(a.name) !== nameKey(subject)), 'AOIs')
  }

  /** The colour being picked for `subject`, shown live on the picture; null ends it. */
  previewColor(subject: string | null, color: string | null) {
    this.colorPreview = color === null ? null : { subject, color }
  }

  /** The picture's address, or null when it has none. */
  mediaUrl(stimulus: StimulusId): string | null {
    void this.version
    const blob = this.data.media(stimulus)
    const cached = this.#urls.get(stimulus)
    if (cached && cached.blob === blob) return cached.url
    if (cached) URL.revokeObjectURL(cached.url)
    this.#urls.delete(stimulus)
    if (!blob) return null
    const url = URL.createObjectURL(blob)
    this.#urls.set(stimulus, { blob, url })
    return url
  }

  /** Stops the player and releases the object URLs and timers when the library closes. */
  dispose() {
    this.player.release()
    for (const { url } of this.#urls.values()) URL.revokeObjectURL(url)
    this.#urls.clear()
    clearTimeout(this.#confirmTimer)
  }

  // ── Navigation ─────────────────────────────────────────────────────────────

  /** Leaving a screen (a row opened, a page's back): what belonged to it goes. */
  protected override moveOn() {
    super.moveOn()
    this.selections.close()
    this.leaveTask()
    this.ruleOpen = null
    this.selected = null
    this.outlinePage = false
  }

  /** Opens another stimulus: the host's picker follows (one scope). Nothing starts there: the user sees where they are first. */
  showStimulus(stimulus: StimulusId | null) {
    if (this.onstimulus) this.onstimulus(stimulus)
    else this.follow(stimulus)
  }

  /**
   * The open stimulus changed (the host's picker, a tile, a landing): the
   * screen stays, so an AOI page shows that AOI on the new stimulus. A
   * running task stays open with its answers (3.12); a task bound to one
   * stimulus draws and acts only there. What belongs to the old stimulus
   * goes: the selection. The playhead starts at `timeUs`: 0:00 on the user's
   * own switch, the step's time on an Undo or Redo landing there.
   */
  follow(scope: StimulusId | null, timeUs = 0) {
    if (scope === this.scope) return
    this.scope = scope
    this.selected = null
    this.outlinePage = false
    this.player.seek(timeUs)
  }

  /** New AOI: name, draw, done. */
  newAoi(stimulus: StimulusId | null) {
    this.start({ kind: 'new-aoi', stimulus, name: '', aoi: null, place: new StepPlace(), ...sketch(this.lastTool) })
  }

  /** Add outline (draw, done), or `redraw` a still one in any shape, starting on its own; a moving one, or one hidden at the playhead, is refused. */
  addOutline(aoi: string, stimulus: StimulusId, redraw: number | null = null) {
    const old = redraw === null ? undefined : this.data.outlines(stimulus, aoi)[redraw]
    if (old && !this.canRedraw(old)) return
    this.start({ kind: 'outline', aoi, stimulus, redraw, place: new StepPlace(), ...sketch(old?.kind ?? this.lastTool) })
  }

  /** Whether still outline `t` can be redrawn at the playhead; refused (with its reason) when hidden there or moving. */
  private canRedraw(t: Track): boolean {
    const block = redrawBlock(t, this.editUs)
    if (block === 'hidden') this.refuse(REFUSE.hiddenHere(clock(this.editUs)))
    return block === null
  }

  /** The shape picked in a drawing task's Draw step: remembered for the next drawing. */
  pickTool(task: SketchTask, tool: Tool) {
    this.lastTool = tool
    this.task = withTool(task, tool)
  }

  /** New AOI's name, typed before drawing. */
  nameNew(name: string) {
    const task = this.task
    if (task?.kind === 'new-aoi') this.task = { ...task, name }
  }

  /** The running drawing task, or null. */
  get sketchTask(): SketchTask | null {
    return isSketch(this.task) ? this.task : null
  }

  /** A polygon corner placed in the running drawing task: an undo step of the task's own. */
  placeCorner(x: number, y: number) {
    const task = this.sketchTask
    if (task && task.drawn === null) this.task = withCorner(task, x, y)
  }

  /**
   * The drawing task's outline is drawn: it is committed at once as one
   * undo step (New AOI creates its AOI with it), selected and pulsed. Every
   * later edit is a step of its own; Undo of this one returns to Draw.
   */
  draw(shape: OutlineShape): boolean {
    const task = this.sketchTask
    const s = task?.stimulus ?? null
    if (!task || task.drawn !== null || s === null) return false
    let command: LibraryCommand
    let aoi: string
    let part: number
    if (task.kind === 'new-aoi') {
      aoi = writtenName(task.name)
      part = 0
      command = { kind: 'create', name: aoi, stimulus: s, part: stillTrack(shape), color: null }
    } else if (task.redraw === null) {
      aoi = task.aoi
      part = this.data.outlines(s, aoi).length
      command = { kind: 'addOutline', aoi, stimulus: s, part: stillTrack(shape) }
    } else {
      aoi = task.aoi
      part = task.redraw
      const old = this.data.outlines(s, aoi)[part]
      // The playhead may have moved into a hidden span since Redraw: drawn there, the outline would vanish.
      if (!old || !this.canRedraw(old)) return false
      // The still outline is the drawn one everywhere, its hidden spans kept.
      command = { kind: 'editOutline', aoi, stimulus: s, part, edit: { kind: 'redraw', outline: { ...stillTrack(shape), hidden: Float64Array.from(old.hidden) } } }
    }
    const outcome = this.run(command, { stay: true })
    const step = this.data.history.undoHead()
    if (!outcome.ok || step === null) return false
    if (task.kind === 'new-aoi' && outcome.focus.selected !== null) part = outcome.focus.selected
    this.task = afterDraw(task, { step, aoi, part })
    this.keep(part)
    this.confirmOutline(aoi, s, [part])
    return true
  }

  /** The polygon placed so far is closed and drawn (three corners at least), in its fitted frame. True when drawn. */
  closePolygon(): boolean {
    const task = this.sketchTask
    if (!task || task.drawn !== null || task.tool !== 'polygon' || task.corners.length < 6) return false
    return this.draw(fittedPolygon(task.corners))
  }

  /**
   * Done: the drawing task ends, keeping every step; its AOI's page shows
   * the drawn outline selected (`withRule`: its counting rule open, the
   * Check's Counted by door). Refused while a keyframe of it has crossing
   * edges: the playhead goes there, where they show red.
   */
  finishTask(withRule = false) {
    const task = this.sketchTask
    const drawn = task?.drawn ?? null
    const s = task?.stimulus ?? null
    const part = drawn !== null && s !== null ? this.data.outlines(s, drawn.aoi)[drawn.part] : undefined
    if (part) {
      for (let k = 0; k < part.keyTimeUs.length; k++) {
        if (!shapeCrosses(keyShape(part, k))) continue
        const time = Number.isNaN(part.keyTimeUs[k]) ? null : part.keyTimeUs[k]
        if (time !== null && this.isVideo) this.player.seek(time)
        this.refuse(REFUSE.edgesCross(time === null || !this.isVideo ? null : clock(time)))
        return
      }
    }
    this.leaveTask()
    if (drawn === null) return
    const row = this.rowOf(drawn.aoi)
    if (row !== null && !(this.pageOpen && this.screen === null && this.shownId === row)) this.open(row)
    if (s !== null && drawn.part < this.data.outlines(s, drawn.aoi).length) this.keep(drawn.part)
    if (withRule) this.ruleOpen = row
  }

  // ── The drawing task's own undo: polygon corners before the outline exists ──

  /**
   * A drawing task's steps for the history scope: its placed polygon corners
   * first (Undo takes the last one, Backspace too), then the history steps
   * it made; an undone draw returns it to Draw, a redone one draws again.
   */
  readonly #sketchSteps: TaskSteps = {
    undoLabel: () => {
      const task = this.sketchTask
      return task && task.drawn === null && task.corners.length >= 2 ? 'Place corner' : null
    },
    redoLabel: () => {
      const task = this.sketchTask
      return task && task.drawn === null && task.undone.length >= 2 ? 'Place corner' : null
    },
    undo: () => {
      const task = this.sketchTask
      if (!task) return
      this.task = withoutCorner(task)
      this.say('Place corner undone.')
    },
    redo: () => {
      const task = this.sketchTask
      if (!task) return
      this.task = withCornerAgain(task)
      this.say('Place corner redone.')
    },
    undone: id => {
      const task = this.sketchTask
      if (!task || task.drawn?.step !== id) return
      this.task = afterUndraw(task)
      this.selected = null
      this.outlinePage = false
    },
    redone: id => {
      const task = this.sketchTask
      const undrawn = task?.undrawn ?? null
      if (!task || undrawn === null || undrawn.step !== id) return
      this.task = afterDraw(task, undrawn)
      this.keep(undrawn.part)
    },
  }

  override start(task: KitTask | Task) {
    super.start(task)
    // A drawing task walks its own steps; any other task leaves history off while it runs.
    if (isSketch(task)) this.history.beginTask(this.#sketchSteps)
    else this.history.endTask()
    if (task.kind === 'new-aoi') this.selected = null
  }

  /** The outline page goes back to its AOI page, then the kit's levels. */
  protected override escapePage(): boolean {
    if (this.outlinePage) {
      this.outlinePage = false
      this.selected = null
      return true
    }
    return super.escapePage()
  }

  // ── Doing ──────────────────────────────────────────────────────────────────

  /** The NOTICE table's words, taken from the study as it is before the change (a deleted AOI is still named). */
  protected override wordsOf(command: LibraryCommand): ChangeWords {
    const study = noticeStudyOf({ aois: this.items, stimuli: this.stimuli })
    const named = this.data.named(command)
    return { notice: noticeOf(named, study) ?? this.selectionDeleted(command), spoken: spokenOf(named, study) }
  }

  /** A done change opens what it touched (unless `stay`) and shows the change there. */
  protected override landRun(_command: LibraryCommand, outcome: Outcome, stay: boolean, _landing: number | null) {
    if (!stay && outcome.ok) this.#openFocus(outcome.focus, false)
  }

  /** Undo and Redo stay when the changed object is on screen, else land on it (its stimulus, at its time), and tint what changed. */
  protected override landHistory(step: KitHistoryStep<Focus>) {
    const focus = step.focus
    if (focus !== null && focus.participant !== null) this.viewer = focus.participant
    if (focus !== null && focus.stimulus !== null && focus.stimulus !== this.scope) {
      this.follow(focus.stimulus, focus.time ?? 0)
      this.onstimulus?.(focus.stimulus)
    } else if (focus !== null && focus.time !== null && this.isVideo) this.player.seek(focus.time)
    this.#openFocus(focus, true)
    this.#confirmLanding(step.focus, step.label)
  }

  /** A redone result is out of view when it lands on the list with no row to tint. */
  protected override outOfView(step: KitHistoryStep<Focus>): boolean {
    return step.focus?.screen.kind === 'list' && !step.focus.flash
  }

  /** The confirm tint on the row a change flashes (an AOI's name). */
  #flash(name: string) {
    this.confirmOn(`row:${this.rowOf(name)}`)
  }

  /** The confirm tint where an undo or redo landed: the row, field or rule its step changed. */
  #confirmLanding(focus: Focus | null, label: string) {
    if (!focus) return
    if (this.openAoi) {
      if (label === 'Rename') return this.confirmOn('field:name')
      if (label === 'Colour change') return this.confirmOn('field:colour')
      if (label === 'Counting switch') return this.confirmOn('rule')
    }
    if (focus.flash) this.#flash(focus.flash)
  }

  /**
   * Opens what a change touched, when it is still there. `history`: Undo
   * and Redo stay on the current screen when it shows the changed object.
   */
  #openFocus(focus: Focus | null, history: boolean) {
    this.leaveTask()
    if (!focus) {
      this.keep(null)
      return
    }
    const target = focus.screen
    const row = target.kind === 'aoi' ? this.rowOf(target.name) : null
    // The list shows every AOI row: an undo or redo of a reorder, a recolour or a rename stays there.
    const onList = this.screen === null && !this.pageOpen
    const visibleHere = history && onList && target.kind !== 'bucket' && (row === null || focus.stimulus === null)
    if (!visibleHere) {
      this.confirmed = null
      this.screen = target.kind === 'bucket' ? { kind: 'bucket', bucket: target.bucket } : null
      this.pageOpen = row !== null
      if (row !== null) this.picked = row
    }
    const open = this.openAoi
    const parts = open && focus.stimulus !== null && focus.stimulus === this.scope ? this.data.outlines(focus.stimulus, open.name).length : 0
    const selected = focus.selected !== null && focus.selected >= 0 && focus.selected < parts ? focus.selected : null
    if (selected === null) this.keep(null)
    else this.focusOutline(selected)
    if (!history && focus.flash) this.#flash(focus.flash)
  }

  // ── The outline editor ─────────────────────────────────────────────────────

  /** One outline on the open stimulus, by AOI, index and how many outlines the AOI has there. */
  editKey(aoi: string, part: number): string {
    const s = this.scope
    return `${s}:${nameKey(aoi)}#${part}/${s === null ? 0 : this.data.outlines(s, aoi).length}`
  }

  /** Whether outline `part` of `aoi` shows its corners (a polygon in corners mode). */
  cornersOn(aoi: string, part: number): boolean {
    return this.cornerMode?.key === this.editKey(aoi, part)
  }

  /** The selected corner of outline `part` of `aoi` in corners mode, or null. */
  cornerOf(aoi: string, part: number): number | null {
    const mode = this.cornerMode
    return mode && mode.key === this.editKey(aoi, part) ? mode.corner : null
  }

  /** Frame or Corners, for outline `part` of `aoi`. */
  setCorners(aoi: string, part: number, on: boolean) {
    this.cornerMode = on ? { key: this.editKey(aoi, part), corner: null } : null
  }

  /** Selects corner `index` (null: none) of outline `part` of `aoi`, in corners mode. */
  selectCorner(aoi: string, part: number, index: number | null) {
    const key = this.editKey(aoi, part)
    if (this.cornerMode?.key === key) this.cornerMode = { key, corner: index }
  }

  /** The playhead's time on a video, 0 on a picture: the time every edit acts at. */
  get editUs(): number {
    return this.isVideo ? this.player.us : 0
  }

  /** Whether outline `part` of `aoi` is hidden at the playhead: it shows dotted and takes no edits. */
  hiddenNow(aoi: string, part: number): boolean {
    const s = this.scope
    const t = s === null ? undefined : this.data.outlines(s, aoi)[part]
    return t !== undefined && !isShownAt(t.hidden, this.editUs)
  }

  /** Runs one outline edit on part `index` of `aoi` on the open stimulus as one undo step, then selects and pulses it. */
  editOutline(aoi: string, index: number, edit: OutlineEdit): boolean {
    const s = this.scope
    if (s === null) return false
    const outcome = this.run({ kind: 'editOutline', aoi, stimulus: s, part: index, edit }, { stay: true })
    if (!outcome.ok) return false
    this.focusOutline(index)
    this.confirmOutline(aoi, s, [index])
    return true
  }

  /**
   * Outline `index` of `aoi` takes `shape` at the playhead. A still outline
   * on a video moves for the whole video, also when changed at a later
   * time (said in a notice); a moving one changes its keyframe there, or
   * gains one there: never a keyframe the user cannot see.
   */
  reshape(aoi: string, index: number, shape: OutlineShape): boolean {
    const s = this.scope
    const part = s === null ? undefined : this.data.outlines(s, aoi)[index]
    if (!part) return false
    const timeUs = this.editUs
    return this.editOutline(
      aoi,
      index,
      !this.isVideo || isStill(part)
        ? { kind: 'shape', timeUs, shape, wholeVideo: this.isVideo && timeUs > this.player.snap(0) }
        : keyIndexAt(part, timeUs) >= 0
          ? { kind: 'change-keyframe', timeUs, shape }
          : { kind: 'keyframe', timeUs, shape }
    )
  }

  /** The user taps an outline (its thumbnail or the picture): its page opens; null goes back. */
  pick(index: number | null) {
    this.selected = index
    this.outlinePage = index !== null
  }

  /** Back from an outline page to its AOI page, the counting rule open (its Counted row's door). */
  toRule() {
    const open = this.openAoi
    this.pick(null)
    this.ruleOpen = open?.id ?? null
  }

  /** Selects an outline with handles and stays on the AOI page (a lane, a draw). */
  keep(index: number | null) {
    this.selected = index
    this.outlinePage = false
  }

  /** An edit landed on an outline: it is selected; its page stays open when it is the one open. */
  focusOutline(index: number) {
    if (this.selected !== index) this.outlinePage = false
    this.selected = index
  }

  /** The pulse on the outlines just committed. */
  confirmOutline(aoi: string, stimulus: StimulusId, parts: readonly number[] = []) {
    clearTimeout(this.#confirmTimer)
    this.confirm = { id: ++this.#pulses, aoi, stimulus, parts }
    this.#confirmTimer = setTimeout(() => (this.confirm = null), CONFIRM_MS)
  }
}

const KEY = Symbol('aoi-library')

export function setLibraryUi(ui: AoiLibraryUi): AoiLibraryUi {
  return setContext(KEY, ui)
}

export function getLibraryUi(): AoiLibraryUi {
  const ui = getContext<AoiLibraryUi | undefined>(KEY)
  if (!ui) throw new Error('The AOI library is not mounted.')
  return ui
}
