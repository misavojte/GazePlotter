<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import type { OutlineShape } from '$lib/data/types'
  import type { Track } from '$lib/data/hits/types'
  import { holds, isShownAt, isStill, keyIndexAt, shapeAt, type TrackEdit } from '$lib/data/aois/outlines'
  import { CONFIRM_MS, reducedMotion } from '$lib/shared/motion'
  import { getLibraryUi } from './ui.svelte'
  import { FixationTable } from '$lib/data/library/fixationTable'
  import { canOutline, droppedCorner, isSketch } from './steps'
  import { BAND_HEIGHT, drawCanvasBand } from '$lib/plots/shared/drawCanvasPlaceholder'
  import { noGazeFileWords, noGazeStimulusWords, noPictureWords, REFUSE } from '$lib/data/library/words'
  import {
    dotAlpha,
    DOT_RADIUS,
    FOCUS_FILL_ALPHA,
    FOCUS_STROKE,
    HANDLE,
    HANDLE_BORDER,
    HANDLE_FIRST,
    haloStroke,
    INK,
    MUTED,
    NOT_COUNTED_DASH,
    OTHER_ALPHA_FOCUS,
    OTHER_ALPHA_LIST,
    OTHER_STROKE,
    PATH_DOT,
    PATH_STROKE,
    PULSE_ALPHA,
    PULSE_FROM,
    PULSE_TO,
    RING_RADIUS,
    RING_STARTS,
    RING_STOPS,
    RING_STROKE,
    STAGE,
    PICTURE_EDGE,
    TASK_WASH,
    VIDEO_BLANK,
    WHITE,
    CROSSED,
    HIDDEN_DOTS,
    withAlpha,
  } from './paint'
  import {
    frameCorners,
    fromCorners,
    handleCursor,
    handlesOf,
    isUsable,
    moveCorner,
    resizeTo,
    rotateAngle,
    rotateStem,
    snapAngle,
    turnTo,
    type Handle,
    type HandleMode,
    type HandlePlace,
  } from './geometry'
  import { centreOf, containsPoint, cornerPoints, crossingEdges, translateShape, type Point } from '$lib/data/aois/shape'
  import { turnCos, turnSin } from '$lib/data/hits/track'
  import { PIXEL_ZOOM } from '../stage'
  import { Camera } from '$lib/shared/camera/camera.svelte'
  import { toScreen as screenOf, toWorld, type Insets } from '$lib/shared/camera/core'

  /**
   * The picture with its outlines and fixations, and the outline editor
   * (3.14, 3.15, 3.21; constants in paint.ts).
   *
   * Every fixation is coloured by the AOI it counts in. On an AOI page the
   * AOI's own outlines are in front (dashed only when it does not count
   * them): a drag edits one in place and commits on release, a click opens
   * its page. Other outlines are thinner, never dashed, and take no clicks.
   * Every stroke has a white halo. Nothing to choose floats on the picture:
   * a drawing task (New AOI, Add outline) picks its shape in a step beside
   * it, and the picture only takes the drag or the corners. The drawn
   * outline is committed on release (the polygon on closing), and from then
   * on it is edited like any outline, each edit one undo step; it is the
   * only outline the task edits. During a task
   * the picture is washed. Rings mark the fixations a change starts
   * and stops counting (ink and darkgrey, never red); the Check's rings
   * sentence explains them.
   *
   * Without gaze X and Y, or without a picture, one permanent band above
   * the picture says why (the picture is fitted below it, so the band never
   * covers it), painted on the canvas so it survives an export.
   *
   * The shared camera: Ctrl + scroll or two fingers zoom, a drag on empty
   * picture pans when no tool is armed, the middle button always pans,
   * double-click fits (not while drawing, where clicks place corners).
   *
   * The selected outline carries its frame: eight resize squares along its
   * own axes and a rotate handle (fewer squares when it is small on screen;
   * the rotate handle below it when its top is off screen). A polygon in
   * corners mode (its Drag moves row) carries its corners and the edge
   * middles where a click adds one; a click on a corner selects it. A
   * polygon whose edges cross shows them red. An outline hidden at the
   * playhead shows dotted and takes no edits. A press on an editable
   * outline (its body, a handle, a corner) pauses a playing video, so the
   * edit keys the frame seen at the press.
   */
  const ui = getLibraryUi()

  let canvas = $state<HTMLCanvasElement | null>(null)
  let image = $state.raw<HTMLImageElement | null>(null)

  const media = $derived(ui.stimulus?.media ?? null)

  /** The band above the picture (3.15): no gaze wins over no picture; the file words only when no stimulus has gaze X and Y. */
  const band = $derived.by((): { fact: string; step: string } | null => {
    const st = ui.stimulus
    if (st === null) return null
    if (!st.hasGazePositions) return ui.anyGaze ? noGazeStimulusWords(st.name) : noGazeFileWords(ui.software)
    if (st.media === null) return noPictureWords(st.name)
    return null
  })
  const scope = $derived(ui.scope)
  const url = $derived(scope === null ? null : ui.mediaUrl(scope))
  const frameUs = $derived(ui.player.frameUs)
  const timeUs = $derived(ui.isVideo ? ui.player.us : 0)

  $effect(() => {
    const src = url
    image = null
    if (!src || ui.isVideo) return
    const img = new Image()
    img.onload = () => {
      if (url === src) image = img
    }
    img.src = src
  })


  // ── What is on the picture ────────────────────────────────────────────────

  /** Outline parts per AOI on the open stimulus. */
  const outlineMap = $derived.by(() => {
    void ui.version
    const s = scope
    const out = new Map<string, readonly Track[]>()
    if (s === null || !canOutline(ui.stimulus)) return out
    for (const aoi of ui.items) if (aoi.outlined.includes(s)) out.set(aoi.name, ui.data.outlines(s, aoi.name))
    return out
  })

  /** The fixations to draw: a table the library refills, read only while drawing. */
  const noDots = new FixationTable()
  const dots = $derived.by(() => {
    void ui.version
    const s = scope
    if (s === null || !ui.stimulus?.hasGazePositions) return noDots
    if (ui.isVideo) return ui.data.fixations(s, timeUs, timeUs + frameUs)
    return ui.data.fixations(s)
  })

  /** Each AOI's dot colour in catalog order: a colour being picked shows live. */
  const dotFills = $derived(ui.items.map(a => colorFor(a.name, a.color)))

  /** The AOI the picture is about: the open one, the task's, or the hovered row's. */
  const focus = $derived.by((): string | null => {
    const task = ui.task
    const named = (name: string) => ui.aoiNamed(name)?.name ?? name
    if (task && 'aoi' in task) return task.aoi === null ? null : named(task.aoi)
    // A join: the AOI last tapped, else the one AOI an AOI page joins, else the AOI they join into.
    if (task?.kind === 'join') {
      const id = ui.peek ?? (task.ids.length === 1 && !task.pick ? task.ids[0] : task.into)
      return id === null ? null : (ui.item(id)?.name ?? null)
    }
    if (task) return null
    return ui.openAoi?.name ?? ui.hovered
  })

  /** An AOI's colour on the picture: a colour being picked shows live. */
  const colorFor = (name: string, color: string) => (ui.colorPreview && ui.colorPreview.subject === name ? ui.colorPreview.color : color)

  /** The drawing task (New AOI, Add outline) on its own stimulus; elsewhere the picture is for looking. */
  const sketch = $derived(isSketch(ui.task) && ui.task.stimulus === scope && canOutline(ui.stimulus) ? ui.task : null)
  /** The one outline a drawing task edits once drawn (its index on the focus AOI), else null. */
  const taskPart = $derived(sketch?.drawn?.part ?? null)
  /** Outlines take drags: the open AOI's outside a task, the drawn one inside a drawing task. */
  const editable = $derived((ui.openAoi !== null && ui.task === null) || taskPart !== null)
  /** Whether outline `index` of the focus AOI takes edits here. */
  const takesEdits = (index: number) => taskPart === null || index === taskPart
  /** The outline a redraw replaces, until the new one is drawn (its index on the focus AOI): painted faint. */
  const replaced = $derived(sketch?.kind === 'outline' && sketch.drawn === null ? sketch.redraw : null)
  /** The shape armed: picked in the task's Draw step, until an outline is drawn. */
  const drawing = $derived(sketch && sketch.drawn === null ? sketch.tool : null)
  /** The polygon corners placed so far, held by the task so Esc and Cancel guard them. */
  const polygon = $derived.by((): Point[] => {
    const c = sketch?.corners ?? []
    const out: Point[] = []
    for (let i = 0; i + 1 < c.length; i += 2) out.push({ x: c[i], y: c[i + 1] })
    return out
  })
  /** The colour a drawn outline will have: its AOI's, or the new AOI's. */
  const drawColor = $derived.by(() => {
    void ui.version
    if (sketch?.kind === 'outline') return ui.aoiNamed(sketch.aoi)?.color ?? INK
    return ui.data.newColor()
  })

  // ── The camera ────────────────────────────────────────────────────────────

  const mw = $derived(media?.width ?? 1280)
  const mh = $derived(media?.height ?? 800)
  /** Fitted below the band (when there is one), so the band covers no pixel of it. */
  const insets = (): Insets => ({ top: (band ? BAND_HEIGHT : 0) + 24, right: 24, bottom: 24, left: 24 })
  const camera = new Camera({ maxZoom: () => PIXEL_ZOOM, insets, content: () => ({ left: 0, top: 0, right: mw, bottom: mh }) })
  const width = $derived(camera.size?.width ?? 0)
  const height = $derived(camera.size?.height ?? 0)
  const view = $derived(camera.view)

  // A new stimulus starts fitted.
  $effect(() => {
    void scope
    untrack(() => camera.fitNow())
  })

  const toScreen = (p: Point): Point => screenOf(view, p.x, p.y)

  function toMedium(event: PointerEvent): Point {
    const rect = canvas?.getBoundingClientRect()
    return toWorld(view, event.clientX - (rect?.left ?? 0), event.clientY - (rect?.top ?? 0))
  }

  // ── Editing ───────────────────────────────────────────────────────────────

  /** The outline a gesture took at its press (AOI, stimulus, index): it commits there, whatever the screen shows by then. */
  type Took = { aoi: string; stimulus: number; part: number }
  type Drag =
    | { mode: 'draw'; kind: 'box' | 'ellipse'; start: Point; now: Point }
    | ({ mode: 'move'; start: Point; from: OutlineShape; shape: OutlineShape; moved: boolean; seekTo: number | null } & Took)
    | ({ mode: 'handle'; handle: Handle; grip: Point; start: Point; moved: boolean; from: OutlineShape; shape: OutlineShape; angle: number; below: boolean } & Took)

  let drag = $state.raw<Drag | null>(null)
  let pointer = $state.raw<Point | null>(null)
  /** Ends the gesture under way (a drag or an arrow nudge): Undo and Redo come back. */
  let endGesture: (() => void) | null = null
  /** A press on empty picture, in screen px: released without moving, it is a click. */
  let emptyPress: { x: number; y: number } | null = null
  onDestroy(() => endGesture?.())

  /** A drag starts: a gesture until its release, which Esc cancels (the outline stays as it was). */
  function startDrag(d: Drag) {
    endGesture?.()
    drag = d
    endGesture = ui.grab(() => (drag = null))
  }

  /** The drag ends: its preview goes, the gesture ends. */
  function stopDrag(): Drag | null {
    const d = drag
    drag = null
    endGesture?.()
    endGesture = null
    return d
  }

  /** How far the rotate handle stands off an outline's frame, in screen pixels. */
  const ROTATE_LIFT = 24
  /** Under this many screen pixels a press on a handle is a click. */
  const CLICK_SLOP = 4
  /** How near a handle a press takes it, in screen pixels: wider for a finger. */
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches
  const REACH = coarse ? 20 : 12

  /** Outline `index` of the focus AOI shows its corners (a polygon whose Drag moves row says Corners). */
  const modeFor = (index: number, shape: OutlineShape): HandleMode => (focus !== null && shape.kind === 'polygon' && ui.cornersOn(focus, index) ? 'corners' : 'frame')
  /** Where the frame's handles go: the rotate handle above the frame, or below it when above would leave the canvas. */
  function placeFor(shape: OutlineShape): HandlePlace {
    const zoom = view.zoom
    const f = handlesOf(shape, 'frame', { zoom, lift: ROTATE_LIFT, below: false })[0]
    const top = toScreen(f.at)
    return { zoom, lift: ROTATE_LIFT, below: top.y < 0 || top.x < 0 || top.x > width }
  }
  const handleList = (index: number, shape: OutlineShape) => handlesOf(shape, modeFor(index, shape), placeFor(shape))

  /** The shape a part shows now: mid-drag, the dragged one; null while it is hidden at the playhead. */
  function shown(part: Track, index: number, aoi: string): OutlineShape | null {
    if ((drag?.mode === 'move' || drag?.mode === 'handle') && drag.stimulus === scope && drag.aoi === aoi && drag.part === index) return drag.shape
    const n = nudging
    if (n !== null && n.stimulus === scope && n.aoi === aoi && n.part === index) return nudged(n.from, n.corner, n.dx, n.dy)
    if (!isShownAt(part.hidden, timeUs)) return null
    return shapeAt(part, timeUs)
  }

  const focusParts = $derived(focus ? (outlineMap.get(focus) ?? []) : [])

  const selectedShape = $derived.by((): OutlineShape | null => {
    const i = ui.selected
    if (i === null || !focus || !editable) return null
    const part = focusParts[i]
    return part ? shown(part, i, focus) : null
  })

  /** The moving outline whose motion path shows: the selected one that takes edits (in a drawing task, the drawn one). */
  const movingPart = $derived.by((): Track | null => {
    if (!ui.isVideo || !editable || ui.selected === null) return null
    const part = focusParts[ui.selected] ?? null
    return part && !isStill(part) ? part : null
  })
  /** Its keyframes' centres as x, y pairs (the middle of each shape's box), once per outline: read straight from its geometry. */
  const pathCentres = $derived(movingPart ? keyCentres(movingPart) : null)
  /** On a keyframe (or still), a drag changes that shape: solid handles. Between keyframes a drag adds one: hollow handles. */
  const onKey = (part: Track | null) => part === null || isStill(part) || keyIndexAt(part, timeUs) >= 0

  /** A keyframe dot of the motion path under `p`, other than the one at the playhead (that one is the outline itself). */
  function keyDotAt(p: Point): number | null {
    const part = movingPart
    const at = pathCentres
    if (!part || !at) return null
    const reach = 10 / view.zoom
    const times = part.keyTimeUs
    for (let k = 0; k < times.length; k++) if (Math.abs(times[k] - timeUs) > 1 && Math.hypot(at[k * 2] - p.x, at[k * 2 + 1] - p.y) <= reach) return times[k]
    return null
  }

  type Grip = { handle: Handle; at: Point }

  /** The handle of `shape` under `p` and where it is, the last listed winning (corners over the edge middles). */
  function handleOf(index: number, shape: OutlineShape, p: Point): Grip | null {
    const reach = REACH / view.zoom
    let hit: Grip | null = null
    for (const h of handleList(index, shape)) if (Math.hypot(h.at.x - p.x, h.at.y - p.y) <= reach) hit = h
    return hit
  }

  /** A handle drag's target: the handle itself moved as far as the pointer, so a press beside it does not jump. */
  const target = (d: { grip: Point; start: Point }, p: Point): Point => ({ x: d.grip.x + p.x - d.start.x, y: d.grip.y + p.y - d.start.y })

  function handleAt(p: Point): Grip | null {
    const shape = selectedShape
    const i = ui.selected
    return shape && i !== null ? handleOf(i, shape, p) : null
  }

  /** The outlines of `aoi` under the point, topmost first (hidden ones take no press). */
  function partsAt(p: Point, aoi: string): number[] {
    const parts = outlineMap.get(aoi) ?? []
    const out: number[] = []
    for (let i = parts.length - 1; i >= 0; i--) {
      const s = shown(parts[i], i, aoi)
      if (s && containsPoint(s, p.x, p.y)) out.push(i)
    }
    return out
  }

  function partAt(p: Point, aoi: string): number {
    return partsAt(p, aoi)[0] ?? -1
  }

  /** Where the last click (a press without a drag) on an outline landed: a second one there goes to the next outline down. */
  let lastClick: Point | null = null

  /**
   * The editable outline a press at `p` takes: the selected one wins over
   * outlines lying on top of it; a second click in the same spot, without a
   * drag between, goes to the next outline in the stack.
   */
  function pressedPart(p: Point): number {
    if (focus === null) return -1
    const stack = partsAt(p, focus).filter(takesEdits)
    if (stack.length === 0) return -1
    const sel = ui.selected
    const at = sel === null ? -1 : stack.indexOf(sel)
    const again = lastClick !== null && Math.hypot(lastClick.x - p.x, lastClick.y - p.y) * view.zoom < CLICK_SLOP
    if (at >= 0 && again) return stack[(at + 1) % stack.length]
    return at >= 0 ? stack[at] : stack[0]
  }

  /** The AOI whose outline is under the point, topmost first. */
  function aoiAt(p: Point): string | null {
    for (const aoi of [...ui.items].reverse()) if (partAt(p, aoi.name) >= 0) return aoi.name
    return null
  }

  /** A finger placed the last corner: a pinch that follows takes it back. */
  let touchCorner = false

  /** Two fingers landed: what the first one started is dropped. */
  function pinchStarts() {
    stopDrag()
    emptyPress = null
    if (touchCorner && sketch) ui.task = droppedCorner(sketch)
    touchCorner = false
  }

  function down(event: PointerEvent) {
    touchCorner = false
    emptyPress = null
    endNudge()
    if (camera.pinching || event.button !== 0 || scope === null || media === null) return
    const p = toMedium(event)
    const tool = drawing
    if (tool === 'polygon') {
      if (!sketch) return
      const first = polygon[0]
      if (first && polygon.length >= 3 && Math.hypot(first.x - p.x, first.y - p.y) * view.zoom <= 12) {
        ui.closePolygon()
      } else {
        ui.placeCorner(p.x, p.y)
        touchCorner = event.pointerType === 'touch'
      }
      return
    }
    if (tool) {
      canvas?.setPointerCapture(event.pointerId)
      startDrag({ mode: 'draw', kind: tool, start: p, now: p })
      return
    }
    // A keyframe dot on the motion path: a click takes the playhead there (selecting that keyframe). On the outline itself a drag still moves it.
    const dot = keyDotAt(p)
    const under = editable ? pressedPart(p) : -1
    const onOutline = under >= 0
    if (dot !== null && !onOutline) {
      ui.player.seek(dot)
      return
    }
    if (!editable) {
      // Outside a page and a task, a press on an outline is a click on its row: it shows the AOI, nothing else.
      const hit = ui.task === null && ui.screen === null && !ui.pageOpen ? aoiAt(p) : null
      const row = hit === null ? null : ui.rowOf(hit)
      if (row !== null) ui.open(row)
      else camera.pan(event)
      return
    }
    const handle = handleAt(p)
    const selected = ui.selected
    if (handle && selected !== null && selectedShape && focus) {
      // A press on an editable outline stops a playing video: the edit keys the frame seen at the press.
      ui.player.pause()
      canvas?.setPointerCapture(event.pointerId)
      // A press on a corner selects it (its delete control shows); a drag also moves it.
      if (handle.handle.kind === 'corner') ui.selectCorner(focus, selected, handle.handle.index)
      const below = handle.handle.kind === 'rotate' && placeFor(selectedShape).below
      startDrag({ mode: 'handle', aoi: focus, stimulus: scope, part: selected, handle: handle.handle, grip: handle.at, start: p, moved: false, from: selectedShape, shape: selectedShape, angle: selectedShape.angle, below })
      return
    }
    const index = onOutline ? under : -1
    if (index >= 0 && focus) {
      const shape = shown(focusParts[index], index, focus)
      if (!shape) return
      ui.player.pause()
      canvas?.setPointerCapture(event.pointerId)
      startDrag({ mode: 'move', aoi: focus, stimulus: scope, part: index, start: p, from: shape, shape, moved: false, seekTo: dot })
      return
    }
    // A press on empty picture pans; released without moving it is a click, which leaves the outline page and drops the handles (in up).
    emptyPress = { x: event.clientX, y: event.clientY }
    camera.pan(event)
  }

  function move(event: PointerEvent) {
    if (camera.pinching || camera.panning) return
    const p = toMedium(event)
    pointer = p
    const d = drag
    if (!d) return
    if (d.mode === 'draw') drag = { ...d, now: p }
    else if (d.mode === 'move') {
      const moved = d.moved || Math.hypot(p.x - d.start.x, p.y - d.start.y) * view.zoom >= CLICK_SLOP
      drag = { ...d, moved, shape: translateShape(d.from, p.x - d.start.x, p.y - d.start.y) }
    } else {
      const moved = d.moved || Math.hypot(p.x - d.start.x, p.y - d.start.y) * view.zoom >= CLICK_SLOP
      if (!moved) return
      const to = target(d, p)
      const h = d.handle
      if (h.kind === 'rotate') {
        // The turn adds up across the drag (past half a turn too); it lands on 15 degree steps unless Shift is held.
        const angle = rotateAngle(d.from, to, d.angle, d.below)
        drag = { ...d, moved, angle, shape: turnTo(d.from, snapAngle(angle, event.shiftKey)) }
      } else if (h.kind === 'edge') drag = { ...d, moved, shape: resizeTo(d.from, h.sx, h.sy, to, event.shiftKey) }
      else drag = { ...d, moved, shape: moveCorner(d.from, h, to) }
    }
  }

  function up(event: PointerEvent) {
    const press = emptyPress
    emptyPress = null
    // A click on empty picture: back from the outline page, handles dropped (a drawing task keeps its outline's). A pan changes no selection.
    if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) < CLICK_SLOP && taskPart === null) ui.keep(null)
    const d = stopDrag()
    if (!d) return
    if (d.mode === 'draw') {
      const shape = fromCorners(d.kind, d.start, d.now)
      if (isUsable(shape)) ui.draw(shape)
      return
    }
    // A click on an edge middle adds a corner there in every keyframe; dragged, it also places it at this frame. A click on any other handle changes nothing.
    const corner: TrackEdit | null =
      d.mode === 'handle' && d.handle.kind === 'insert' ? { kind: 'add-corner', timeUs, index: d.handle.index, along: 0.5, shape: d.moved ? d.shape : null } : null
    if (d.mode === 'handle' && !d.moved && !corner) return
    // A click (under 4 px of movement) on a keyframe dot seeks there, elsewhere it opens the outline's page; a drag edits it.
    if (d.mode === 'move' && !d.moved) {
      lastClick = d.start
      if (d.seekTo !== null) ui.player.seek(d.seekTo)
      else ui.pick(d.part)
      return
    }
    lastClick = null
    // The outline the press took, on the stimulus it was pressed on: another stimulus since shows no preview, so nothing commits.
    if (d.stimulus !== scope) return
    if (corner) ui.editOutline(d.aoi, d.part, corner)
    else ui.reshape(d.aoi, d.part, d.shape)
  }

  /** A pointer the browser took over (a scroll, a gesture of the system): the drag is dropped, nothing commits. */
  function cancel() {
    emptyPress = null
    stopDrag()
  }

  /** The selected corner of the selected outline, when its corners show. */
  function selectedCorner(): { index: number; corner: number; shape: OutlineShape } | null {
    const i = ui.selected
    const shape = selectedShape
    if (i === null || !shape || !focus || shape.kind !== 'polygon' || !ui.cornersOn(focus, i)) return null
    const corner = ui.cornerOf(focus, i)
    return corner === null ? null : { index: i, corner, shape }
  }

  /** What the live region says about the selected corner. */
  let spoken = $state('')

  function sayCorner(shape: OutlineShape, corner: number) {
    const p = cornerPoints(shape)
    const n = p.length / 2
    spoken = `Corner ${corner + 1} of ${n}, x ${Math.round(p[2 * corner])}, y ${Math.round(p[2 * corner + 1])}.`
  }

  /** Tab in corners mode: the next (or previous) corner is selected. False past the last one, so Tab leaves the picture. */
  export function stepCorner(by: 1 | -1): boolean {
    const i = ui.selected
    const shape = selectedShape
    if (i === null || !shape || !focus || shape.kind !== 'polygon' || !ui.cornersOn(focus, i)) return false
    const n = shape.points.length / 2
    const now = ui.cornerOf(focus, i)
    const next = now === null ? (by > 0 ? 0 : n - 1) : now + by
    if (next < 0 || next >= n) {
      ui.selectCorner(focus, i, null)
      return false
    }
    ui.selectCorner(focus, i, next)
    sayCorner(shape, next)
    return true
  }

  /** Delete in corners mode: the selected corner goes (from every keyframe of its stretch). False when no corner is selected. */
  export function deleteCorner(): boolean {
    const c = selectedCorner()
    if (!c || !focus) return false
    const part = scope === null ? undefined : ui.data.outlines(scope, focus)[c.index]
    if (!part) return false
    if (c.shape.kind === 'polygon' && c.shape.points.length <= 6) {
      ui.refuse(REFUSE.fewCorners)
      return true
    }
    if (ui.editOutline(focus, c.index, { kind: 'remove-corner', timeUs, index: c.corner })) {
      ui.selectCorner(focus, c.index, null)
      spoken = 'Corner deleted.'
    }
    return true
  }

  /** Backspace while drawing a polygon: the last corner goes, as Undo takes it. True when there was one. */
  export function dropPoint(): boolean {
    if (polygon.length === 0 || !sketch) return false
    ui.history.undo()
    return true
  }

  /** Enter in drawing mode: a polygon with three corners closes; a box or oval is drawn centred, a quarter of the picture's width and height. */
  export function placeBox(): boolean {
    if (drawing === 'polygon') return ui.closePolygon()
    if (!drawing) return false
    return ui.draw(fromCorners(drawing, { x: (mw * 3) / 8, y: (mh * 3) / 8 }, { x: (mw * 5) / 8, y: (mh * 5) / 8 }))
  }

  /**
   * Arrow presses move the selected outline (or its selected corner) as a
   * live preview, like a drag: the run commits as one change when the arrows
   * are released (AoiLibrary calls {@link endNudge}), and Esc reverts it.
   */
  let nudging = $state.raw<(Took & { corner: number | null; from: OutlineShape; dx: number; dy: number }) | null>(null)

  /** The shape moved by (dx, dy) on screen: the whole outline, or with `corner` that corner alone. */
  function nudged(shape: OutlineShape, corner: number | null, dx: number, dy: number): OutlineShape {
    if (corner === null) return translateShape(shape, dx, dy)
    const p = cornerPoints(shape)
    return moveCorner(shape, { kind: 'corner', index: corner }, { x: p[2 * corner] + dx, y: p[2 * corner + 1] + dy })
  }

  /** Whether arrows move a corner: a corner is selected in corners mode. */
  export function cornerSelected(): boolean {
    return selectedCorner() !== null
  }

  /** Arrow keys: the selected corner, or else the selected outline, moves by (dx, dy) medium pixels in the preview. True when it moved. */
  export function nudge(dx: number, dy: number): boolean {
    const i = ui.selected
    const shape = selectedShape
    if (i === null || !shape || focus === null || scope === null || drag !== null || (dx === 0 && dy === 0)) return false
    const corner = selectedCorner()?.corner ?? null
    let n = nudging
    if (n === null || n.aoi !== focus || n.stimulus !== scope || n.part !== i || n.corner !== corner) {
      endNudge()
      n = { aoi: focus, stimulus: scope, part: i, corner, from: shape, dx: 0, dy: 0 }
      endGesture = ui.grab(() => (nudging = null))
    }
    nudging = n = { ...n, dx: n.dx + dx, dy: n.dy + dy }
    if (corner !== null) sayCorner(nudged(n.from, corner, n.dx, n.dy), corner)
    return true
  }

  /** The arrows were released (or another key, a press, a blur): the run of nudges commits as one change. */
  export function endNudge(): void {
    const n = nudging
    if (n === null) return
    nudging = null
    endGesture?.()
    endGesture = null
    if (n.stimulus === scope && (n.dx !== 0 || n.dy !== 0)) ui.reshape(n.aoi, n.part, nudged(n.from, n.corner, n.dx, n.dy))
  }

  // ── The confirmation pulse ────────────────────────────────────────────────

  let pulse = $state(0)
  $effect(() => {
    const c = ui.confirm
    if (!c || reducedMotion()) {
      pulse = 0
      return
    }
    const start = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / CONFIRM_MS)
      pulse = 1 - t
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  })

  const confirmed = $derived.by(() => {
    const c = ui.confirm
    if (!c || c.stimulus !== scope) return []
    const parts = outlineMap.get(c.aoi) ?? []
    const out: { index: number; shape: OutlineShape }[] = []
    parts.forEach((part, index) => {
      if (c.parts.length > 0 && !c.parts.includes(index)) return
      const s = shown(part, index, c.aoi)
      if (s) out.push({ index, shape: s })
    })
    return out
  })

  // ── Drawing ───────────────────────────────────────────────────────────────

  /**
   * The one handle look: an 8 px square with an ink border, over its halo;
   * ink-filled on a keyframe, white between keyframes. On the frame: its
   * thin outline, eight squares and a round rotate handle on a stem above.
   * On a polygon's corners: a square per corner and a small white dot in
   * the middle of each edge, where a corner can be added.
   */
  function handles(ctx: CanvasRenderingContext2D, index: number, shape: OutlineShape, keyed: boolean) {
    const mode = modeFor(index, shape)
    const place = placeFor(shape)
    const list = handlesOf(shape, mode, place)
    const selectedAt = focus !== null && mode === 'corners' ? ui.cornerOf(focus, index) : null
    // The frame's thin line shows where it is not the outline itself (a box is its own frame; corners mode shows the corners).
    if (mode === 'frame' && shape.kind !== 'box') {
      ctx.beginPath()
      frameCorners(shape).forEach((p, i) => {
        const q = toScreen(p)
        if (i === 0) ctx.moveTo(q.x, q.y)
        else ctx.lineTo(q.x, q.y)
      })
      ctx.closePath()
      haloStroke(ctx, INK, 1)
    }
    for (const h of list) {
      const q = toScreen(h.at)
      ctx.beginPath()
      if (h.handle.kind === 'insert') {
        ctx.arc(q.x, q.y, HANDLE / 2 - 1, 0, Math.PI * 2)
        ctx.fillStyle = WHITE
      } else if (h.handle.kind === 'rotate') {
        const stem = toScreen(rotateStem(shape, place.below))
        ctx.moveTo(stem.x, stem.y)
        ctx.lineTo(q.x, q.y)
        haloStroke(ctx, INK, 1)
        ctx.beginPath()
        ctx.arc(q.x, q.y, HANDLE / 2 + 1, 0, Math.PI * 2)
        ctx.fillStyle = keyed ? INK : WHITE
      } else {
        ctx.rect(q.x - HANDLE / 2, q.y - HANDLE / 2, HANDLE, HANDLE)
        ctx.fillStyle = keyed ? INK : WHITE
      }
      ctx.fill()
      haloStroke(ctx, INK, HANDLE_BORDER)
      // The selected corner: a ring round its square.
      if (h.handle.kind === 'corner' && h.handle.index === selectedAt) {
        ctx.beginPath()
        ctx.rect(q.x - HANDLE / 2 - 3, q.y - HANDLE / 2 - 3, HANDLE + 6, HANDLE + 6)
        haloStroke(ctx, INK, HANDLE_BORDER)
      }
    }
  }

  /** The edges of a polygon that cross another, red over the outline: it counts the overlap of its loops as outside. */
  function crossed(ctx: CanvasRenderingContext2D, shape: OutlineShape) {
    if (shape.kind !== 'polygon') return
    const edges = crossingEdges(shape.points)
    if (edges.length === 0) return
    const p = cornerPoints(shape)
    const n = p.length / 2
    ctx.beginPath()
    for (const i of edges) {
      const a = toScreen({ x: p[2 * i], y: p[2 * i + 1] })
      const j = (i + 1) % n
      const b = toScreen({ x: p[2 * j], y: p[2 * j + 1] })
      ctx.moveTo(a.x, a.y)
      ctx.lineTo(b.x, b.y)
    }
    haloStroke(ctx, CROSSED, FOCUS_STROKE)
  }

  /** Each key's centre (the middle of its frame) as x, y pairs, read from the outline's geometry. */
  function keyCentres(part: Track): Float32Array {
    const n = part.keyTimeUs.length
    const out = new Float32Array(n * 2)
    const g = part.geometry
    for (let k = 0; k < n; k++) {
      const a = part.keyOffsets[k]
      let u0 = Infinity
      let u1 = -Infinity
      let v0 = Infinity
      let v1 = -Infinity
      for (let i = a + 1; i + 1 < part.keyOffsets[k + 1]; i += 2) {
        u0 = Math.min(u0, g[i])
        u1 = Math.max(u1, g[i])
        v0 = Math.min(v0, g[i + 1])
        v1 = Math.max(v1, g[i + 1])
      }
      const c = turnCos(g[a])
      const s = turnSin(g[a])
      const mu = (u0 + u1) / 2
      const mv = (v0 + v1) / 2
      out[k * 2] = mu * c - mv * s
      out[k * 2 + 1] = mu * s + mv * c
    }
    return out
  }

  /**
   * The motion path: the keys' centres joined in time order, a dot per key
   * (squares hold), the one at the playhead filled. However dense the keys,
   * one line and two batched dot paths: a dot closer than its own size to
   * the last one drawn is left out, the playhead's never.
   */
  function drawPath(ctx: CanvasRenderingContext2D, part: Track, at: Float32Array) {
    const times = part.keyTimeUs
    const n = times.length
    if (n === 0 || (n === 1 && Math.abs(times[0] - timeUs) <= 1)) return
    const p0 = toScreen({ x: at[0], y: at[1] })
    ctx.beginPath()
    ctx.moveTo(p0.x, p0.y)
    for (let k = 1; k < n; k++) {
      const q = toScreen({ x: at[k * 2], y: at[k * 2 + 1] })
      ctx.lineTo(q.x, q.y)
    }
    haloStroke(ctx, INK, PATH_STROKE)
    const here = keyIndexAt(part, timeUs)
    // Round dots, then square ones: each kind one path, filled and stroked once.
    for (const square of [false, true]) {
      ctx.beginPath()
      let lastX = -Infinity
      let lastY = -Infinity
      for (let k = 0; k < n; k++) {
        if (k === here || holds(part, k) !== square) continue
        const q = toScreen({ x: at[k * 2], y: at[k * 2 + 1] })
        if (Math.hypot(q.x - lastX, q.y - lastY) < PATH_DOT * 2) continue
        lastX = q.x
        lastY = q.y
        if (square) ctx.rect(q.x - PATH_DOT, q.y - PATH_DOT, PATH_DOT * 2, PATH_DOT * 2)
        else {
          ctx.moveTo(q.x + PATH_DOT, q.y)
          ctx.arc(q.x, q.y, PATH_DOT, 0, Math.PI * 2)
        }
      }
      ctx.fillStyle = WHITE
      ctx.fill()
      haloStroke(ctx, INK, HANDLE_BORDER)
    }
    if (here >= 0) {
      const q = toScreen({ x: at[here * 2], y: at[here * 2 + 1] })
      ctx.beginPath()
      if (holds(part, here)) ctx.rect(q.x - PATH_DOT, q.y - PATH_DOT, PATH_DOT * 2, PATH_DOT * 2)
      else ctx.arc(q.x, q.y, PATH_DOT, 0, Math.PI * 2)
      ctx.fillStyle = INK
      ctx.fill()
      haloStroke(ctx, INK, HANDLE_BORDER)
    }
  }

  function path(ctx: CanvasRenderingContext2D, shape: OutlineShape) {
    ctx.beginPath()
    if (shape.kind !== 'ellipse') {
      const pts = cornerPoints(shape)
      for (let i = 0; i < pts.length; i += 2) {
        const q = toScreen({ x: pts[i], y: pts[i + 1] })
        if (i === 0) ctx.moveTo(q.x, q.y)
        else ctx.lineTo(q.x, q.y)
      }
      ctx.closePath()
      return
    }
    const c = toScreen(centreOf(shape))
    const w = (shape.u1 - shape.u0) * view.zoom
    const h = (shape.v1 - shape.v0) * view.zoom
    ctx.save()
    ctx.translate(c.x, c.y)
    ctx.rotate(shape.angle)
    ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2)
    ctx.restore()
  }

  $effect(() => {
    const el = canvas
    if (!el || width <= 0 || height <= 0) return
    const dpr = window.devicePixelRatio || 1
    el.width = Math.round(width * dpr)
    el.height = Math.round(height * dpr)
    const ctx = el.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    const { x: ox, y: oy, zoom: scale } = view
    const inTask = ui.task !== null
    const bucket = ui.screen?.kind === 'bucket' ? ui.screen.bucket : null
    const aoiPage = ui.openAoi !== null

    // The picture, or a plain frame.
    if (media) {
      // Reading the player's picture subscribes: each presented frame repaints.
      const picture = ui.isVideo ? ui.player.picture : image
      if (picture) ctx.drawImage(picture, ox, oy, mw * scale, mh * scale)
      else {
        ctx.fillStyle = media.kind === 'video' ? VIDEO_BLANK : STAGE
        ctx.fillRect(ox, oy, mw * scale, mh * scale)
      }
      ctx.strokeStyle = PICTURE_EDGE
      ctx.lineWidth = 1
      ctx.strokeRect(ox - 0.5, oy - 0.5, mw * scale + 1, mh * scale + 1)
      if (inTask) {
        ctx.fillStyle = TASK_WASH
        ctx.fillRect(ox, oy, mw * scale, mh * scale)
      }
    }

    // Fixations, coloured by the AOI they count in.
    const fills = dotFills
    const noAoiFill = ui.noAoi.color
    const focusIndex = focus ? ui.items.findIndex(a => a.name === focus) : -2
    const { count: dotCount, x: dotX, y: dotY, countsIn: dotIn, row: dotRow } = dots
    for (let i = 0; i < dotCount; i++) {
      const counts = dotIn[i]
      const qx = dotX[i] * scale + ox
      const qy = dotY[i] * scale + oy
      // A dot belongs to the focus by the focus AOI's rule, to a bucket by membership.
      let belongs: boolean | null = null
      if (inTask) belongs = focusIndex >= 0 && counts === focusIndex
      else if (bucket !== null) belongs = bucket === 'no-aoi' ? counts === -1 : bucket === 'outside' ? counts === -2 : false
      else if (aoiPage) belongs = counts === focusIndex
      ctx.globalAlpha = dotAlpha(belongs)
      if (counts === -2) {
        ctx.beginPath()
        ctx.arc(qx, qy, DOT_RADIUS, 0, Math.PI * 2)
        haloStroke(ctx, MUTED, 1.5)
        continue
      }
      ctx.fillStyle = counts >= 0 ? (fills[counts] ?? noAoiFill) : MUTED
      ctx.beginPath()
      ctx.arc(qx, qy, DOT_RADIUS, 0, Math.PI * 2)
      ctx.fill()
      ctx.strokeStyle = WHITE
      ctx.lineWidth = 1
      ctx.stroke()
    }
    ctx.globalAlpha = 1

    // Outlines: on one AOI's page only that AOI's; elsewhere (and in tasks, where the others help placing) the focus AOI's in front, the rest thinner and never dashed (the dash means only a focus outline not counted).
    const anyFocus = focus !== null || bucket !== null
    const only = aoiPage && !inTask ? (ui.openAoi?.name ?? null) : null
    const others = only !== null ? ui.items.filter(a => a.name === only) : [...ui.items].sort((a, b) => Number(a.name === focus) - Number(b.name === focus))
    for (const aoi of others) {
      const parts = outlineMap.get(aoi.name)
      if (!parts) continue
      const isFocus = aoi.name === focus
      parts.forEach((part, index) => {
        const shape = shown(part, index, aoi.name)
        // The focus AOI's outline hidden at the playhead: dotted, no fill, taking no edits (other AOIs' hidden ones are not drawn).
        if (!shape) {
          if (!isFocus || !ui.isVideo) return
          path(ctx, shapeAt(part, timeUs))
          ctx.globalAlpha = 1
          haloStroke(ctx, colorFor(aoi.name, aoi.color), OTHER_STROKE, HIDDEN_DOTS)
          return
        }
        const c = colorFor(aoi.name, aoi.color)
        path(ctx, shape)
        // The outline a redraw replaces: faint, no fill, so the new one drawn over it reads apart.
        if (isFocus && index === replaced) {
          ctx.globalAlpha = OTHER_ALPHA_FOCUS
          haloStroke(ctx, c, OTHER_STROKE)
        } else if (isFocus) {
          ctx.globalAlpha = 1
          ctx.fillStyle = withAlpha(c, FOCUS_FILL_ALPHA)
          ctx.fill()
          haloStroke(ctx, c, FOCUS_STROKE, aoi.countBy === 'outline' ? [] : NOT_COUNTED_DASH)
          crossed(ctx, shape)
        } else {
          ctx.globalAlpha = anyFocus ? OTHER_ALPHA_FOCUS : OTHER_ALPHA_LIST
          haloStroke(ctx, c, OTHER_STROKE)
        }
      })
    }
    ctx.globalAlpha = 1

    // The pulse on what was just committed.
    if (pulse > 0) {
      const c = ui.confirm
      const color = ui.items.find(a => a.name === c?.aoi)?.color ?? INK
      for (const { shape } of confirmed) {
        ctx.globalAlpha = PULSE_ALPHA * pulse
        path(ctx, shape)
        ctx.strokeStyle = color
        ctx.lineWidth = PULSE_FROM + (PULSE_TO - PULSE_FROM) * (1 - pulse)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }

    // The motion path of the moving outline: its keyframes' centres joined in time order, dots for keys (squares hold), the one at the playhead filled.
    if (movingPart && pathCentres) drawPath(ctx, movingPart, pathCentres)

    // Handles on the selected outline: the one handle look.
    const sel = selectedShape
    const selPart = ui.selected === null ? null : (focusParts[ui.selected] ?? null)
    if (sel && (!drag || drag.mode === 'handle') && ui.selected !== null) handles(ctx, ui.selected, sel, !ui.isVideo || onKey(selPart))

    // Rings on the fixations a change moves: ink starts counting for the focus AOI, darkgrey stops. The Check's rings sentence explains them.
    const rings = ui.rings
    if (rings && rings.gained.size + rings.lost.size > 0) {
      const { gained, lost } = rings
      for (let i = 0; i < dotCount; i++) {
        const row = dotRow[i]
        const isGained = gained.has(row)
        if (!isGained && !lost.has(row)) continue
        ctx.beginPath()
        ctx.arc(dotX[i] * scale + ox, dotY[i] * scale + oy, RING_RADIUS, 0, Math.PI * 2)
        haloStroke(ctx, isGained ? RING_STARTS : RING_STOPS, RING_STROKE)
      }
    }

    // The outline being drawn, before its release commits it.
    if (drag?.mode === 'draw') {
      path(ctx, fromCorners(drag.kind, drag.start, drag.now))
      ctx.fillStyle = withAlpha(drawColor, FOCUS_FILL_ALPHA)
      ctx.fill()
      haloStroke(ctx, drawColor, FOCUS_STROKE)
    }
    if (polygon.length > 0) {
      ctx.beginPath()
      polygon.forEach((p, i) => {
        const q = toScreen(p)
        if (i === 0) ctx.moveTo(q.x, q.y)
        else ctx.lineTo(q.x, q.y)
      })
      if (pointer) {
        const q = toScreen(pointer)
        ctx.lineTo(q.x, q.y)
      }
      haloStroke(ctx, drawColor, FOCUS_STROKE)
      for (const [i, p] of polygon.entries()) {
        const q = toScreen(p)
        const size = i === 0 ? HANDLE_FIRST : HANDLE
        ctx.beginPath()
        ctx.rect(q.x - size / 2, q.y - size / 2, size, size)
        ctx.fillStyle = WHITE
        ctx.fill()
        haloStroke(ctx, INK, HANDLE_BORDER)
      }
    }

    // No picture, or no gaze X and Y: one permanent band above the picture says why.
    const words = band
    if (words) drawCanvasBand(ctx, width, words.fact, words.step)
  })

  // ── Bars over the picture ─────────────────────────────────────────────────

  /** The cursor: a crosshair while drawing; over a handle the one it takes (resize along its turned direction, rotate, move); over an editable outline, move. */
  const cursor = $derived.by(() => {
    if (drawing) return 'crosshair'
    const d = drag
    if (d?.mode === 'move' || camera.panning) return 'grabbing'
    const shape = selectedShape
    if (d?.mode === 'handle') return handleCursor(d.handle, d.from.angle)
    const p = pointer
    if (!p || !editable) return 'default'
    const grip = handleAt(p)
    if (grip && shape) return handleCursor(grip.handle, shape.angle)
    return pressedPart(p) >= 0 ? 'move' : 'default'
  })
</script>

<div class="stage" {@attach camera.surface({ onPinch: pinchStarts, fits: () => !drawing })}>
  <canvas
    bind:this={canvas}
    style:cursor
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={cancel}
    onpointerleave={() => (pointer = null)}
    role="img"
    aria-label={band ? `${band.fact} ${band.step}`.trim() : ui.stimulus ? `${ui.stimulus.name} with outlines and fixations` : 'Stimulus'}
  ></canvas>
  <span class="sr-only" aria-live="polite">{spoken}</span>
</div>

<style>
  .stage {
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
  }
  canvas {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    touch-action: none;
  }
</style>
