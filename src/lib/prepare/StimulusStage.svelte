<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import Button from '$lib/shared/components/Button.svelte'
  import Select from '$lib/shared/components/Select.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { useTooltipAction } from '$lib/tooltip'
  import { getAllParticipants, mediumOfCell, stimulusMedium } from '$lib/data/engine'
  import { cleanFloat, type Rect } from '$lib/data/media/mediaAlignment'
  import { boundsOf, type View } from '$lib/shared/camera/core'
  import { Camera } from '$lib/shared/camera/camera.svelte'
  import { useMediaCache } from '$lib/plots/shared/mediaCache.svelte'
  import type { AxisMediaCommand } from '$lib/data/library/partLibraryData'
  import { mediaWord, plural } from '$lib/data/library/format'
  import { recordedBy } from '$lib/data/library/participantSummary'
  import { placementCounts, stimulusFixations, viewWorld } from './aoiOutlines'
  import Figure from './kit/Figure.svelte'
  import { axisMarks, drawFixationDots, drawMedia, OFF_RGB, ON_RGB, PIXEL_ZOOM, prepareCanvas, screenRect, splitInside, STAGE_INSETS, type DotScratch } from './stage'

  /**
   * A screen on its stimulus's page in the Stimuli library, as one figure:
   * the screen the gaze was measured on, numbered in the eye tracker's
   * coordinates (drawn where its size is known: from the tracker, or typed
   * on the Screen page), with the stimulus's picture or video for everyone,
   * or one participant's own video, where the experiment showed it, and the
   * fixations to check it against (everyone's, or one participant's): dark
   * on the picture, orange off it. How it was shown is picked on the page,
   * as a rule, never by dragging: fitting the picture to the dots would let
   * the gaze decide its own AOI hits. Dashed guides run from the picture's
   * edges to the axes, labelled with the edges' values. A custom position
   * is typed in the four fields under the stage, each change one undo step
   * (`onmedia`). Under it, plain counts: fixations off the screen, and on
   * the screen but off the picture (Outside the stimulus). Gaze an export
   * mapped onto the picture is in its pixels already: nothing to place. A
   * participant's own video sits in its own pixels, and only its start
   * moves. Without a file the figure offers Attach (`onattach`) and each
   * participant's own video (`onaddfiles`: many files, matched to the
   * participants by name); a file whose bytes this study does not hold is
   * named as not found, with Attach again beside it. `switcher` is the head
   * of a stimulus that shows each participant's own video: whose screen
   * this is.
   */
  interface Props {
    stimulus: number
    /** Whose own video it shows; null: the stimulus's for everyone. */
    participant: number | null
    /** Runs a change of the screen's custom position or start, one undo step. */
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

  const ALL = 'all'
  /** The stage's height bounds, px: tall enough to check a picture's place, never taller than a screen's worth. */
  const MIN_H = 240
  const MAX_H = 640
  /** A plain axis label closer than this to an edge's label gives way. */
  const LABEL_GAP = 34
  /** The screen's fill (--c-lightgrey) and edge. */
  const SCREEN_FILL = '#f4f4f8'
  const SCREEN_EDGE = '#b9bbc6'

  // ── Data ──────────────────────────────────────────────────────────────────
  /** The screen's medium: where it sits and when its video starts. A joined stimulus shows its lead row's. */
  const medium = $derived(participant === null ? stimulusMedium(engine, stimulus) : mediumOfCell(engine, stimulus, participant))
  /** The medium while it shows a file. */
  const media = $derived(medium && medium.kind ? medium : null)
  /** When the video's first frame shows, ms since the stimulus began in the recording (the cell clock); null for a still. */
  const startMs = $derived(medium?.timed ? medium.startUs / 1000 : null)
  /** The medium names a file whose bytes are not here (a study file saved without them): where it sits is kept, the picture is not. */
  const missing = $derived.by(() => {
    void engine.files.version
    return media !== null && engine.files.getBlob(media.file) === null
  })
  /** Where the medium sits on the screen drawn. */
  const region = $derived(media ? media.region : null)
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

  /** The screens the stimulus's people had, the most people first; whether the export mapped the gaze onto the picture. */
  const frame = $derived.by(() => {
    void engine.mediaVersion
    const cells = untrack(() => engine.cells)
    if (!cells) return { screens: [], mapped: false }
    return { screens: participant === null ? cells.screensOn(stimulus) : [{ size: cells.screenOf(stimulus, participant), people: 1 }], mapped: cells.isMapped(stimulus) }
  })
  /** The screen the axes number: the known size most people had; null where none is known or the gaze is the picture's. */
  const screen = $derived(frame.mapped ? null : (frame.screens.find(e => e.size !== null)?.size ?? null))
  /** A custom position is typed here; the rules are picked on the page. */
  const custom = $derived(participant === null && media?.fit === 'custom' && !frame.mapped)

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
    void engine.mediaVersion
    const cells = untrack(() => engine.cells)
    return cells ? stimulusFixations(cells, stimulus).points : new Float64Array(0)
  })
  /** The fixations drawn: everyone's, or one participant's. */
  const points = $derived.by(() => {
    if (from === null) return allPoints
    void engine.metadata
    void engine.mediaVersion
    const cells = untrack(() => engine.cells)
    return cells ? stimulusFixations(cells, stimulus, undefined, from).points : new Float64Array(0)
  })
  /** Of the fixations shown, every one counted (never the thinned sample), each on its own person's screen. */
  const counts = $derived.by(() => {
    if (!media) return null
    void engine.mediaVersion
    const cells = untrack(() => engine.cells)
    const table = engine.metadata?.media
    return cells && table ? placementCounts(cells, table, stimulus, from) : null
  })

  // ── View: fitted to what was there on arrival; a new placement never moves it ─
  /** Changes with the file, not with its placement. */
  const mediaKey = $derived(media ? `${media.file}|${media.width}|${media.height}` : '')
  const world = $derived.by(() => {
    void mediaKey
    const at = untrack(() => region)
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
    maxZoom: () => (media && region ? (PIXEL_ZOOM * media.width) / region.width : PIXEL_ZOOM),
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

  // A new stimulus starts fitted, with everyone's fixations.
  $effect(() => {
    void stimulus
    untrack(() => {
      camera.fitNow()
      fixationsFrom = ALL
    })
  })

  /** Fits the view to the stimulus: after its file or its placement changed, so the picture shows whole. */
  export function fit() {
    camera.fitNow()
  }

  // ── Commands ──────────────────────────────────────────────────────────────
  /** The custom position typed. */
  function place(r: Rect) {
    if (!region || !custom) return
    if (r.x === region.x && r.y === region.y && r.width === region.width && r.height === region.height) return
    onmedia({ kind: 'placement', stimuli: [stimulus], placement: { fit: 'custom', rect: { x: r.x, y: r.y, width: r.width, height: r.height } } })
  }

  /** The video's first frame shown at another recording time, ms. */
  function setStart(value: number) {
    if (startMs === null || startMs === value) return
    onmedia({ kind: 'start', stimulus, participant, startUs: value * 1000 })
  }

  // ── Pointer: the stage only pans and zooms ────────────────────────────────
  let svg = $state<SVGSVGElement | null>(null)
  let quietFocus = $state(false)
  const QUIET_FOCUS = { preventScroll: true, focusVisible: false }

  function onPointerDown(e: PointerEvent) {
    if (!view || e.button !== 0 || camera.pinching) return
    // Focus from a click, without the keyboard focus frame: that is for arriving by Tab.
    quietFocus = true
    svg?.focus(QUIET_FOCUS)
    camera.pan(e)
  }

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
    if (!region) return
    const value = parseField(input, shown(region[key]), key === 'width' || key === 'height')
    if (value !== null) place({ ...region, [key]: value })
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

  // ── Overlay: axes, guides, the picture's frame ───────────────────────────
  const screenPx = $derived(view && screen ? screenRect(view, { x: 0, y: 0, width: screen.width, height: screen.height }) : null)
  const box = $derived(view && region ? screenRect(view, region) : null)
  /** The axes run along the screen's top and left edges, held inside the stage when the screen is panned past them. */
  const axisY = $derived(screenPx ? Math.min(height, Math.max(STAGE_INSETS.top - 4, screenPx.y)) : 0)
  const axisX = $derived(screenPx ? Math.min(width, Math.max(STAGE_INSETS.left - 4, screenPx.x)) : 0)
  const xMarks = $derived(screen && screenPx ? axisMarks(screen.width, screenPx.w, 'horizontal', region ? [region.x, region.x + region.width] : [], LABEL_GAP) : [])
  const yMarks = $derived(screen && screenPx ? axisMarks(screen.height, screenPx.h, 'vertical', region ? [region.y, region.y + region.height] : [], LABEL_GAP) : [])

  // ── Words ─────────────────────────────────────────────────────────────────
  const word = $derived(media?.kind ? mediaWord([media.kind]) : 'picture')
  const whose = $derived(participant === null ? '' : (engine.metadata?.participants.itemName[participant] ?? ''))
  const title = $derived(!media ? (participant === null ? 'No picture or video yet' : `No video for ${whose}`) : frame.mapped ? `Where the gaze landed on the ${word}` : `Where the ${word} sat on the screen`)
  /** The other screen sizes people had, said once: the rule placed the picture on each. */
  const others = $derived(frame.screens.filter(e => e.size !== null && e.size !== screen))
  /** The farthest fixation on each axis: a picture far larger than the gaze reaches was likely shown scaled down. */
  const reach = $derived.by(() => {
    let x = 0
    let y = 0
    for (let i = 0; i + 1 < allPoints.length; i += 2) {
      if (allPoints[i] > x) x = allPoints[i]
      if (allPoints[i + 1] > y) y = allPoints[i + 1]
    }
    return { x, y }
  })
  /** Said when the picture keeps its own size and is larger than the screen, or than where any fixation went: an export at another size than shown. */
  const larger = $derived.by(() => {
    if (!media || frame.mapped || participant !== null || (media.fit !== null && media.fit !== 'corner' && media.fit !== 'centre')) return ''
    const over = screen ? media.width > screen.width * 1.05 || media.height > screen.height * 1.05 : allPoints.length > 0 && media.width > reach.x * 1.5 && media.height > reach.y * 1.5
    if (!over) return ''
    return screen ? ` The ${word} is larger than the screen: if the experiment scaled it down, pick Fit to the screen; if it was scrolled or panned, see the note under the rules.` : ` The ${word} is much larger than where any fixation went: if the experiment scaled it down, set the screen's size and pick Fit to the screen; if it was scrolled or panned, see the note under the rules.`
  })
  /** Without a rule, a picture as large as every screen sits where any rule would put it. */
  const fills = $derived.by(() => {
    void engine.mediaVersion
    const cells = untrack(() => engine.cells)
    return media !== null && media.fit === null && cells !== null && cells.fillsScreens(stimulus, media.width, media.height)
  })
  const lead = $derived.by(() => {
    if (!media) return participant === null ? 'Attach what participants saw, and plots draw it behind the gaze.' : `Attach ${whose}'s screen recording, and plots draw it behind their gaze.`
    if (frame.mapped) return `The export mapped each fixation onto this ${word}, so the gaze is in its own pixels: there is nothing to place.`
    if (participant !== null) return `${whose}'s own video fills the screen in its own pixels, with ${whose}'s fixations over it; only when it starts can change.`
    if (!screen && media.fit === null) return `The screen's size is unknown and no rule is chosen, so the ${word} sits at its own size, top left. To place it, set the screen's size and pick how your experiment showed it.${larger}`
    if (!screen) return `The screen's size is unknown, so the ${word} sits at its own size, top left. Set the screen's size, and it is placed as your experiment showed it.${larger}`
    if (fills) return `The frame is the screen in the eye tracker's pixels, and the ${word} is exactly as large: every rule except a typed position puts it in the same place.`
    if (media.fit === null) return `The frame is the screen in the eye tracker's pixels. No rule is chosen yet, so the ${word} sits at its own size, top left: pick how your experiment showed it; the dots only check it.${larger}`
    return `The frame is the screen in the eye tracker's pixels. Pick how your experiment showed the ${word}; the dots only check it.${larger}`
  })
  const key = $derived.by(() => {
    const dots = media && !frame.mapped ? `A dot is a fixation: dark on the ${word}, orange off it.` : 'A dot is a fixation.'
    const sizes = others.length > 0 ? ` Drawn on the ${screen?.width} × ${screen?.height} screen most people had; ${others.map(e => `${plural(e.people, 'person', 'people')} had ${e.size?.width} × ${e.size?.height}`).join(', ')}, and the ${word} sits on theirs as the same rule puts it.` : ''
    const typed = custom && others.length > 0 ? ` A typed position is the same rectangle on every screen size.` : ''
    const unknown = screen && participant === null ? frame.screens.find(e => e.size === null) : undefined
    const lost = unknown ? ` ${plural(unknown.people, 'person was', 'people were')} on a screen of unknown size: there the ${word} sits at its own size, top left, until it is set on the Screen page.` : ''
    return `${dots} Ctrl and scroll zooms in, double-click fits the screen again.${sizes}${typed}${lost}`
  })
  /** The participant picker, on a screen for everyone with fixations. */
  const showFrom = $derived(participant === null && (allPoints.length > 0 || fixationsFrom !== ALL))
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
  </div>

  <div class="host" bind:clientWidth={hostWidth}>
    <div class="stage" style:height="{stageHeight}px" {@attach camera.surface({})}>
      <canvas bind:this={canvas} style:width="{width}px" style:height="{height}px"></canvas>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <svg
        bind:this={svg}
        {width}
        {height}
        class:quiet={quietFocus}
        role="img"
        tabindex="0"
        aria-label="The screen with the picture or video where it was shown, and the fixations. Drag to pan, Ctrl + scroll or two fingers to zoom, double-click fits."
        style:cursor="grab"
        onpointerdown={onPointerDown}
        onblur={() => (quietFocus = false)}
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
          {#if box}
            <line class="guide" x1={box.x} x2={box.x} y1={axisY - 4} y2={box.y} />
            <line class="guide" x1={box.x + box.w} x2={box.x + box.w} y1={axisY - 4} y2={box.y} />
            <line class="guide" x1={axisX - 4} x2={box.x} y1={box.y} y2={box.y} />
            <line class="guide" x1={axisX - 4} x2={box.x} y1={box.y + box.h} y2={box.y + box.h} />
          {/if}
        {/if}
        {#if box}
          <rect class="frame" x={box.x} y={box.y} width={box.w} height={box.h} />
        {/if}
      </svg>
    </div>
  </div>

  {#if media && region}
    {#if custom || startMs !== null}
      <div class="fields" role="group" aria-label={custom ? 'Custom position' : 'Video start'}>
        {#each custom ? FIELDS : [] as f (f.key)}
          <label class="well">
            <span class="k">{f.label}</span>
            <input type="number" step="any" value={shown(region[f.key])} aria-label="{f.title}, in the screen's pixels" onchange={e => typed(f.key, e.currentTarget)} onkeydown={onFieldKey} />
          </label>
        {/each}
        {#if startMs !== null}
          <label class="well wide" use:tooltipAction={{ content: "When the video's first frame shows, in ms since this stimulus began in the recording. Negative if the video started first." }}>
            <span class="k">Starts at</span>
            <input type="number" step="any" value={String(startMs)} aria-label="Video starts at, in ms" onchange={e => typedStart(e.currentTarget)} onkeydown={onFieldKey} />
            <span class="k">ms</span>
          </label>
        {/if}
        {#if custom}<span class="units">in the screen's pixels</span>{/if}
      </div>
    {/if}
    {#if counts && counts.total > 0}
      <p class="counts">
        {#if screen}<span><b>Off the screen</b> {plural(counts.offScreen, 'fixation', 'fixations')} <span class="muted">(an offset or drift, looking away, or a wrong screen size or coordinates)</span></span>{/if}
        <span><b>{screen && !frame.mapped ? 'On the screen, off the' : 'Off the'} {word}</b> {plural(counts.offPicture, 'fixation', 'fixations')} <span class="muted">(Outside the stimulus in plots)</span></span>
      </p>
    {:else if participant === null}
      <p class="counts muted">No fixations with positions here to check against.</p>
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

  /* Whose fixations: one line, never wrapping. */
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

  .counts {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 24px;
    margin: 14px 0 0;
    min-height: 20px;
    font-size: var(--text-md);
    line-height: 20px;
    font-variant-numeric: tabular-nums;
  }
  .counts b {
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
