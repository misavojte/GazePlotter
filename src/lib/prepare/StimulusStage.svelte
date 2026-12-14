<script lang="ts">
  import { untrack } from 'svelte'
  import ImagePlus from 'lucide-svelte/icons/image-plus'
  import ImageOff from 'lucide-svelte/icons/image-off'
  import Button from '$lib/shared/components/Button.svelte'
  import Select from '$lib/shared/components/Select.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { useTooltipAction } from '$lib/tooltip'
  import { getAllParticipants, mediumOfCell, stimulusMedium } from '$lib/data/engine'
  import {
    cleanFloat,
    collectFixationPoints,
    hitTest,
    moveRect,
    resizeRect,
    snapStep,
    snapValue,
    type Rect,
  } from '$lib/data/media/mediaAlignment'
  import { boundsOf, toScreen, toWorld, type View } from '$lib/shared/camera/core'
  import { Camera } from '$lib/shared/camera/camera.svelte'
  import { useMediaCache } from '$lib/plots/shared/mediaCache.svelte'
  import type { AxisMediaCommand } from '$lib/data/library/partLibraryData'
  import { mediaWord } from '$lib/data/library/format'
  import { stimulusFixations, viewWorld } from './aoiOutlines'
  import {
    drawFixationDots,
    drawGazeAxes,
    drawMedia,
    gazeMax,
    isNarrowStage,
    PIXEL_ZOOM,
    shareInside,
    stageInsets,
    type DotScratch,
  } from './stage'

  /**
   * A screen on its stimulus's page in the Stimuli library: the stimulus's
   * picture or video for everyone, or one participant's own video, where it
   * was shown, with the fixations to check it against (everyone's, or that
   * participant's). A picture or video for everyone moves by dragging it, a
   * corner resizes it, and the bar below takes exact values; a
   * participant's own video sits in its own pixels, and only its start
   * moves. Each change is one undo step, named for the header's Undo
   * (`onmedia`). The file verbs (Attach, Replace, Reset, Remove) are the
   * library's, on the page and the row's right-click; without a file the
   * empty stage offers Attach (`onattach`) and each participant's own video
   * (`onaddfiles`: many files, matched to the participants by name); a file
   * whose bytes this study does not hold is named as not found, with Attach
   * again beside it.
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
  }

  let { stimulus, participant, onmedia, onattach, onaddfiles, reading }: Props = $props()
  const { engine } = getGazePlotterSession()
  const tooltipAction = useTooltipAction()
  const mediaCache = useMediaCache()

  const HIT_PX = 9
  const NUDGE_SETTLE_MS = 600
  const ALL = 'all'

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
  const participantOptions = $derived([
    { label: 'All participants', value: ALL },
    ...(engine.metadata
      ? getAllParticipants(engine).map(p => ({ label: p.name, value: String(p.id) }))
      : []),
  ])
  /** Everyone's fixations, evenly thinned past a limit. */
  const allPoints = $derived.by(() => {
    void engine.metadata
    const cells = untrack(() => engine.cells)
    return cells ? stimulusFixations(cells, stimulus).points : new Float64Array(0)
  })
  /** Everyone's fixations, or one participant's: the screen's own participant on their video. */
  const points = $derived.by(() => {
    const from = participant === null ? fixationsFrom : String(participant)
    if (from === ALL) return allPoints
    void engine.metadata
    const cells = untrack(() => engine.cells)
    return cells ? collectFixationPoints(cells, stimulus, [Number(from)]) : new Float64Array(0)
  })
  /** The gaze axes span 0 to everyone's largest fixation values, whoever's fixations show. */
  const axes = $derived(gazeMax(allPoints))

  // ── The placement: saved, or as it moves under the pointer ───────────────
  let live = $state.raw<Rect | null>(null)
  const region = $derived(live ?? saved)
  const share = $derived(region ? shareInside(points, region) : null)

  // ── View: fitted to what was there on arrival; edits never move it ───────
  /** Changes with the file, not with its placement. */
  const mediaKey = $derived(media ? `${media.file}|${media.width}|${media.height}` : '')
  const world = $derived.by(() => {
    void mediaKey
    const at = untrack(() => saved)
    const w = viewWorld(at, allPoints)
    if (!axes) return w
    // The axes' whole span, from 0 to the largest values, is in view.
    const x0 = Math.min(w.x, 0)
    const y0 = Math.min(w.y, 0)
    const x1 = Math.max(w.x + w.width, axes.x)
    const y1 = Math.max(w.y + w.height, axes.y)
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
  })
  const camera: Camera = new Camera({
    insets: () => stageInsets(camera.size?.width ?? 0, media?.kind === 'video'),
    // Picture px are world units scaled by the placement.
    maxZoom: () => (media && saved ? (PIXEL_ZOOM * media.width) / saved.width : PIXEL_ZOOM),
    content: () => boundsOf(world),
  })
  const width = $derived(camera.size?.width ?? 0)
  const height = $derived(camera.size?.height ?? 0)
  /** The bar below stacks into a grid once its one line no longer fits. */
  const narrow = $derived(width > 0 && isNarrowStage(width, media?.kind === 'video'))
  /** The gaze behind the attach card: on a narrow stage the card covers it, so it is left out whole, not shown in slivers at the card's edges. */
  const gazeShown = $derived(media !== null || !narrow)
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

  const local = (e: MouseEvent) => {
    const r = svg?.getBoundingClientRect()
    return r ? { x: e.clientX - r.left, y: e.clientY - r.top } : { x: 0, y: 0 }
  }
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
    const p = local(e)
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
    const p = local(e)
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

  function onPointerUp(e: PointerEvent) {
    cursor = hoverCursor(e, local(e))
    if (!drag) return
    drag = null
    const moved = live
    live = null
    if (moved) place(moved)
  }

  /** Ends the drag without effect. */
  function dropDrag() {
    drag = null
    live = null
    cursor = 'grab'
  }

  const onPointerCancel = dropDrag

  // Arrow keys nudge by the drag step (Shift: ten); a burst is one undo step.
  const NUDGE: Record<string, [number, number]> = {
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
  }
  let nudgeTimer: ReturnType<typeof setTimeout> | null = null
  function flushNudge() {
    if (nudgeTimer === null) return
    clearTimeout(nudgeTimer)
    nudgeTimer = null
    const moved = live
    live = null
    if (moved) place(moved)
  }
  function onKeyDown(e: KeyboardEvent) {
    const dir = NUDGE[e.key]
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
    { key: 'x', label: 'x', title: 'Left edge, in gaze units' },
    { key: 'y', label: 'y', title: 'Top edge, in gaze units' },
    { key: 'width', label: 'w', title: 'Width, in gaze units' },
    { key: 'height', label: 'h', title: 'Height, in gaze units' },
  ] as const
  const shown = (v: number) => String(cleanFloat(Math.round(v * 1000) / 1000))

  /** Esc is leaving a field: what was typed is dropped, not committed. */
  let dropping = false

  function typed(key: (typeof FIELDS)[number]['key'], input: HTMLInputElement) {
    const r = saved
    const value = Number(input.value)
    if (!r) return
    if (dropping || input.value.trim() === '' || !Number.isFinite(value) || ((key === 'width' || key === 'height') && value <= 0)) {
      input.value = shown(r[key])
      return
    }
    place({ ...r, [key]: value })
  }

  function typedStart(input: HTMLInputElement) {
    const value = Number(input.value)
    if (dropping || input.value.trim() === '' || !Number.isFinite(value)) {
      input.value = String(startMs ?? 0)
      return
    }
    setStart(value)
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

  // ── Canvas ────────────────────────────────────────────────────────────────
  let canvas = $state<HTMLCanvasElement | null>(null)
  const dots: DotScratch = { canvas: null }
  $effect(() => {
    if (!canvas || !view || width === 0 || height === 0) return
    const dpr = window.devicePixelRatio || 1
    const pw = Math.round(width * dpr)
    const ph = Math.round(height * dpr)
    if (canvas.width !== pw) canvas.width = pw
    if (canvas.height !== ph) canvas.height = ph
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, width, height)
    if (region) drawMedia(ctx, view, region, mediaElement)
    if (!gazeShown) return
    drawFixationDots(ctx, points, view, dpr, dots)
    if (axes) drawGazeAxes(ctx, view, axes)
  })

  const frame = $derived.by(() => {
    if (!view || !region) return null
    const a = toScreen(view, region.x, region.y)
    return { x: a.x, y: a.y, w: region.width * view.zoom, h: region.height * view.zoom }
  })
  const kindLabel = $derived(media?.kind ? mediaWord([media.kind]) : '')

  /** The participant picker, on a screen for everyone; without fixations the hint takes the top row instead. */
  const showFrom = $derived(participant === null && gazeShown && (points.length > 0 || fixationsFrom !== ALL))
  const whose = $derived(participant === null ? '' : (engine.metadata?.participants.itemName[participant] ?? ''))
  const corners = $derived(frame && placeable ? [[frame.x, frame.y], [frame.x + frame.w, frame.y], [frame.x, frame.y + frame.h], [frame.x + frame.w, frame.y + frame.h]] : [])
</script>

<div class="host">
  <div class="stage" class:narrow {@attach camera.surface({ onPinch: dropDrag })}>
    <canvas bind:this={canvas} style:width="{width}px" style:height="{height}px"></canvas>
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <svg
      bind:this={svg}
      {width}
      {height}
      class:quiet={quietFocus}
      role="application"
      tabindex="0"
      aria-label="The picture or video where it was shown. Drag it to move it, a corner to resize it, or use the arrow keys. Ctrl + scroll or two fingers zoom, double-click fits."
      style:cursor
      onpointerdown={onPointerDown}
      onpointermove={onPointerMove}
      onpointerup={onPointerUp}
      onpointercancel={onPointerCancel}
      onblur={() => (quietFocus = false)}
      onkeydown={onKeyDown}
    >
      {#if frame}
        <rect class="frame" x={frame.x} y={frame.y} width={frame.w} height={frame.h} />
        {#each corners as [hx, hy], i (i)}
          <rect class="handle" x={hx - 4.5} y={hy - 4.5} width="9" height="9" />
        {/each}
      {/if}
    </svg>

    {#if showFrom}
      <div class="from" data-no-fit data-overlay>
        <span class="from-label">Fixations</span>
        <div class="from-select">
          <Select
            label=""
            ariaLabel="Fixations from"
            compact
            options={participantOptions}
            value={fixationsFrom}
            onchange={e => (fixationsFrom = String(e.detail))}
          />
        </div>
      </div>
    {/if}

    {#if !media && participant !== null}
      <div class="empty" data-overlay>
        <ImagePlus size={22} />
        <p class="empty-title">No video for {whose}</p>
        <p class="empty-text">Attach {whose}'s screen recording, and plots draw it behind their gaze.</p>
        <Button variant="primary" isDisabled={reading} onclick={onattach}>
          {reading ? 'Reading file…' : 'Attach video…'}
        </Button>
      </div>
    {:else if !media}
      <div class="empty" data-overlay>
        <ImagePlus size={22} />
        <p class="empty-title">No picture or video</p>
        <p class="empty-text">Attach what participants saw, and plots draw it behind the gaze.</p>
        <Button variant="primary" isDisabled={reading} onclick={onattach}>
          {reading ? 'Reading file…' : 'Attach picture or video…'}
        </Button>
        <Button isDisabled={reading} onclick={onaddfiles}>Each participant's own video…</Button>
        <p class="empty-note">Name each video after its participant, such as P14.mp4. Files named after a stimulus attach on import.</p>
      </div>
    {:else if saved}
      {#if missing}
        <div class="empty" data-overlay>
          <ImageOff size={22} />
          <p class="empty-title">{media.name} not found</p>
          <p class="empty-text">This study keeps where the {kindLabel} sits, but not the file. Attach it again to see it.</p>
          <Button variant="primary" isDisabled={reading} onclick={onattach}>
            {reading ? 'Reading file…' : `Attach ${kindLabel} again…`}
          </Button>
        </div>
      {/if}
      <!-- A participant's own screen places nothing: there is no placement to check. -->
      {#if !showFrom && participant === null}
        <div class="hintrow">
          <div class="hint">No fixations with coordinates here to check the placement against.</div>
        </div>
      {/if}
      <div class="fbar" role="group" aria-label="Placement" data-no-fit data-overlay>
        {#if share !== null}
          <span class="st" use:tooltipAction={{ content: `Fixations that fall on the ${kindLabel} where it is placed` }}>
            <b>{Math.round(share * 100)}%</b> of fixations on the {kindLabel}
          </span>
          <span class="sep"></span>
        {/if}
        {#each placeable ? FIELDS : [] as f (f.key)}
          <label class="well" use:tooltipAction={{ content: f.title }}>
            <span class="k">{f.label}</span>
            <input
              type="number"
              step="any"
              value={shown((region ?? saved)[f.key])}
              aria-label={f.title}
              onchange={e => typed(f.key, e.currentTarget)}
              onkeydown={onFieldKey}
            />
          </label>
        {/each}
        {#if startMs !== null}
          <span class="sep"></span>
          <label class="well wide" use:tooltipAction={{ content: "When the video's first frame shows, in ms since this stimulus began in the recording. Negative if the video started first." }}>
            <span class="k">starts at</span>
            <input
              type="number"
              step="any"
              value={String(startMs)}
              aria-label="Video starts at, in ms"
              onchange={e => typedStart(e.currentTarget)}
              onkeydown={onFieldKey}
            />
            <span class="u">ms</span>
          </label>
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  /* The stage the picture sits on, open to the pane's canvas; it takes the page's remaining height. */
  .host {
    position: relative;
    flex: 1 1 auto;
    min-height: 320px;
    overflow: hidden;
    container-type: inline-size;
  }

  .stage {
    position: absolute;
    inset: 0;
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

  .frame {
    fill: none;
    stroke: var(--c-black);
    stroke-width: 1;
    pointer-events: none;
  }

  .handle {
    fill: var(--c-white);
    stroke: var(--c-black);
    stroke-width: 1.5;
    pointer-events: none;
  }

  /* ── Floating chrome, as beside the AOIs ──────────────────────────────── */
  .from,
  .fbar,
  .empty {
    position: absolute;
    z-index: 2;
    background: var(--c-white);
    border: 1px solid var(--c-border-overlay);
    box-shadow: var(--shadow-panel);
  }


  .from {
    right: 12px;
    top: 12px;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 4px 4px 10px;
    border-radius: var(--rounded-panel);
  }

  .from-label {
    font-weight: 500;
  }

  .from-select {
    width: 180px;
  }

  .hintrow {
    position: absolute;
    z-index: 2;
    left: 12px;
    right: 12px;
    top: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
  }

  .hint {
    box-sizing: border-box;
    max-width: 100%;
    padding: 5px 12px;
    border-radius: 16px;
    background: color-mix(in srgb, var(--c-black) 88%, transparent);
    text-wrap: balance;
    color: var(--c-white);
    font-size: var(--text-sm);
    text-align: center;
  }

  .empty {
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    box-sizing: border-box;
    width: min(340px, calc(100% - 24px));
    padding: 20px 20px 16px;
    border-radius: var(--rounded-panel);
    text-align: center;
    color: var(--c-darkgrey);
  }

  .empty-title {
    margin: 4px 0 0;
    font-weight: 600;
    color: var(--c-black);
  }

  .empty-text {
    margin: 0 0 8px;
    text-wrap: pretty;
  }

  .empty-note {
    margin: 6px 0 0;
    font-size: var(--text-sm);
  }

  .fbar {
    left: 50%;
    bottom: 14px;
    transform: translateX(-50%);
    display: flex;
    align-items: center;
    gap: 8px;
    max-width: calc(100% - 24px);
    padding: 6px 8px 6px 12px;
    border-radius: var(--rounded-panel);
    white-space: nowrap;
  }

  .st {
    color: var(--c-darkgrey);
  }

  .st b {
    color: var(--c-black);
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }

  .sep {
    width: 1px;
    height: 18px;
    background: var(--c-border);
    flex: none;
  }

  .well {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    width: 72px;
    height: 28px;
    padding: 0 8px;
    box-sizing: border-box;
    border: 1px solid var(--c-well-edge);
    border-radius: var(--rounded-field);
    background: var(--c-well);
  }

  .well.wide {
    width: 128px;
  }

  .well:focus-within {
    border-color: var(--c-info);
    background: var(--c-white);
  }

  .k,
  .u {
    flex: none;
    color: var(--c-darkgrey);
    font-size: var(--text-sm);
  }

  .well input {
    width: 100%;
    min-width: 0;
    border: 0;
    padding: 0;
    background: none;
    font: inherit;
    font-variant-numeric: tabular-nums;
    outline: none;
    appearance: textfield;
  }

  .well input::-webkit-inner-spin-button,
  .well input::-webkit-outer-spin-button {
    appearance: none;
    margin: 0;
  }

  @container (max-width: 759px) {
    .from-label {
      display: none;
    }

    .from-select {
      width: 150px;
    }
  }

  .narrow .fbar {
    left: 8px;
    right: 8px;
    bottom: 8px;
    transform: none;
    max-width: none;
    display: grid;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 6px;
    padding: 8px;
  }

  .narrow .fbar .st {
    grid-column: 1 / -1;
    padding: 0 2px;
  }

  .narrow .fbar .sep {
    display: none;
  }

  .narrow .well {
    width: auto;
    min-width: 0;
  }

  .narrow .well.wide {
    grid-column: 1 / -1;
    width: auto;
  }
</style>
