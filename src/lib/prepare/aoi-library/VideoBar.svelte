<script lang="ts">
  import { onDestroy } from 'svelte'
  import type { Attachment } from 'svelte/attachments'
  import Play from 'lucide-svelte/icons/play'
  import Pause from 'lucide-svelte/icons/pause'
  import SkipBack from 'lucide-svelte/icons/skip-back'
  import SkipForward from 'lucide-svelte/icons/skip-forward'
  import StepBack from 'lucide-svelte/icons/step-back'
  import StepForward from 'lucide-svelte/icons/step-forward'
  import Diamond from 'lucide-svelte/icons/diamond'
  import X from 'lucide-svelte/icons/x'
  import Minus from 'lucide-svelte/icons/minus'
  import Plus from 'lucide-svelte/icons/plus'
  import Eye from 'lucide-svelte/icons/eye'
  import EyeOff from 'lucide-svelte/icons/eye-off'
  import Square from 'lucide-svelte/icons/square'
  import SquareCheck from 'lucide-svelte/icons/square-check'
  import type { Track } from '$lib/data/hits/types'
  import {
    applyChange,
    hiddenSpanAt,
    hideFrom,
    holds,
    isShownAt,
    isStill,
    keyIndexAt,
    moveKey,
    sameSpans,
    showFrom,
    shownSpanAt,
    shownSpans,
    trimmedSpans,
    UNTIL_END_US,
    type TrackEdit,
  } from '$lib/data/aois/outlines'
  import InputText from '$lib/shared/components/InputText.svelte'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import { useTooltipAction } from '$lib/tooltip'
  import { getLibraryUi } from './ui.svelte'
  import { canOutline, isSketch } from './steps'
  import { clock } from '$lib/data/library/format'
  import { outlineName, REFUSE } from '$lib/data/library/words'

  /**
   * Under a video (3.20), top to bottom: the play row (Play, Previous and
   * Next frame, the time field "of 0:45.000"), the keyframe
   * row (Previous keyframe, Add or Delete keyframe, Next keyframe, Hold until
   * next keyframe, Hide or Show from here), the time ruler (press or drag to
   * seek; the playhead snaps to keyframes and span ends, Shift does not),
   * one lane per outline of the open AOI, and the overview: the whole video,
   * as wide as the ruler, with Zoom out and Zoom in (minus and plus) in its
   * gutter and the stretch the lanes show as a window to drag, or to resize at its
   * ends. Both rows keep every button in place whatever the playhead is on:
   * a button that does not apply there is disabled, never removed, and a
   * button whose label turns keeps its width. A lane says the data model
   * exactly: the coloured bar where the outline counts, hatching where it is
   * hidden, diamonds for keyframes (squares hold), a line between two
   * keyframes where the shape moves smoothly and a dashed one where it holds.
   * An edit confirms itself on the lane and the picture, with no words. In a
   * drawing task, once drawn, the one lane is the drawn outline's, and each
   * of its edits is one undo step, as everywhere; before a redraw is drawn,
   * the one lane is the outline it replaces, read-only.
   * One keyframe target: the playhead. Selecting a diamond seeks to it;
   * seeking onto a keyframe is selecting it. Keys act only on the picture,
   * the transport or the body background, and never sit on punctuation (2.10).
   * Zoom and pan are a view, outside Undo.
   */
  const ui = getLibraryUi()
  const tooltipAction = useTooltipAction()

  /** Labelled ruler steps: round tenths, seconds and minutes. */
  const TICK_STEPS_US = [0.1, 0.2, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600].map(s => Math.round(s * 1_000_000))
  /** Frames get their own ticks once they sit this far apart, in px; labels then go on every k-th frame. */
  const FRAME_TICK_PX = 12
  const FRAME_LABEL_EVERY = [1, 2, 3, 4, 5, 6, 8, 10, 12, 15, 20, 24, 25, 30]
  /** Zoom in and Zoom out walk these stretches (the whole video above them), centred on the playhead. */
  const ZOOM_STEPS_US = [900, 300, 120, 60, 15, 5, 1].map(s => s * 1_000_000)
  /** The playhead snaps to a keyframe or a span end this close, in px. */
  const SNAP_PX = 6
  /**
   * Marks closer than these, in px, show as one, so a lane holds at most its
   * width over this many diamonds or handles however dense the keys (an
   * imported track may key every frame): zoom in to reach each one.
   */
  const KEY_GAP_PX = 10
  const TRIM_GAP_PX = 12

  const player = ui.player
  const { snap } = player
  const durationUs = $derived(player.durationUs)
  const frameUs = $derived(player.frameUs)
  const scope = $derived(ui.scope)
  /**
   * The one outline a drawing task shows on this video: the drawn one, edited
   * here, or until then the still outline a redraw replaces, read-only
   * (`readOnly`). Else null.
   */
  const held = $derived.by((): { aoi: string; part: number } | null => {
    const task = ui.task
    if (!isSketch(task) || task.stimulus !== scope || !ui.isVideo) return null
    if (task.drawn !== null) return task.drawn
    return task.kind === 'outline' && task.redraw !== null ? { aoi: task.aoi, part: task.redraw } : null
  })
  const sketch = $derived(held !== null)
  const readOnly = $derived(isSketch(ui.task) && ui.task.drawn === null)
  /** The AOI whose lanes show: the open one outside a task, the drawing task's held outline's in one. */
  const openAoi = $derived(held !== null ? ui.aoiNamed(held.aoi) : ui.task === null ? ui.openAoi : null)
  const aoi = $derived(openAoi?.name ?? null)

  /** The open AOI's outlines here, or only the held one in a drawing task; none without gaze X and Y, where no outline can be checked (no lanes, no keyframes). */
  const parts = $derived.by((): readonly Track[] => {
    void ui.version
    if (aoi === null || scope === null || !canOutline(ui.stimulus)) return []
    const all = ui.data.outlines(scope, aoi)
    if (held === null) return all
    const one = all[held.part]
    return one ? [one] : []
  })
  const color = $derived(openAoi?.color ?? 'var(--c-black)')
  const counted = $derived(openAoi?.countBy === 'outline')
  /** The outline a lane shows, as the AOI counts it: in a drawing task the one lane is the held outline. */
  const partOf = (lane: number) => (held === null ? lane : held.part)
  const laneName = (index: number) => outlineName(partOf(index))
  const active = $derived(sketch ? 0 : ui.selected !== null && ui.selected < parts.length ? ui.selected : null)
  const activePart = $derived(active === null ? null : parts[active])
  const t = $derived(player.us)

  // With one outline, it is the one the keys act on: selected, visibly.
  $effect(() => {
    if (!sketch && parts.length === 1 && ui.selected === null && !ui.outlinePage) ui.keep(0)
  })

  /** Selects an outline of the open AOI; the drawn one is the only one. */
  function select(index: number) {
    if (!sketch) ui.keep(index)
  }

  export function stepFrames(n: number) {
    player.seek(snap(player.us + n * frameUs))
  }

  /** Home and End: the first or the last frame. */
  export function seekEdge(edge: 'start' | 'end') {
    player.seek(snap(edge === 'start' ? 0 : durationUs))
  }

  /** The first index of ascending `values` at or after `us` (`strict`: after it). */
  function searchAt(values: ArrayLike<number>, us: number, strict = false): number {
    let lo = 0
    let hi = values.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (values[mid] < us || (strict && values[mid] === us)) lo = mid + 1
      else hi = mid
    }
    return lo
  }

  /** The previous or next keyframe of the selected outline (of any, without one). */
  export function jumpKey(by: -1 | 1) {
    const now = player.us
    let to: number | null = null
    for (const p of activePart ? [activePart] : parts) {
      if (isStill(p)) continue
      const times = p.keyTimeUs
      const at = times[by > 0 ? searchAt(times, now + 1, true) : searchAt(times, now - 1) - 1]
      if (at !== undefined && (to === null || (by > 0 ? at < to : at > to))) to = at
    }
    if (to !== null) player.seek(to)
  }

  /** The first frame after the next click: a click's change shows from there. False with no click after the playhead. */
  export function jumpClick(): boolean {
    const now = player.us
    const next = ui.clicks.find(c => c > now + frameUs / 2)
    if (next === undefined) return false
    const a = player.startUs
    player.seek(snap(a + Math.ceil((next - a) / frameUs) * frameUs))
    return true
  }

  // ── The time field ────────────────────────────────────────────────────────

  let timeText = $derived(clock(t))

  /** "5", "0:05", "0:05.040" or "1:02.5" as microseconds, or null. */
  function parseTime(text: string): number | null {
    const m = text.trim().match(/^(?:(\d+):)?(\d+(?:\.\d*)?)$/)
    if (!m) return null
    const us = (Number(m[1] ?? 0) * 60 + Number(m[2])) * 1_000_000
    return Number.isFinite(us) ? us : null
  }

  function timeKey(event: KeyboardEvent) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    const us = parseTime(timeText)
    if (us === null) {
      ui.refuse(REFUSE.timeFormat)
      return
    }
    player.seek(snap(us))
    timeText = clock(player.us)
  }

  // ── The view: the stretch of the video the lanes show ────────────────────

  let trackWidth = $state(1)

  /**
   * The stretch the lanes show, null for the whole video, with the playhead
   * moves counted when it was set (`moves`). After the next move (a seek, a
   * Play) the view follows the playhead by whole pages; until then it stays
   * where the user put it, also while the video plays on.
   */
  let zoom = $state.raw<{ startUs: number; spanUs: number; moves: number; durationUs: number } | null>(null)
  /** The closest zoom: a second, or twenty frames when they are longer. */
  const minSpanUs = $derived(Math.min(durationUs, Math.max(1_000_000, 20 * frameUs)))
  const clampStart = (startUs: number, spanUs: number) => Math.max(0, Math.min(durationUs - spanUs, startUs))
  const view = $derived.by(() => {
    const z = zoom
    if (z === null || z.durationUs !== durationUs) return { startUs: 0, spanUs: durationUs }
    const follows = z.moves !== player.moves && (t < z.startUs || t >= z.startUs + z.spanUs)
    const startUs = follows ? z.startUs + Math.floor((t - z.startUs) / z.spanUs) * z.spanUs : z.startUs
    return { startUs: clampStart(startUs, z.spanUs), spanUs: z.spanUs }
  })
  const viewEndUs = $derived(view.startUs + view.spanUs)
  const zoomed = $derived(view.spanUs < durationUs)

  function setView(startUs: number, spanUs: number) {
    const span = Math.max(minSpanUs, Math.min(durationUs, spanUs))
    zoom = span >= durationUs ? null : { startUs: clampStart(startUs, span), spanUs: span, moves: player.moves, durationUs }
  }

  /** Zooms by `factor` (over 1: out) keeping the time under `x` where it is. */
  function zoomAt(x: number, factor: number) {
    const at = usOf(x)
    const span = Math.max(minSpanUs, Math.min(durationUs, view.spanUs * factor))
    setView(at - (x / trackWidth) * span, span)
  }

  /** The next stretch in, or out (null: the whole video), centred on the playhead. */
  const zoomInTo = $derived(ZOOM_STEPS_US.find(us => us < view.spanUs - 1 && us >= minSpanUs) ?? (view.spanUs > minSpanUs ? minSpanUs : null))
  const zoomOutTo = $derived([...ZOOM_STEPS_US].reverse().find(us => us > view.spanUs + 1 && us < durationUs) ?? null)
  /** Play plays what the lanes show: with the playhead outside the stretch the user moved to, it starts at that stretch's first frame. Pause stays where it is. */
  export function togglePlay() {
    if (!player.playing && zoomed && !inView(t)) player.seek(snap(view.startUs))
    player.toggle()
  }

  export function zoomIn() {
    if (zoomInTo !== null) setView(t - zoomInTo / 2, zoomInTo)
  }
  export function zoomOut() {
    if (!zoomed) return
    if (zoomOutTo === null) zoom = null
    else setView(t - zoomOutTo / 2, zoomOutTo)
  }

  const xOf = (us: number) => ((Math.min(us, durationUs) - view.startUs) / view.spanUs) * trackWidth
  const usOf = (x: number) => view.startUs + (x / trackWidth) * view.spanUs
  /** A time's place on the track, held to its ends: bars and spans reaching past the view stop at its edge. */
  const xIn = (us: number) => Math.max(0, Math.min(trackWidth, xOf(us)))
  /** Whether a mark at `us` lands on the track (a diamond or handle on an edge, half shown, counts). */
  /** A lane's margin each side of the track, in px: a diamond on the edge stays inside the lane, and a span running past the view continues into it. */
  const LANE_MARGIN = 8
  const past = (us: number, edge: 'start' | 'end') => (edge === 'start' ? (us < view.startUs ? LANE_MARGIN : 0) : us > viewEndUs ? LANE_MARGIN : 0)
  const inView = (us: number) => {
    const x = xOf(us)
    return x >= -0.5 && x <= trackWidth + 0.5
  }
  /**
   * The ruler's ticks. Zoomed out, labelled ticks sit on round times, at the
   * smallest step that keeps labels 80 px apart. Zoomed in until frames are
   * {@link FRAME_TICK_PX} apart, every frame start gets a short tick and the
   * labels sit on every k-th frame, so each label names a frame the playhead
   * can stand on. A label centred on the end would be cut, so none sits there.
   */
  const ruler = $derived.by(() => {
    const pxPerUs = trackWidth / view.spanUs
    const labels: number[] = []
    const frames: number[] = []
    const fits = (us: number) => us <= viewEndUs && us < durationUs
    if (frameUs * pxPerUs < FRAME_TICK_PX) {
      const step = TICK_STEPS_US.find(us => us * pxPerUs >= 80) ?? TICK_STEPS_US.at(-1) ?? 60_000_000
      for (let i = Math.ceil(view.startUs / step - 1e-9); fits(i * step) && xOf(i * step) <= trackWidth - 24; i++) labels.push(i * step)
      return { labels, frames }
    }
    const every = FRAME_LABEL_EVERY.find(k => k * frameUs * pxPerUs >= 80) ?? FRAME_LABEL_EVERY.at(-1) ?? 1
    for (let i = Math.ceil(view.startUs / frameUs - 1e-9); fits(i * frameUs); i++) {
      if (i % every !== 0) frames.push(i * frameUs)
      else if (xOf(i * frameUs) <= trackWidth - 24) labels.push(i * frameUs)
    }
    return { labels, frames }
  })

  /** Over the lanes: Ctrl or Cmd with the wheel (a trackpad pinch) zooms at the pointer; a sideways scroll pans. An up-and-down scroll stays the page's. */
  const wheelZoom: Attachment<HTMLElement> = el => {
    const onWheel = (event: WheelEvent) => {
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? trackWidth : 1
      const rect = rulerEl?.getBoundingClientRect()
      if (!rect) return
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault()
        const dy = Math.max(-100, Math.min(100, event.deltaY * unit))
        zoomAt(Math.max(0, Math.min(trackWidth, event.clientX - rect.left)), Math.exp(dy * 0.005))
        return
      }
      const dx = (event.deltaX || (event.shiftKey ? event.deltaY : 0)) * unit
      if (dx === 0 || !zoomed) return
      event.preventDefault()
      setView(view.startUs + (dx / trackWidth) * view.spanUs, view.spanUs)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }

  // ── The overview ──────────────────────────────────────────────────────────

  let rulerEl = $state<HTMLElement | null>(null)
  /** A time's place on the overview: the whole video across the track's width. */
  const ox = (us: number) => (Math.min(us, durationUs) / durationUs) * trackWidth
  let pan = $state.raw<{ mode: 'move' | 'start' | 'end'; x: number; startUs: number; endUs: number } | null>(null)

  /** On the window: drag it. On an end: resize it. Elsewhere: the window centres there, then drags. */
  function overviewDown(event: PointerEvent) {
    if (event.button !== 0 || !(event.currentTarget instanceof HTMLElement)) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const target = event.target instanceof HTMLElement ? event.target.dataset.edge : undefined
    const mode = target === 'start' || target === 'end' || target === 'move' ? target : null
    if (mode === null) {
      const rect = event.currentTarget.getBoundingClientRect()
      setView(((event.clientX - rect.left - LANE_MARGIN) / trackWidth) * durationUs - view.spanUs / 2, view.spanUs)
    }
    pan = { mode: mode ?? 'move', x: event.clientX, startUs: view.startUs, endUs: viewEndUs }
  }

  function overviewMove(event: PointerEvent) {
    const d = pan
    if (!d) return
    const by = ((event.clientX - d.x) / trackWidth) * durationUs
    if (d.mode === 'move') setView(d.startUs + by, d.endUs - d.startUs)
    else if (d.mode === 'start') {
      const start = Math.max(0, Math.min(d.endUs - minSpanUs, d.startUs + by))
      setView(start, d.endUs - start)
    } else {
      const end = Math.min(durationUs, Math.max(d.startUs + minSpanUs, d.endUs + by))
      setView(d.startUs, end - d.startUs)
    }
  }

  /** On the window: arrows pan by a tenth of it, plus and minus are Zoom in and Zoom out. */
  function overviewKey(event: KeyboardEvent) {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') setView(view.startUs + (event.key === 'ArrowLeft' ? -0.1 : 0.1) * view.spanUs, view.spanUs)
    else if (event.key === '+' || event.key === '=') zoomIn()
    else if (event.key === '-') zoomOut()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  // ── Seeking on the ruler and the lanes ────────────────────────────────────

  /** The keyframe or span end of any lane nearest `us` within `reachUs` (the playhead snaps there), or null. */
  function snapNear(us: number, reachUs: number): number | null {
    let best: number | null = null
    let bestD = reachUs
    const consider = (c: number | undefined) => {
      if (c === undefined || c >= durationUs) return
      const d = Math.abs(c - us)
      if (d <= bestD) {
        best = c
        bestD = d
      }
    }
    consider(0)
    for (const p of parts) {
      // Both columns ascend: the nearest is beside where `us` would go.
      for (const values of isStill(p) ? [p.hidden] : [p.keyTimeUs, p.hidden]) {
        const at = searchAt(values, us)
        consider(values[at])
        consider(values[at - 1])
      }
    }
    return best
  }

  /** The frame under the pointer; within {@link SNAP_PX} of a keyframe or a span end, that one (not with Shift). */
  function trackTime(event: PointerEvent, el: HTMLElement): number {
    const us = usOf(event.clientX - el.getBoundingClientRect().left)
    const near = event.shiftKey ? null : snapNear(us, (SNAP_PX / trackWidth) * view.spanUs)
    return snap(near ?? us)
  }

  // ── Gestures: a scrub, a keyframe drag and a trim hold Undo and Redo off until released; Esc cancels one ──

  let endGesture: (() => void) | null = null
  onDestroy(() => endGesture?.())

  /** A gesture starts; `cancel` is what Esc does to it (reverts its preview). */
  function grab(cancel: () => void) {
    endGesture?.()
    endGesture = ui.grab(cancel)
  }

  function letGo() {
    endGesture?.()
    endGesture = null
  }

  let scrubbing = $state(false)
  function scrubDown(event: PointerEvent) {
    if (event.button !== 0 || !(event.currentTarget instanceof HTMLElement)) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const from = player.us
    grab(() => {
      scrubbing = false
      player.seek(from)
    })
    scrubbing = true
    player.seek(trackTime(event, event.currentTarget))
  }
  function scrubUp() {
    scrubbing = false
    letGo()
  }
  function scrubMove(event: PointerEvent) {
    if (!scrubbing || !(event.currentTarget instanceof HTMLElement)) return
    player.seek(trackTime(event, event.currentTarget))
  }
  function scrubKey(event: KeyboardEvent) {
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      const by = event.key === 'ArrowLeft' ? -1 : 1
      if (event.shiftKey) jumpKey(by)
      else stepFrames(by)
    } else if (event.key === 'Home') seekEdge('start')
    else if (event.key === 'End') seekEdge('end')
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  // ── Committing ────────────────────────────────────────────────────────────

  /** One edit of the outline on lane `index`, as one undo step (in a drawing task too). */
  function put(index: number, edit: TrackEdit) {
    const name = aoi
    const s = scope
    if (name === null || s === null) return
    const part = partOf(index)
    const outcome = ui.run({ kind: 'editOutline', aoi: name, stimulus: s, part, edit }, { stay: true })
    if (outcome.ok) ui.focusOutline(part)
  }

  /** The outline the keys act on, or a refusal when none is picked; none while a redraw's lane is read-only. */
  function target(): { index: number; part: Track } | null {
    if (aoi === null || readOnly) return null
    if (activePart === null || active === null) {
      if (parts.length > 0) ui.refuse(REFUSE.pickOutline)
      return null
    }
    return { index: active, part: activePart }
  }

  /** The keyframe at the playhead of the selected outline (its index): the one keyframe target. */
  const keyHere = $derived.by(() => {
    const k = activePart && !isStill(activePart) ? keyIndexAt(activePart, t) : -1
    return k < 0 ? null : k
  })
  const holdHere = $derived(activePart !== null && keyHere !== null && holds(activePart, keyHere))
  const shownHere = $derived(activePart ? isShownAt(activePart.hidden, t) : true)

  /** Add keyframe (K): at the playhead; one already there is refused. */
  export function addKey(): void {
    const got = target()
    if (!got) return
    if (!isShownAt(got.part.hidden, t)) {
      ui.refuse(REFUSE.hiddenHere(clock(t)))
      return
    }
    if (!isStill(got.part) && keyIndexAt(got.part, t) >= 0) {
      ui.refuse(REFUSE.keyframeHere(clock(t)))
      return
    }
    put(got.index, { kind: 'keyframe', timeUs: t, shape: null })
  }

  /** Delete keyframe (Delete): the keyframe at the playhead goes; with none there it is refused. */
  export function removeSelectedKey(): boolean {
    const got = target()
    if (!got) return false
    if (isStill(got.part) || keyIndexAt(got.part, t) < 0) {
      ui.refuse(REFUSE.noKeyframe(clock(t)))
      return true
    }
    put(got.index, { kind: 'remove-keyframe', timeUs: t })
    return true
  }

  /** At a keyframe: hold its shape until the next one, or move smoothly again. */
  function toggleHold() {
    const got = target()
    if (!got || keyHere === null) {
      ui.refuse(REFUSE.noKeyframe(clock(t)))
      return
    }
    put(got.index, { kind: 'hold', timeUs: t, hold: !holdHere })
  }

  /** H, or Hide or Show from here: hidden from here to the next hidden span (or the end), or shown from here inside this hidden span only. */
  export function toggleShown() {
    setShown(shownHere ? 'hidden' : 'shown')
  }

  function setShown(next: string) {
    const got = target()
    if (!got) return
    const shown = isShownAt(got.part.hidden, t)
    if ((next === 'shown') === shown) return
    // The words name the span the edit makes: hidden (or shown) from here to its end.
    if (shown) {
      const hide = hideFrom(got.part, t)
      const span = hiddenSpanAt(hide ? applyChange(got.part, hide).hidden : got.part.hidden, t)
      put(got.index, { kind: 'hide', timeUs: t, toUs: Math.min(span?.[1] ?? UNTIL_END_US, durationUs) })
      return
    }
    const show = showFrom(got.part, t)
    const end = shownSpanAt(show ? applyChange(got.part, show).hidden : got.part.hidden, t)?.[1] ?? UNTIL_END_US
    put(got.index, { kind: 'show', timeUs: t, toUs: Math.min(end, durationUs) })
  }

  // ── Diamonds ──────────────────────────────────────────────────────────────

  let keyDrag = $state.raw<{ part: number; fromUs: number; toUs: number; startX: number; moved: boolean } | null>(null)

  /** Where a diamond may go: between its neighbours, a frame from each. */
  function clampKey(part: Track, fromUs: number, toUs: number): number {
    const at = keyIndexAt(part, fromUs)
    const prev = part.keyTimeUs[at - 1]
    const next = part.keyTimeUs[at + 1]
    let us = toUs
    if (prev !== undefined) us = Math.max(us, prev + frameUs)
    if (next !== undefined) us = Math.min(us, next - frameUs)
    return snap(us)
  }

  /** A diamond press selects it: the playhead goes there (one keyframe target). A drag moves it in time. */
  function keyDown(event: PointerEvent, part: number, timeUs: number) {
    if (event.button !== 0 || !(event.currentTarget instanceof HTMLElement)) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    select(part)
    player.seek(timeUs)
    keyDrag = { part, fromUs: timeUs, toUs: timeUs, startX: event.clientX, moved: false }
    grab(() => (keyDrag = null))
  }

  function keyMove(event: PointerEvent) {
    const d = keyDrag
    const part = d ? parts[d.part] : undefined
    if (!d || !part) return
    const dx = event.clientX - d.startX
    if (!d.moved && Math.abs(dx) < 4) return
    keyDrag = { ...d, moved: true, toUs: clampKey(part, d.fromUs, d.fromUs + (dx / trackWidth) * view.spanUs) }
  }

  /** The keyframe at `fromUs` of outline `index` moved to `toUs`, when it can go there. */
  function shiftKey(index: number, fromUs: number, toUs: number) {
    const part = parts[index]
    if (!part || !moveKey(part, fromUs, toUs)) return
    player.seek(toUs)
    put(index, { kind: 'move-keyframe', fromUs, timeUs: toUs })
  }

  function keyUp() {
    const d = keyDrag
    keyDrag = null
    letGo()
    if (d && d.moved) shiftKey(d.part, d.fromUs, d.toUs)
  }

  /** The browser took the pointer: the keyframe stays where it was. */
  function keyCancel() {
    keyDrag = null
    letGo()
  }

  /** On a focused diamond: Left and Right move focus between diamonds, Alt with them moves the keyframe a frame. */
  function keyKey(event: KeyboardEvent, part: number, timeUs: number) {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      select(part)
      player.seek(timeUs)
      return
    }
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    event.stopPropagation()
    const by = event.key === 'ArrowLeft' ? -1 : 1
    const p = parts[part]
    if (!p) return
    if (event.altKey) {
      shiftKey(part, timeUs, clampKey(p, timeUs, timeUs + by * frameUs))
      return
    }
    const lane = lanes[part]
    const diamonds = lane ? [...lane.querySelectorAll<HTMLElement>('.key')] : []
    const at = diamonds.findIndex(d => d === event.currentTarget)
    diamonds[at + by]?.focus()
  }

  /** When a keyframe shows: mid-drag, where it is going. */
  const keyUs = (part: number, timeUs: number) => (keyDrag && keyDrag.moved && keyDrag.part === part && keyDrag.fromUs === timeUs ? keyDrag.toUs : timeUs)

  // ── Trimming a bar ────────────────────────────────────────────────────────

  /** A trim handle mid-drag: the hidden spans it would make, and where its end is. */
  let trim = $state.raw<{ part: number; span: number; edge: 'start' | 'end'; hidden: ArrayLike<number>; atUs: number } | null>(null)

  function trimDown(event: PointerEvent, part: number, span: number, edge: 'start' | 'end', atUs: number) {
    if (!(event.currentTarget instanceof HTMLElement)) return
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    select(part)
    const p = parts[part]
    if (!p) return
    trim = { part, span, edge, hidden: p.hidden, atUs }
    grab(() => (trim = null))
  }

  function trimMove(event: PointerEvent, lane: HTMLElement | null) {
    const d = trim
    const p = parts[d?.part ?? -1]
    if (!d || !p || !lane) return
    const atUs = snap(usOf(event.clientX - lane.getBoundingClientRect().left))
    trim = { ...d, atUs, hidden: trimmedSpans(p.hidden, d.span, d.edge, atUs) ?? p.hidden }
  }

  function trimUp() {
    const d = trim
    trim = null
    letGo()
    const p = parts[d?.part ?? -1]
    if (d && p && !sameSpans(d.hidden, p.hidden)) put(d.part, { kind: 'trim', span: d.span, edge: d.edge, timeUs: d.atUs })
  }

  /** Arrows on a trim handle move that end by a frame (Shift: ten). */
  function trimKey(event: KeyboardEvent, part: number, span: number, edge: 'start' | 'end', atUs: number) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    event.stopPropagation()
    const p = parts[part]
    if (!p) return
    const to = snap(atUs + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 10 : 1) * frameUs)
    const next = trimmedSpans(p.hidden, span, edge, to)
    if (next && !sameSpans(next, p.hidden)) put(part, { kind: 'trim', span, edge, timeUs: to })
  }

  /** A lane click: the playhead goes there and that outline is selected; the panel stays. */
  function laneDown(event: PointerEvent, index: number) {
    const track = lanes[index]
    if (!track) return
    player.seek(trackTime(event, track))
    select(index)
  }

  const lanes: (HTMLElement | null)[] = $state([])

  /** Px runs on a track: [left, left + width). */
  type Run = { left: number; width: number }

  /** Adds [left, right) to `runs`, joined to the last run when they come within `join` px. */
  function addRun(runs: Run[], left: number, right: number, join: number): void {
    const last = runs[runs.length - 1]
    if (last && left <= last.left + last.width + join) last.width = Math.max(last.width, right - last.left)
    else runs.push({ left, width: right - left })
  }

  /**
   * What one lane shows of the stretch in view, in px on its track: hidden
   * stretches (at least 2 px), the bars where it counts, the lines between
   * keyframes (dashed where they hold), the trim handles of the selected
   * lane and the diamonds. Marks that would overlap are joined (runs) or
   * left out (handles and diamonds closer than {@link TRIM_GAP_PX} and
   * {@link KEY_GAP_PX}; the keyframe at the playhead always shows), so a lane
   * holds at most its width's worth of elements. Only what is in view is read.
   */
  function laneView(part: Track, index: number) {
    const hidden = trim && trim.part === index ? trim.hidden : part.hidden
    const start = view.startUs
    const end = viewEndUs
    const gaps: Run[] = []
    for (let i = searchAt(hidden, start) & ~1; i < hidden.length && hidden[i] <= end; i += 2) {
      const g0 = hidden[i]
      const g1 = Math.min(hidden[i + 1], durationUs)
      const left = xIn(g0) - past(g0, 'start')
      addRun(gaps, left, left + Math.max(2, xIn(g1) - xIn(g0)) + past(g0, 'start') + (g1 >= durationUs ? LANE_MARGIN : past(g1, 'end')), 1)
    }
    const spans = shownSpans(hidden)
    const bars: Run[] = []
    const trims: { span: number; edge: 'start' | 'end'; us: number }[] = []
    let lastTrim = -Infinity
    for (let i = searchAt(spans, start) & ~1; i < spans.length && spans[i] <= end; i += 2) {
      const a = spans[i]
      const b = Math.min(spans[i + 1], durationUs)
      if (b < start) continue
      const left = xIn(a) - past(a, 'start')
      addRun(bars, left, left + Math.max(2, xIn(b) - xIn(a)) + past(a, 'start') + past(b, 'end'), 0.5)
      if (index !== active || readOnly) continue
      for (const [edge, us] of [['start', a], ['end', b]] as const) {
        if (!inView(us) || xOf(us) - lastTrim < TRIM_GAP_PX) continue
        lastTrim = xOf(us)
        trims.push({ span: i / 2, edge, us })
      }
    }
    const motion: (Run & { hold: boolean })[] = []
    const keys: { us: number; hold: boolean }[] = []
    if (!isStill(part)) {
      const times = part.keyTimeUs
      const n = times.length
      for (let k = Math.max(0, searchAt(times, start) - 1); k < n - 1 && times[k] <= end; k++) {
        const a = keyUs(index, times[k])
        const b = keyUs(index, times[k + 1])
        const hold = holds(part, k)
        const left = xIn(a) - past(a, 'start')
        const right = xIn(b) + past(b, 'end')
        const last = motion[motion.length - 1]
        if (last && last.hold === hold && left <= last.left + last.width + 0.5) last.width = Math.max(last.width, right - last.left)
        else motion.push({ left, width: Math.max(0, right - left), hold })
      }
      const here = keyIndexAt(part, t)
      let lastX = -Infinity
      for (let k = searchAt(times, usOf(-0.5)); k < n && xOf(times[k]) <= trackWidth + 0.5; k++) {
        const x = xOf(times[k])
        if (k !== here && x - lastX < KEY_GAP_PX) continue
        lastX = x
        keys.push({ us: times[k], hold: holds(part, k) })
      }
      // A diamond mid-drag stays, wherever it started.
      const dragged = keyDrag?.part === index ? keyIndexAt(part, keyDrag.fromUs) : -1
      if (dragged >= 0 && !keys.some(key => key.us === times[dragged])) keys.push({ us: times[dragged], hold: holds(part, dragged) })
    }
    return { gaps, bars, trims, motion, keys }
  }

  const laneViews = $derived(parts.map(laneView))

  /** The overview of the selected outline: its hidden stretches and a mark per keyframe, both joined at a pixel. */
  const overview = $derived.by(() => {
    const gaps: Run[] = []
    const marks: number[] = []
    const p = activePart
    if (!p) return { gaps, marks }
    const h = p.hidden
    for (let i = 0; i < h.length; i += 2) {
      const g0 = h[i]
      const g1 = Math.min(h[i + 1], durationUs)
      const left = ox(g0) - (g0 <= 0 ? LANE_MARGIN : 0)
      addRun(gaps, left, left + Math.max(1, ox(g1) - ox(g0)) + (g0 <= 0 ? LANE_MARGIN : 0) + (g1 >= durationUs ? LANE_MARGIN : 0), 1)
    }
    if (!isStill(p)) {
      let last = -Infinity
      for (const us of p.keyTimeUs) {
        if (ox(us) - last < 2) continue
        last = ox(us)
        marks.push(us)
      }
    }
    return { gaps, marks }
  })

  const keyed = $derived(aoi !== null && parts.length > 0 && !readOnly)

  let root: HTMLElement | null = null
  /** Whether `target` is inside the video bar, where K, H, Delete and Space reach the library from any control but the time field. */
  export function contains(target: EventTarget | null): boolean {
    return target instanceof Node && root !== null && root.contains(target)
  }

  /** A pointer press on a button here leaves no focus behind, so the video keys still reach the library; focus from the keyboard stays. */
  const pointerLeavesNoFocus: Attachment<HTMLElement> = el => {
    root = el
    // A click from Space or Enter has no click count (detail 0): that focus stays.
    const onClick = (event: MouseEvent) => {
      const focused = document.activeElement
      if (event.detail > 0 && focused instanceof HTMLButtonElement && el.contains(focused)) focused.blur()
    }
    el.addEventListener('click', onClick)
    return () => {
      el.removeEventListener('click', onClick)
      root = null
    }
  }
</script>

<div class="video" {@attach pointerLeavesNoFocus}>
  <div class="transport" aria-keyshortcuts="Space ArrowLeft ArrowRight Shift+ArrowLeft Shift+ArrowRight Home End">
    <div class="row">
      <PaneEditLink icon={player.playing ? Pause : Play} keyshortcuts="Space" title={player.playing ? 'Pause (Space)' : 'Play (Space)'} onclick={togglePlay}>
        <!-- Both words hold the width, so nothing beside the button moves when it turns. -->
        <span class="swap word"><span class:off={player.playing}>Play</span><span class:off={!player.playing}>Pause</span></span>
      </PaneEditLink>
      <PaneEditLink icon={StepBack} iconEnd keyshortcuts="ArrowLeft" title="Previous frame (Left arrow)" onclick={() => stepFrames(-1)}><span class="word">Previous frame</span></PaneEditLink>
      <PaneEditLink icon={StepForward} keyshortcuts="ArrowRight" title="Next frame (Right arrow)" onclick={() => stepFrames(1)}><span class="word">Next frame</span></PaneEditLink>
      <span class="time" role="presentation" onkeydown={timeKey}>
        <InputText bind:value={timeText} label="Time" showLabel={false} compact />
        <span class="of">of {clock(durationUs)}</span>
      </span>
    </div>
    {#if keyed}
      <div class="row">
        <PaneEditLink icon={SkipBack} iconEnd keyshortcuts="Shift+ArrowLeft" title="Previous keyframe (Shift and Left arrow)" onclick={() => jumpKey(-1)}><span class="word">Previous keyframe</span></PaneEditLink>
        <PaneEditLink
          icon={keyHere !== null ? X : Diamond}
          keyshortcuts={keyHere !== null ? 'Delete' : 'K'}
          title={keyHere !== null ? 'Delete the keyframe at the playhead (Delete)' : 'Add a keyframe at the playhead (K)'}
          onclick={() => (keyHere !== null ? removeSelectedKey() : addKey())}
          disabled={keyHere === null && !shownHere}
        >
          <span class="swap"><span class:off={keyHere !== null}>Add keyframe</span><span class:off={keyHere === null}>Delete keyframe</span></span>
        </PaneEditLink>
        <PaneEditLink icon={SkipForward} keyshortcuts="Shift+ArrowRight" title="Next keyframe (Shift and Right arrow)" onclick={() => jumpKey(1)}><span class="word">Next keyframe</span></PaneEditLink>
        <PaneEditLink
          icon={holdHere ? SquareCheck : Square}
          pressed={holdHere}
          disabled={keyHere === null}
          title="From this keyframe the outline keeps its shape, then jumps at the next one."
          onclick={toggleHold}
        >
          Hold until next keyframe
        </PaneEditLink>
        <PaneEditLink icon={shownHere ? EyeOff : Eye} keyshortcuts="H" title="{shownHere ? 'Hide' : 'Show'} the outline from here (H)" onclick={toggleShown}>
          <span class="swap"><span class:off={!shownHere}>Hide from here</span><span class:off={shownHere}>Show from here</span></span>
        </PaneEditLink>
      </div>
    {/if}
  </div>

  <div class="rows" {@attach wheelZoom}>
    <span class="gutter"></span>
    <div
      class="ruler"
      bind:this={rulerEl}
      bind:clientWidth={trackWidth}
      role="slider"
      tabindex="0"
      aria-label="Time"
      aria-valuemin={0}
      aria-valuemax={durationUs / 1000}
      aria-valuenow={Math.round(t / 1000)}
      aria-valuetext={clock(t)}
      onpointerdown={scrubDown}
      onpointermove={scrubMove}
      onpointerup={scrubUp}
      onpointercancel={scrubUp}
      onkeydown={scrubKey}
    >
      {#each ruler.frames as us (us)}
        <span class="tick frame" style:left="{xOf(us)}px"></span>
      {/each}
      {#each ruler.labels as us (us)}
        <span class="tick" class:first={xOf(us) < 24} class:covered={scrubbing && Math.abs(xOf(us) - xOf(t)) < 64} style:left="{xOf(us)}px"><span class="tick-label">{clock(us)}</span></span>
      {/each}
      {#if inView(t)}
        <span class="pin" style:left="{xOf(t)}px">
          {#if scrubbing}<span class="pin-time" class:first={xOf(t) < 40} class:last={xOf(t) > trackWidth - 40}>{clock(t)}</span>{/if}
        </span>
      {/if}
    </div>

    {#each parts as part, index (index)}
      {@const selected = active === index}
      {@const lane = laneViews[index]}
      <span class="gutter lane-head">
        {#if sketch}<span class="one-line">{laneName(index)}</span>{:else}<PaneEditLink title="Open {outlineName(index)}" onclick={() => ui.pick(index)}>{outlineName(index)}</PaneEditLink>{/if}
      </span>
      <div
        class="lane"
        class:on={selected}
        role="presentation"
        onpointerdown={event => laneDown(event, index)}
        onpointermove={event => trimMove(event, lanes[index])}
        onpointerup={trimUp}
        onpointercancel={() => {
          trim = null
          letGo()
        }}
      >
        <div class="track" bind:this={lanes[index]}>
        {#each lane.gaps as g (g.left)}
          <span class="gap" style:left="{g.left}px" style:width="{g.width}px"></span>
        {/each}
        {#each lane.bars as b (b.left)}
          <span class="bar" class:dashed={!counted} style:left="{b.left}px" style:width="{b.width}px" style:--c={color}></span>
        {/each}
        {#each lane.trims as tr (tr.us)}
          <span
            class="trim"
            style:left="{xOf(tr.us)}px"
            role="slider"
            tabindex="0"
            aria-label={tr.edge === 'start' ? 'Shown from' : 'Shown until'}
            aria-valuetext={clock(tr.us)}
            aria-valuenow={tr.us / 1000}
            onpointerdown={event => trimDown(event, index, tr.span, tr.edge, tr.us)}
            onkeydown={event => trimKey(event, index, tr.span, tr.edge, tr.us)}
          ></span>
        {/each}
        {#each lane.motion as m (m.left)}
          <span class="motion" class:hold={m.hold} style:left="{m.left}px" style:width="{m.width}px"></span>
        {/each}
        {#each lane.keys as key (key.us)}
          <button
            type="button"
            class="key"
            class:hold={key.hold}
            class:sel={selected && Math.abs(key.us - t) <= 1}
            style:left="{xOf(keyUs(index, key.us))}px"
            aria-label="Keyframe at {clock(key.us)}"
            aria-keyshortcuts="ArrowLeft ArrowRight Alt+ArrowLeft Alt+ArrowRight"
            use:tooltipAction={{ content: `Keyframe at ${clock(key.us)}` }}
            onpointerdown={event => keyDown(event, index, key.us)}
            onpointermove={keyMove}
            onpointerup={keyUp}
            onpointercancel={keyCancel}
            onkeydown={event => keyKey(event, index, key.us)}
          ></button>
        {/each}
        {#if inView(t)}<span class="playhead" style:left="{xOf(t)}px"></span>{/if}
        </div>
      </div>
    {/each}

    {#if ui.clicks.length > 0}
      <span class="gutter lane-head"><span class="one-line">Clicks</span></span>
      <div class="lane" role="presentation">
        <div class="track">
          {#each ui.clicks as c (c)}
            {#if inView(c)}<span class="click" style:left="{xOf(c)}px" use:tooltipAction={{ content: `Click at ${clock(c)}. C goes to the frame after the next click.` }}></span>{/if}
          {/each}
          {#if inView(t)}<span class="playhead" style:left="{xOf(t)}px"></span>{/if}
        </div>
      </div>
    {/if}

    <span class="gutter zoom">
      <button type="button" class="zoom-btn" aria-label="Zoom out" aria-keyshortcuts="-" disabled={!zoomed} use:tooltipAction={{ content: 'Zoom out' }} onclick={zoomOut}><Minus size={16} strokeWidth={1.75} /></button>
      <button type="button" class="zoom-btn" aria-label="Zoom in" aria-keyshortcuts="+" disabled={zoomInTo === null} use:tooltipAction={{ content: 'Zoom in' }} onclick={zoomIn}><Plus size={16} strokeWidth={1.75} /></button>
    </span>
    <div class="overview" role="presentation" onpointerdown={overviewDown} onpointermove={overviewMove} onpointerup={() => (pan = null)}>
      <div class="track">
      {#each overview.gaps as g (g.left)}
        <span class="gap" style:left="{g.left}px" style:width="{g.width}px"></span>
      {/each}
      {#each overview.marks as us (us)}
        <span class="mark" style:left="{ox(us)}px"></span>
      {/each}
      <span
        class="window"
        data-edge="move"
        style:left="{ox(view.startUs) - (view.startUs <= 0 ? LANE_MARGIN : 0)}px"
        style:width="{Math.max(8, ox(viewEndUs) - ox(view.startUs)) + (view.startUs <= 0 ? LANE_MARGIN : 0) + (viewEndUs >= durationUs ? LANE_MARGIN : 0)}px"
        role="slider"
        tabindex="0"
        aria-label="Shown in the lanes"
        aria-keyshortcuts="ArrowLeft ArrowRight + -"
        aria-valuemin={0}
        aria-valuemax={durationUs / 1000}
        aria-valuenow={Math.round(view.startUs / 1000)}
        aria-valuetext="{clock(view.startUs)} to {clock(viewEndUs)}"
        use:tooltipAction={{ content: `Shown in the lanes: ${clock(view.startUs)} to ${clock(viewEndUs)}. Drag it, or drag an end.` }}
        onkeydown={overviewKey}
      >
        <span class="grip" data-edge="start"></span>
        <span class="grip end" data-edge="end"></span>
      </span>
      <span class="now" style:left="{ox(t)}px"></span>
      </div>
    </div>
  </div>
</div>

<style>
  /* Rhythm (3.20): the video, 8 px, play row 36, keyframe row 36, ruler 32, lanes 32 each 4 apart, the view row 28, 16 px under it.
     Narrow (a phone), the bar keeps to its own few rows under the frame: see the container query at the end. */
  .video {
    display: flex;
    flex-direction: column;
    container-type: inline-size;
    padding: 8px 16px 16px;
    border-top: 1px solid var(--c-border);
    background: var(--c-white);
  }
  .transport {
    display: flex;
    flex-direction: column;
    margin-bottom: 8px;
  }
  .row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-height: 36px;
  }
  .swap {
    display: inline-grid;
  }
  .swap > span {
    grid-area: 1 / 1;
  }
  .swap > .off {
    visibility: hidden;
  }
  .time {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    font-size: var(--text-sm);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .time :global(.input) {
    width: 84px;
    flex: none;
  }
  .of {
    color: var(--c-darkgrey);
    user-select: none;
    -webkit-user-select: none;
  }
  /* Zoom out and Zoom in, in the gutter beside the overview, so the overview spans the ruler exactly. */
  .zoom {
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .zoom-btn {
    position: relative;
    display: inline-grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: var(--rounded-field);
    background: none;
    color: var(--c-black);
    cursor: pointer;
  }
  .zoom-btn::after {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: var(--c-black);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--transition-fast) var(--ease-standard);
  }
  .zoom-btn:hover::after {
    opacity: var(--state-hover);
  }
  .zoom-btn:active::after {
    opacity: var(--state-pressed);
  }
  .zoom-btn:disabled {
    color: var(--c-darkgrey);
    cursor: default;
  }
  .zoom-btn:disabled::after {
    display: none;
  }
  .zoom-btn:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
  }
  .one-line {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* The timeline is a surface to drag on: its labels never take a text selection. */
  .rows {
    display: grid;
    row-gap: 4px;
    user-select: none;
    -webkit-user-select: none;
    grid-template-columns: 96px minmax(0, 1fr);
    align-items: center;
  }
  .gutter {
    min-width: 0;
  }
  /* The time ruler: labels above, tick lines touching the lanes; a press or a drag seeks. */
  .ruler {
    position: relative;
    height: 32px;
    cursor: pointer;
    touch-action: none;
  }
  .ruler:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
    border-radius: var(--rounded);
  }
  /* A tick is a line at its exact time; its label is centred above it (one at the left edge starts at it). */
  .tick {
    position: absolute;
    bottom: 0;
    height: 6px;
    border-left: 1px solid var(--c-darkgrey);
    pointer-events: none;
  }
  .tick-label {
    position: absolute;
    bottom: 12px;
    left: 0;
    transform: translateX(-50%);
    font-size: var(--text-xs);
    line-height: 16px;
    color: var(--c-darkgrey);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .tick.first .tick-label {
    transform: none;
  }
  /* While dragging, the labels under the riding time step aside. */
  .tick.covered .tick-label {
    visibility: hidden;
  }
  .tick.frame {
    height: 4px;
    border-color: var(--c-darkgrey);
    opacity: 0.5;
  }
  /* The playhead's head: a downward point on the ruler; its line runs on through the lanes. */
  .pin {
    position: absolute;
    top: 20px;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: var(--c-black);
    pointer-events: none;
  }
  .pin::before {
    content: '';
    position: absolute;
    top: -2px;
    left: -5px;
    width: 12px;
    height: 8px;
    background: var(--c-black);
    clip-path: polygon(0 0, 100% 0, 50% 100%);
  }
  /* While dragging, the time rides on the head, over the labels. */
  .pin-time {
    position: absolute;
    bottom: 14px;
    left: 1px;
    transform: translateX(-50%);
    padding: 0 4px;
    border-radius: var(--rounded);
    background: var(--c-black);
    color: var(--c-white);
    font-size: var(--text-xs);
    line-height: 16px;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .pin-time.first {
    transform: translateX(-8px);
  }
  .pin-time.last {
    transform: translateX(calc(-100% + 8px));
  }
  .lane-head {
    display: flex;
    align-items: center;
    height: 32px;
    overflow: hidden;
  }
  /* The lane reaches 8 px past the track each side (LANE_MARGIN); its marks sit on the track, on the ruler's time axis. */
  .lane {
    position: relative;
    margin-inline: -8px;
    height: 32px;
    border-radius: var(--rounded);
    background: var(--c-lightgrey);
    cursor: pointer;
    touch-action: none;
  }
  .track {
    position: absolute;
    inset: 0 8px;
  }
  .lane.on {
    outline: 2px solid var(--c-black);
    outline-offset: 2px;
  }
  .gap {
    position: absolute;
    top: 0;
    bottom: 0;
    background: repeating-linear-gradient(45deg, var(--c-faint) 0 1px, transparent 1px 6px);
  }
  /* A lane has two tracks: keyframes and how the shape moves on top (centre 11 px), when the outline counts below (the bar). */
  .bar {
    position: absolute;
    top: 21px;
    height: 6px;
    border-radius: 2px;
    background: var(--c);
  }
  .bar.dashed {
    background: repeating-linear-gradient(90deg, var(--c) 0 6px, transparent 6px 10px);
  }
  /* Between two keyframes: a line where the shape moves smoothly, dashed where it holds until the next. */
  .motion {
    position: absolute;
    top: 10px;
    height: 2px;
    background: var(--c-black);
    pointer-events: none;
  }
  .motion.hold {
    background: repeating-linear-gradient(90deg, var(--c-black) 0 4px, transparent 4px 8px);
  }
  .trim {
    position: absolute;
    top: 18px;
    width: 4px;
    height: 12px;
    margin-left: -2px;
    border-radius: 1px;
    background: var(--c-darkgrey);
    cursor: ew-resize;
  }
  .trim:hover {
    background: var(--c-black);
  }
  .trim:focus-visible {
    background: var(--c-black);
    outline: 2px solid var(--c-info);
    outline-offset: 2px;
  }
  /* A keyframe: a 12 px diamond in ink (hold: a square), its hit area 24 px. */
  .key {
    position: absolute;
    top: -1px;
    width: 24px;
    height: 24px;
    margin-left: -12px;
    padding: 0;
    border: 0;
    background: transparent;
    cursor: grab;
  }
  .key::before {
    content: '';
    position: absolute;
    top: 6px;
    left: 6px;
    width: 12px;
    height: 12px;
    background: var(--c-black);
    transform: rotate(45deg) scale(0.75);
  }
  .key.hold::before {
    transform: none;
  }
  .key.sel::before {
    outline: 2px solid var(--c-black);
    outline-offset: 2px;
  }
  .key:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 4px;
  }
  .click {
    position: absolute;
    top: 25%;
    width: 2px;
    height: 50%;
    margin-left: -1px;
    border-radius: 1px;
    background: var(--c-darkgrey);
  }

  .playhead {
    position: absolute;
    top: -2px;
    bottom: -2px;
    width: 2px;
    margin-left: -1px;
    background: var(--c-black);
    pointer-events: none;
  }
  /* The whole video, 8 px under the lanes: keyframes as hairlines, the playhead, and the stretch shown. */
  .overview {
    position: relative;
    margin-inline: -8px;
    height: 16px;
    border-radius: var(--rounded);
    background: var(--c-lightgrey);
    cursor: pointer;
    touch-action: none;
  }
  .mark {
    position: absolute;
    top: 4px;
    bottom: 4px;
    width: 1px;
    background: var(--c-darkgrey);
    pointer-events: none;
  }
  .now {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: var(--c-black);
    pointer-events: none;
  }
  /* The window: a scrollbar thumb over the whole video, its ends the zoom grips. */
  .window {
    position: absolute;
    top: 0;
    bottom: 0;
    border-radius: var(--rounded);
    background: color-mix(in srgb, var(--c-black) 14%, transparent);
    cursor: grab;
  }
  .window:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
  }
  .grip {
    position: absolute;
    top: 0;
    bottom: 0;
    left: -5px;
    width: 10px;
    cursor: ew-resize;
  }
  .grip.end {
    left: auto;
    right: -5px;
  }
  .grip::before {
    content: '';
    position: absolute;
    top: 3px;
    bottom: 3px;
    left: 4px;
    width: 2px;
    border-radius: 1px;
    background: var(--c-white);
  }
  /* Narrow (a phone, a small window): the transport and the keyframe
     controls share one flow that wraps, play, frame steps and time first, so
     no control is ever out of sight; the play and frame buttons drop their
     words (named still for screen readers). The lanes scroll between the
     ruler and the overview, which stay put, so many outlines never push the
     frame off the screen. */
  @container (max-width: 640px) {
    .transport {
      flex-direction: row;
      flex-wrap: wrap;
      align-items: center;
      gap: 4px 8px;
      margin-bottom: 4px;
    }
    .row {
      display: contents;
    }
    .time {
      flex: none;
    }
    .word {
      position: absolute;
      width: 1px;
      height: 1px;
      overflow: hidden;
      clip-path: inset(50%);
      white-space: nowrap;
    }
    .rows {
      grid-template-columns: 72px minmax(0, 1fr);
      max-height: 28dvh;
      overflow-y: auto;
      overscroll-behavior-y: contain;
    }
    .rows > .gutter:first-child,
    .ruler {
      position: sticky;
      top: 0;
      z-index: 1;
      align-self: stretch;
      background: var(--c-white);
    }
    .zoom,
    .overview {
      position: sticky;
      bottom: 0;
      z-index: 1;
    }
    .zoom {
      align-self: stretch;
      background: var(--c-white);
    }
    /* The overview is thinner than its row: white above and below it hides the lanes scrolling past. */
    .overview {
      box-shadow:
        0 -6px 0 var(--c-white),
        0 6px 0 var(--c-white);
    }
  }
  @media (pointer: coarse) {
    .row {
      min-height: 52px;
    }
    .ruler,
    .lane,
    .lane-head,
    .overview {
      height: var(--hit-coarse);
    }
    .zoom-btn {
      width: var(--hit-coarse);
      height: var(--hit-coarse);
    }
    .grip {
      left: -16px;
      width: 32px;
    }
    .grip.end {
      right: -16px;
    }
    .grip::before {
      left: 15px;
    }
    .key {
      width: var(--hit-coarse);
      height: var(--hit-coarse);
      margin-left: -22px;
      top: -6px;
    }
    .motion {
      top: 15px;
    }
    .bar {
      top: 30px;
      height: 8px;
    }
    .key::before {
      top: 16px;
      left: 16px;
    }
    .trim {
      top: 26px;
      height: 16px;
      width: 16px;
      margin-left: -8px;
      background: transparent;
    }
  }
</style>
