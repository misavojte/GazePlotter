<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import Button from '$lib/shared/components/Button.svelte'
  import Select from '$lib/shared/components/Select.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { useTooltipAction } from '$lib/tooltip'
  import { getAllParticipants, mediumOfCell, stimulusMedium } from '$lib/data/engine'
  import { cleanFloat, hitTest, moveRect, resizeRect, snapStep, snapValue, type Rect } from '$lib/data/media/mediaAlignment'
  import { boundsOf, toWorld, type View } from '$lib/shared/camera/core'
  import { Camera } from '$lib/shared/camera/camera.svelte'
  import { useMediaCache } from '$lib/plots/shared/mediaCache.svelte'
  import type { AxisMediaCommand } from '$lib/data/library/partLibraryData'
  import { mediaWord, plural } from '$lib/data/library/format'
  import { recordedBy } from '$lib/data/library/participantSummary'
  import { fixationsInside, stimulusFixations, viewWorld } from './aoiOutlines'
  import Figure from './kit/Figure.svelte'
  import {
    ARROW_NUDGE,
    axisMarks,
    drawFixationDots,
    drawMedia,
    OFF_RGB,
    ON_RGB,
    PIXEL_ZOOM,
    pointerLocal,
    prepareCanvas,
    screenRect,
    splitInside,
    STAGE_INSETS,
    stimulusScreen,
    type DotScratch,
  } from './stage'

  /**
   * A screen on its stimulus's page in the Stimuli library, as one figure:
   * the screen in the eye tracker's coordinates (its size from the
   * recordings, else up to the farthest fixation), with the stimulus's
   * picture or video for everyone, or one participant's own video, where it
   * was shown, and the fixations to check it against (everyone's, or one
   * participant's): dark on the picture, orange off it. Dashed guides run
   * from the picture's edges to the axes, labelled with the edges' values,
   * so the fields under the stage read as places. A picture or video for
   * everyone moves by dragging it, a corner resizes it, and the fields take
   * exact values; a participant's own video sits in its own pixels, and
   * only its start moves. Each change is one undo step, named for the
   * header's Undo (`onmedia`). Above the stage, how many fixations land on
   * the picture; under it, how many fell off and count as Outside the
   * stimulus. The file verbs (Attach, Replace, Reset, Remove) are the
   * library's, on the page and the row's right-click; without a file the
   * figure offers Attach (`onattach`) and each participant's own video
   * (`onaddfiles`: many files, matched to the participants by name); a file
   * whose bytes this study does not hold is named as not found, with Attach
   * again beside it. `switcher` is the head of a stimulus that shows each
   * participant's own video: whose screen this is.
   */
  interface Props {
    stimulus: number
    /** Whose own video it shows; null: the stimulus's for everyone. */
    participant: number | null
    /** Runs a change of the screen's placement or start, one undo step. */
    onmedia: (command: AxisMediaCommand) => void
    /** Opens the file picker for this screen's one file. */
    onattach: () => void
    /** Opens the file picker for many files on this stimulus: videos and AOI files, matched to the participants by name. */
    onaddfiles: () => void
    /** A picked file is being read. */
    reading: boolean
    switcher?: Snippet
  }

  let { stimulus, participant, onmedia, onattach, onaddfiles, reading, switcher }: Props = $props()
  const { engine } = getGazePlotterSession()
  const tooltipAction = useTooltipAction()
  const mediaCache = useMediaCache()

  const HIT_PX = 9
  const NUDGE_SETTLE_MS = 600
  const ALL = 'all'
  /** The stage's height bounds, px: tall enough to place a picture precisely, never taller than a screen's worth. */
  const MIN_H = 240
  const MAX_H = 640
  /** A plain axis label closer than this to an edge's label gives way. */
  const LABEL_GAP = 34
  /** The screen's fill (--c-lightgrey) and edge. */
  const SCREEN_FILL = '#f4f4f8'
  const SCREEN_EDGE = '#b9bbc6'

  // ── Data ──────────────────────────────────────────────────────────────────
  /** The screen's medium: where it sits and when its video starts, edited here next to its file. A joined stimulus shows its lead row's. */
  const medium = $derived(participant === null ? stimulusMedium(engine, stimulus) : mediumOfCell(engine, stimulus, participant))
  /** A picture or video for everyone is placed by hand; a participant's own sits in its own pixels. */
  const placeable = $derived(participant === null)
  /** The medium while it shows a file. */
  const media = $derived(medium && medium.kind ? medium : null)
  /** When the video's first frame shows, ms since the stimulus began in the recording (the cell clock); null for a still. */
  const startMs = $derived(medium?.timed ? medium.startUs / 1000 : null)
  /** The medium names a file whose bytes are not here (a study file saved without them): where it sits is kept, the picture is not. */
  const missing = $derived.by(() => {
    void engine.files.version
    return media !== null && engine.files.getBlob(media.file) === null
  })
  const saved = $derived(media ? media.region : null)
  /** The picture, or a video's first frame. */
  const mediaElement = $derived.by(() => {
    if (!media) return null
    if (media.kind === 'image') {
      void mediaCache.version
      return mediaCache.picture(media.file)
    }
    const source = mediaCache.video(media.file)
    void source?.version
    return source?.peek(0) ?? null
  })

  let fixationsFrom = $state(ALL)
  /** How many people were recorded on the stimulus: the "All 41 people" of the picker. */
  const recorded = $derived.by(() => {
    void engine.metadata
    const cells = untrack(() => engine.cells)
    return cells ? (recordedBy(cells, [stimulus])[0] ?? 0) : 0
  })
  const participantOptions = $derived([
    { label: `All ${plural(recorded, 'person', 'people')}`, value: ALL },
    ...(engine.metadata ? getAllParticipants(engine).map(p => ({ label: p.name, value: String(p.id) })) : []),
  ])
  /** Whose fixations show: everyone's (null), one participant's, or the screen's own participant's on their video. */
  const from = $derived(participant !== null ? participant : fixationsFrom === ALL ? null : Number(fixationsFrom))
  /** Everyone's fixations, evenly thinned past a limit. */
  const allPoints = $derived.by(() => {
    void engine.metadata
    const cells = untrack(() => engine.cells)
    return cells ? stimulusFixations(cells, stimulus).points : new Float64Array(0)
  })
  /** The fixations drawn: everyone's, or one participant's. */
  const points = $derived.by(() => {
    if (from === null) return allPoints
    void engine.metadata
    const cells = untrack(() => engine.cells)
    return cells ? stimulusFixations(cells, stimulus, undefined, from).points : new Float64Array(0)
  })
  /** The screen the axes number, whoever's fixations show. */
  const screen = $derived(stimulusScreen(engine, stimulus, allPoints))

  // ── The placement: saved, or as it moves under the pointer ───────────────
  let live = $state.raw<Rect | null>(null)
  const region = $derived(live ?? saved)
  /** Of the fixations shown, every one counted (never the thinned sample): how many land on the picture where it sits. */
  const counts = $derived.by(() => {
    if (!region || !media) return null
    void engine.metadata
    const cells = untrack(() => engine.cells)
    return cells ? fixationsInside(cells, stimulus, region, from) : null
  })

  // ── View: fitted to what was there on arrival; edits never move it ───────
  /** Changes with the file, not with its placement. */
  const mediaKey = $derived(media ? `${media.file}|${media.width}|${media.height}` : '')
  const world = $derived.by(() => {
    void mediaKey
    const at = untrack(() => saved)
    const w = viewWorld(at, allPoints)
    if (!screen) return w
    // The whole screen, from 0 to its size, is in view.
    const x0 = Math.min(w.x, 0)
    const y0 = Math.min(w.y, 0)
    const x1 = Math.max(w.x + w.width, screen.width)
    const y1 = Math.max(w.y + w.height, screen.height)
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
  })
  const camera: Camera = new Camera({
    insets: () => STAGE_INSETS,
    // Picture px are world units scaled by the placement.
    maxZoom: () => (media && saved ? (PIXEL_ZOOM * media.width) / saved.width : PIXEL_ZOOM),
    content: () => boundsOf(world),
  })
  /** The column's width, and the stage's height: the world at that width, within bounds. */
  let hostWidth = $state(0)
  const stageHeight = $derived.by(() => {
    const inner = hostWidth - STAGE_INSETS.left - STAGE_INSETS.right
    if (inner <= 0) return MIN_H
    const h = (inner * world.height) / world.width + STAGE_INSETS.top + STAGE_INSETS.bottom
    return Math.round(Math.min(MAX_H, Math.max(MIN_H, h)))
  })
  const width = $derived(camera.size?.width ?? 0)
  const height = $derived(camera.size?.height ?? 0)
  const view = $derived<View | null>(width > 0 && height > 0 ? camera.view : null)
  const step = $derived(view ? snapStep(view) : 1)

  // A new stimulus starts fitted, with nothing in hand.
  $effect(() => {
    void stimulus
    untrack(() => {
      camera.fitNow()
      live = null
      fixationsFrom = ALL
    })
  })

  /** Fits the view to the stimulus: after its file changed, so the new one shows whole. */
  export function fit() {
    camera.fitNow()
  }

  // ── Commands ──────────────────────────────────────────────────────────────
  /** The medium shown elsewhere in gaze coordinates. */
  function place(r: Rect) {
    if (!saved || !placeable) return
    if (r.x === saved.x && r.y === saved.y && r.width === saved.width && r.height === saved.height) return
    onmedia({ kind: 'placement', stimulus, region: { x: r.x, y: r.y, width: r.width, height: r.height } })
  }

  /** The video's first frame shown at another recording time, ms. */
  function setStart(value: number) {
    if (startMs === null || startMs === value) return
    onmedia({ kind: 'start', stimulus, participant, startUs: value * 1000 })
  }

  // ── Pointer ───────────────────────────────────────────────────────────────
  type Corner = 'nw' | 'ne' | 'sw' | 'se'
  /** A placement drag; a pan drag is the camera's. */
  let drag: { corner: Corner | null; start: Rect; from: { x: number; y: number }; step: number } | null = null
  let cursor = $state('grab')
  let svg = $state<SVGSVGElement | null>(null)

  const CURSORS: Record<Corner, string> = { nw: 'nwse-resize', se: 'nwse-resize', ne: 'nesw-resize', sw: 'nesw-resize' }

  function hoverCursor(e: MouseEvent, p: { x: number; y: number }): string {
    if (e.ctrlKey || e.metaKey || !view || !region || !placeable) return 'grab'
    const grab = hitTest(view, region, p.x, p.y, HIT_PX)
    return !grab ? 'grab' : grab.kind === 'body' ? 'move' : CURSORS[grab.corner]
  }

  let quietFocus = $state(false)
  const QUIET_FOCUS = { preventScroll: true, focusVisible: false }

  function onPointerDown(e: PointerEvent) {
    if (!view || e.button !== 0) return
    const p = pointerLocal(svg, e)
    if (camera.pinching) return
    svg?.setPointerCapture(e.pointerId)
    // Focus from a click, without the keyboard focus frame: that is for arriving by Tab.
    quietFocus = true
    svg?.focus(QUIET_FOCUS)
    flushNudge()
    const grab = region && placeable && !e.ctrlKey && !e.metaKey ? hitTest(view, region, p.x, p.y, HIT_PX) : null
    if (grab && region) {
      drag = { corner: grab.kind === 'corner' ? grab.corner : null, start: region, from: toWorld(view, p.x, p.y), step }
      return
    }
    camera.pan(e)
    cursor = 'grabbing'
  }

  function onPointerMove(e: PointerEvent) {
    const p = pointerLocal(svg, e)
    if (camera.pinching || camera.panning) return
    const d = drag
    if (!d || !view) {
      cursor = hoverCursor(e, p)
      return
    }
    // The view now, not at the start: a Ctrl + scroll mid-drag keeps the picture under the pointer.
    const w = toWorld(view, p.x, p.y)
    // Only the drag's change is rounded, never the stored position.
    live =
      d.corner === null
        ? moveRect(d.start, snapValue(w.x - d.from.x, d.step), snapValue(w.y - d.from.y, d.step))
        : resizeRect(d.start, d.corner, w.x, w.y, !e.shiftKey, d.step, d.step)
  }

  function commitLive() {
    const moved = live
    live = null
    if (moved) place(moved)
  }

  function onPointerUp(e: PointerEvent) {
    cursor = hoverCursor(e, pointerLocal(svg, e))
    if (!drag) return
    drag = null
    commitLive()
  }

  /** Ends the drag without effect. */
  function dropDrag() {
    drag = null
    live = null
    cursor = 'grab'
  }

  // Arrow keys nudge by the drag step (Shift: ten); a burst is one undo step.
  let nudgeTimer: ReturnType<typeof setTimeout> | null = null
  function flushNudge() {
    if (nudgeTimer === null) return
    clearTimeout(nudgeTimer)
    nudgeTimer = null
    commitLive()
  }
  function onKeyDown(e: KeyboardEvent) {
    const dir = ARROW_NUDGE[e.key]
    if (!dir || !region || !placeable || e.altKey) return
    e.preventDefault()
    const by = step * (e.shiftKey ? 10 : 1)
    live = moveRect(region, dir[0] * by, dir[1] * by)
    if (nudgeTimer !== null) clearTimeout(nudgeTimer)
    nudgeTimer = setTimeout(flushNudge, NUDGE_SETTLE_MS)
  }
  $effect(() => () => flushNudge())

  // ── Typed values: applied when the field is left or Enter is pressed ─────
  const FIELDS = [
    { key: 'x', label: 'Left', title: 'Left edge' },
    { key: 'y', label: 'Top', title: 'Top edge' },
    { key: 'width', label: 'Width', title: 'Width' },
    { key: 'height', label: 'Height', title: 'Height' },
  ] as const
  const shown = (v: number) => String(cleanFloat(Math.round(v * 1000) / 1000))

  /** Esc is leaving a field: what was typed is dropped, not committed. */
  let dropping = false

  function parseField(input: HTMLInputElement, fallback: string, positive = false): number | null {
    const value = Number(input.value)
    if (dropping || input.value.trim() === '' || !Number.isFinite(value) || (positive && value <= 0)) {
      input.value = fallback
      return null
    }
    return value
  }

  function typed(key: (typeof FIELDS)[number]['key'], input: HTMLInputElement) {
    if (!saved) return
    const value = parseField(input, shown(saved[key]), key === 'width' || key === 'height')
    if (value !== null) place({ ...saved, [key]: value })
  }

  function typedStart(input: HTMLInputElement) {
    const value = parseField(input, String(startMs ?? 0))
    if (value !== null) setStart(value)
  }

  /** Enter commits the typed number and leaves the field; Esc drops it and leaves. Out of the field, Cmd+Z reaches the history again. */
  const onFieldKey = (e: KeyboardEvent) => {
    e.stopPropagation()
    if ((e.key !== 'Enter' && e.key !== 'Escape') || !(e.currentTarget instanceof HTMLInputElement)) return
    e.preventDefault()
    dropping = e.key === 'Escape'
    e.currentTarget.blur()
    dropping = false
  }

  // ── Canvas: the screen, the picture, the fixations ───────────────────────
  let canvas = $state<HTMLCanvasElement | null>(null)
  const onDots: DotScratch = { canvas: null }
  const offDots: DotScratch = { canvas: null }
  $effect(() => {
    const s = prepareCanvas(canvas, width, height)
    if (!s || !view) return
    const { ctx, dpr } = s
    if (screenPx) {
      ctx.fillStyle = SCREEN_FILL
      ctx.fillRect(screenPx.x, screenPx.y, screenPx.w, screenPx.h)
      ctx.strokeStyle = SCREEN_EDGE
      ctx.lineWidth = 1
      ctx.strokeRect(Math.round(screenPx.x) + 0.5, Math.round(screenPx.y) + 0.5, Math.round(screenPx.w) - 1, Math.round(screenPx.h) - 1)
    }
    if (region) drawMedia(ctx, view, region, mediaElement)
    if (region && media) {
      const split = splitInside(points, region)
      drawFixationDots(ctx, split.inside, view, dpr, onDots, ON_RGB)
      drawFixationDots(ctx, split.outside, view, dpr, offDots, OFF_RGB)
    } else drawFixationDots(ctx, points, view, dpr, onDots, ON_RGB)
  })

  // ── Overlay: axes, guides, the picture's frame and corners ───────────────
  const screenPx = $derived(view && screen ? screenRect(view, { x: 0, y: 0, width: screen.width, height: screen.height }) : null)
  const frame = $derived(view && region ? screenRect(view, region) : null)
  /** The axes run along the screen's top and left edges, held inside the stage when the screen is panned past them. */
  const axisY = $derived(screenPx ? Math.min(height, Math.max(STAGE_INSETS.top - 4, screenPx.y)) : 0)
  const axisX = $derived(screenPx ? Math.min(width, Math.max(STAGE_INSETS.left - 4, screenPx.x)) : 0)
  const xMarks = $derived(screen && screenPx ? axisMarks(screen.width, screenPx.w, 'horizontal', region ? [region.x, region.x + region.width] : [], LABEL_GAP) : [])
  const yMarks = $derived(screen && screenPx ? axisMarks(screen.height, screenPx.h, 'vertical', region ? [region.y, region.y + region.height] : [], LABEL_GAP) : [])
  const corners = $derived(frame && placeable ? [[frame.x, frame.y], [frame.x + frame.w, frame.y], [frame.x, frame.y + frame.h], [frame.x + frame.w, frame.y + frame.h]] : [])

  // ── Words ─────────────────────────────────────────────────────────────────
  const word = $derived(media?.kind ? mediaWord([media.kind]) : 'picture')
  const whose = $derived(participant === null ? '' : (engine.metadata?.participants.itemName[participant] ?? ''))
  const title = $derived(!media ? (participant === null ? 'No picture or video yet' : `No video for ${whose}`) : `Where the ${word} sat on the screen`)
  const lead = $derived.by(() => {
    const frameWords = "The frame is the screen, numbered in the eye tracker's coordinates."
    if (!media) return participant === null ? `Attach what participants saw, and plots draw it behind the gaze. ${frameWords} Every fixation has its place on it.` : `Attach ${whose}'s screen recording, and plots draw it behind their gaze.`
    if (!placeable) return `${frameWords} ${whose}'s own video fills it in its own pixels, with ${whose}'s fixations over it; only when it starts can change.`
    return `${frameWords} Every fixation has its place on it, so the ${word} has to sit exactly where people saw it. Drag it, or a corner, until the dots land on what people looked at.`
  })
  const key = $derived.by(() => {
    const dots = media ? `A dot is a fixation: dark on the ${word}, orange off it.` : 'A dot is a fixation.'
    const moves = placeable && media ? ` Ctrl and scroll zooms in, double-click fits the screen again, arrow keys nudge the ${word}, Shift ten times as far.` : ' Ctrl and scroll zooms in, double-click fits the screen again.'
    const size = screen && !screen.given ? " The recordings do not give the screen's size, so it runs to the farthest fixation." : ''
    return dots + moves + size
  })
  /** The participant picker, on a screen for everyone with fixations. */
  const showFrom = $derived(participant === null && (allPoints.length > 0 || fixationsFrom !== ALL))
  const off = $derived(counts ? counts.total - counts.inside : 0)
</script>

<Figure {title} {lead} {key}>
  {#if switcher}<div class="switcher">{@render switcher()}</div>{/if}

  {#if !media}
    <div class="empty">
      <div class="actions">
        <Button variant="primary" isDisabled={reading} onclick={onattach}>
          {reading ? 'Reading file…' : participant === null ? 'Attach picture or video…' : 'Attach video…'}
        </Button>
        {#if participant === null}
          <Button isDisabled={reading} onclick={onaddfiles}>Each participant's own video…</Button>
        {/if}
      </div>
      {#if participant === null}
        <p class="note">Name each video after its participant, such as P14.mp4. Files named after a stimulus attach on import.</p>
      {/if}
    </div>
  {:else if missing}
    <div class="empty">
      <p class="note"><b>{media.name} not found.</b> This study keeps where the {word} sits, but not the file. Attach it again to see it.</p>
      <div class="actions">
        <Button variant="primary" isDisabled={reading} onclick={onattach}>{reading ? 'Reading file…' : `Attach ${word} again…`}</Button>
      </div>
    </div>
  {/if}

  <div class="top">
    {#if showFrom}
      <span class="from">
        <span class="from-label">Fixations from</span>
        <span class="from-select">
          <Select label="" ariaLabel="Fixations from" compact options={participantOptions} value={fixationsFrom} onchange={e => (fixationsFrom = String(e.detail))} />
        </span>
      </span>
    {/if}
    {#if media && counts && counts.total > 0}
      <span class="share" use:tooltipAction={{ content: `Fixations that fall on the ${word} where it is placed` }}>
        <b>{Math.round((counts.inside / counts.total) * 100)}%</b> of {plural(counts.total, 'fixation', 'fixations')} on the {word}
      </span>
    {:else if media && placeable}
      <span class="share">No fixations with coordinates here to check the placement against.</span>
    {/if}
  </div>

  <div class="host" bind:clientWidth={hostWidth}>
    <div class="stage" style:height="{stageHeight}px" {@attach camera.surface({ onPinch: dropDrag })}>
      <canvas bind:this={canvas} style:width="{width}px" style:height="{height}px"></canvas>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <svg
        bind:this={svg}
        {width}
        {height}
        class:quiet={quietFocus}
        role="application"
        tabindex="0"
        aria-label="The screen with the picture or video where it was shown. Drag it to move it, a corner to resize it, or use the arrow keys. Ctrl + scroll or two fingers zoom, double-click fits."
        style:cursor
        onpointerdown={onPointerDown}
        onpointermove={onPointerMove}
        onpointerup={onPointerUp}
        onpointercancel={dropDrag}
        onblur={() => (quietFocus = false)}
        onkeydown={onKeyDown}
      >
        {#if screenPx}
          <line class="axis" x1={screenPx.x} x2={screenPx.x + screenPx.w} y1={axisY} y2={axisY} />
          <line class="axis" x1={axisX} x2={axisX} y1={screenPx.y} y2={screenPx.y + screenPx.h} />
          {#each xMarks as m, i (i)}
            {#if !m.edge}<line class="tick" x1={screenPx.x + m.at} x2={screenPx.x + m.at} y1={axisY} y2={axisY - 5} />{/if}
            {#if m.label}<text class="label" class:edge={m.edge} x={screenPx.x + m.at} y={axisY - 9} text-anchor="middle">{m.label}</text>{/if}
          {/each}
          {#each yMarks as m, i (i)}
            {#if !m.edge}<line class="tick" x1={axisX} x2={axisX - 5} y1={screenPx.y + m.at} y2={screenPx.y + m.at} />{/if}
            {#if m.label}<text class="label" class:edge={m.edge} x={axisX - 9} y={screenPx.y + m.at} dy="4" text-anchor="end">{m.label}</text>{/if}
          {/each}
          {#if frame}
            <line class="guide" x1={frame.x} x2={frame.x} y1={axisY - 4} y2={frame.y} />
            <line class="guide" x1={frame.x + frame.w} x2={frame.x + frame.w} y1={axisY - 4} y2={frame.y} />
            <line class="guide" x1={axisX - 4} x2={frame.x} y1={frame.y} y2={frame.y} />
            <line class="guide" x1={axisX - 4} x2={frame.x} y1={frame.y + frame.h} y2={frame.y + frame.h} />
          {/if}
        {/if}
        {#if frame}
          <rect class="frame" x={frame.x} y={frame.y} width={frame.w} height={frame.h} />
          {#each corners as [hx, hy], i (i)}
            <rect class="handle" x={hx - 4.5} y={hy - 4.5} width="9" height="9" />
          {/each}
        {/if}
      </svg>
    </div>
  </div>

  {#if media && saved}
    <div class="fields" role="group" aria-label="Placement">
      {#each placeable ? FIELDS : [] as f (f.key)}
        <label class="well">
          <span class="k">{f.label}</span>
          <input
            type="number"
            step="any"
            value={shown((region ?? saved)[f.key])}
            aria-label="{f.title}, in the eye tracker's units"
            onchange={e => typed(f.key, e.currentTarget)}
            onkeydown={onFieldKey}
          />
        </label>
      {/each}
      {#if startMs !== null}
        <label class="well wide" use:tooltipAction={{ content: "When the video's first frame shows, in ms since this stimulus began in the recording. Negative if the video started first." }}>
          <span class="k">Starts at</span>
          <input type="number" step="any" value={String(startMs)} aria-label="Video starts at, in ms" onchange={e => typedStart(e.currentTarget)} onkeydown={onFieldKey} />
          <span class="k">ms</span>
        </label>
      {/if}
      {#if placeable}<span class="units">in the eye tracker's units</span>{/if}
    </div>
    {#if counts && counts.total > 0}
      <p class="off">
        {#if off === 0}
          <b>No fixation fell off the {word}.</b>
        {:else}
          <b>{plural(off, 'fixation', 'fixations')} fell off the {word}:</b> <span class="muted">{off === 1 ? 'it counts' : 'they count'} as Outside the stimulus, not on an AOI.</span>
        {/if}
      </p>
    {/if}
  {/if}
</Figure>

<style>
  .switcher {
    margin-bottom: 8px;
  }

  .empty {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-bottom: 16px;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .note {
    margin: 0;
    font-size: var(--text-sm);
    line-height: 17px;
    color: var(--c-darkgrey);
  }
  .note b {
    font-weight: 600;
    color: var(--c-black);
  }

  /* Whose fixations, and how many land on the picture: one line, never wrapping. */
  .top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 6px 16px;
    min-height: 32px;
    font-size: var(--text-md);
    white-space: nowrap;
  }
  /* The picker keeps its width; on a narrow page the share wraps under it. */
  .from {
    flex: none;
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .from-label {
    color: var(--c-darkgrey);
  }
  .from-select {
    width: 180px;
  }
  .share {
    margin-left: auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    color: var(--c-darkgrey);
  }
  .share b {
    color: var(--c-black);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .host {
    margin-top: 6px;
  }
  .stage {
    position: relative;
    overflow: hidden;
  }
  canvas,
  svg {
    position: absolute;
    inset: 0;
    display: block;
  }
  svg {
    touch-action: none;
    user-select: none;
  }
  svg:focus {
    outline: none;
  }
  svg:focus-visible:not(.quiet) {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }

  .axis,
  .tick {
    stroke: var(--c-faint);
    stroke-width: 1;
    shape-rendering: crispEdges;
    pointer-events: none;
  }
  .label {
    fill: var(--c-faint);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    pointer-events: none;
  }
  .label.edge {
    fill: var(--c-black);
    font-weight: 600;
  }
  .guide {
    stroke: var(--c-darkgrey);
    stroke-width: 1;
    stroke-dasharray: 3 3;
    pointer-events: none;
  }
  .frame {
    fill: none;
    stroke: var(--c-black);
    stroke-width: 1.5;
    pointer-events: none;
  }
  .handle {
    fill: var(--c-white);
    stroke: var(--c-black);
    stroke-width: 1.5;
    pointer-events: none;
  }

  .fields {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    min-height: 32px;
    margin-top: 14px;
    font-size: var(--text-md);
  }
  .well {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    width: 112px;
    height: 32px;
    padding: 0 10px;
    box-sizing: border-box;
    border: 1px solid var(--c-well-edge);
    border-radius: var(--rounded-field);
    background: var(--c-well);
  }
  .well.wide {
    width: 160px;
  }
  .well:hover {
    background: var(--c-well-hover);
  }
  .well:focus-within {
    border-color: var(--c-info);
    background: var(--c-white);
  }
  .k {
    flex: none;
    color: var(--c-darkgrey);
  }
  .well input {
    width: 100%;
    min-width: 0;
    border: 0;
    padding: 0;
    background: none;
    font: inherit;
    text-align: right;
    font-variant-numeric: tabular-nums;
    outline: none;
    appearance: textfield;
  }
  .well input::-webkit-inner-spin-button,
  .well input::-webkit-outer-spin-button {
    appearance: none;
    margin: 0;
  }
  .units {
    margin-left: 4px;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }

  .off {
    margin: 14px 0 0;
    min-height: 20px;
    font-size: var(--text-md);
    line-height: 20px;
  }
  .off b {
    font-weight: 600;
  }
  .muted {
    color: var(--c-darkgrey);
  }

  @container library (max-width: 640px) {
    .from-label {
      display: none;
    }
    .from-select {
      width: 150px;
    }
    .well {
      width: calc(50% - 5px);
    }
  }
</style>
