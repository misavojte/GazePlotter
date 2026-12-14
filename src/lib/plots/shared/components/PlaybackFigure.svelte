<script lang="ts" generics="I extends StimulusInput, C extends KitChrome, S, H, St">
  import PlotCanvas from './PlotCanvas.svelte'
  import PlaybackBar, { PLAY_BAR_HEIGHT } from './PlaybackBar.svelte'
  import { usePlayer } from '../playback.svelte'
  import { useMediaCache } from '../mediaCache.svelte'
  import { getGazePlotterSession } from '$lib/session/context'
  import { participantItemOf } from '$lib/data/engine/selectors/entitySelectors'
  import { NONE } from '$lib/data/parts/table'
  import { INERT_HOST, type KitChrome, type PlotHost, type PlotKit } from '../kit'
  import type { PlayerState, StimulusInput } from '../stimulusSpace'
  import type { CanvasExportProps } from '../types'

  /**
   * The playback shell of a plot that declares `playback` (Scanpath, Fixation
   * Heatmap): the canvas host plus everything live around it. It owns the
   * PLAYER on the clock the platform joined (`host.playback`), the decoded
   * media and the play bar, and hands the kit their state as plain values
   * (`input.player`), so the scene rebuilds on every tick while the kit stays
   * pure. Export renders through it too, with the inert host (no clock): the
   * saved moment, else the rest. A view with playback off (`input.playbackOff`)
   * stays off the clock and parked, with no play bar; the view says why
   * where it lists what it leaves out.
   */
  interface Props extends CanvasExportProps {
    kit: PlotKit<I, C, S, H, St>
    input: I
    host?: PlotHost
  }

  let { kit, input, width, height, margin = 0, host = INERT_HOST }: Props = $props()

  // Per field, so an equal value in a new input object re-runs no player effect.
  const dataEnd = $derived(input.dataEnd)
  // A view with nothing to play (a placeholder) joins idle: no medium, moment or speed of its own.
  const settings = $derived(dataEnd === null ? null : input.settings)
  const medium = $derived(settings ? input.medium : null)
  const { engine } = getGazePlotterSession()
  // The file the medium shows: its bytes are what is decoded.
  const file = $derived(medium && medium.file !== NONE ? medium.file : null)
  const kind = $derived(file === null ? null : (medium?.kind ?? null))
  const trailLength = $derived(input.trailLength)
  const playbackSpeed = $derived(settings?.playbackSpeed ?? 1)
  const playbackOff = $derived(input.playbackOff)
  const covered = $derived(input.covered)
  const savedTime = $derived(playbackOff ? null : (settings?.playTime ?? null))
  const spanStart = $derived(input.span.start)
  const spanEnd = $derived(input.span.end)
  const participantId = $derived(settings?.participantId === undefined ? undefined : participantItemOf(engine, settings.participantId))
  // Off: the plot never joins the clock, so it stays parked on everything.
  const playback = $derived(playbackOff ? null : host.playback)

  // A medium that can't be decoded falls back to the fixation clock, and
  // the bar says why the background is missing.
  const media = useMediaCache()
  /** A picture: null while it decodes; reads the cache version so the canvas repaints when it is ready. */
  const image = $derived.by(() => {
    if (file === null || kind !== 'image') return null
    void media.version
    return media.picture(file)
  })
  /** A video's frames. */
  const source = $derived(file === null || kind !== 'video' ? null : media.video(file))
  /** The medium can't be decoded (a picture the browser refuses, a video codec the frame source refuses). */
  const mediaFailed = $derived.by(() => {
    if (file === null) return false
    void media.version
    return kind === 'video' ? (source?.error ?? null) !== null : media.failed(file)
  })
  /** When the video's first frame shows, cell ms. */
  const videoStart = $derived((medium?.startUs ?? 0) / 1000)

  // `playTime` null shows everything: an image's idle state.
  const player = usePlayer({
    playback: () => playback,
    kind: () => kind,
    videoEnd: () => (source?.info ? videoStart + source.info.durationUs / 1000 : 0),
    hasData: () => dataEnd !== null,
    dataEnd: () => dataEnd ?? 0,
    timelineStart: () => spanStart,
    timelineEnd: () => spanEnd,
    speed: () => playbackSpeed,
    trailLength: () => trailLength,
    savedTime: () => savedTime,
    spans: () => covered?.spans ?? null,
  })

  /** The trail: a length being dragged on the bar, until the committed one changes. */
  let trail = $derived(trailLength)

  const playTime = $derived(playbackOff ? null : player.playTime)
  /**
   * The video's frame at the moment shown, decoding ahead while it plays. On a
   * clock, the nearest decoded frame shows while that one decodes; export
   * draws only the exact frame. A new frame is a new input, so it repaints.
   */
  const frame = $derived.by(() => {
    if (!source || playTime === null) return null
    void source.version
    const us = (playTime - videoStart) * 1000
    source.ahead(player.isPlaying ? us : null, playbackSpeed)
    return source.peek(us) ?? (player.clock ? source.nearest(us) : null)
  })

  const playerState = $derived<PlayerState>({
    playTime,
    trail,
    isPlaying: player.isPlaying,
    picture: kind === 'video' ? frame : image,
  })
  const kitInput = $derived({ ...input, player: playerState })

  /** The bar gets its own row below the canvas, on screen only, and none when playback is off. */
  const hasPlayBar = $derived(dataEnd !== null && host.playback !== null && !playbackOff)
  const canvasHeight = $derived(hasPlayBar ? Math.max(60, height - PLAY_BAR_HEIGHT) : height)

  // ── Play bar: hovering its rail marks that moment on the stimulus's other plots.
  let element = $state<HTMLDivElement | null>(null)

  // A one-participant plot (a scanpath panel) marks that participant with it.
  function onRailHover(t: number | null) {
    host.publish(
      t === null
        ? null
        : { times: () => [t], participants: participantId === undefined ? undefined : () => [participantId] }
    )
  }
</script>

<div class="playback-host" bind:this={element}>
  <PlotCanvas {kit} input={kitInput} {width} {height} {margin} {canvasHeight} {host} />
  {#if hasPlayBar}
    <PlaybackBar
      {playback}
      clock={player.clock}
      span={player.span}
      playTime={player.playTime}
      isPlaying={player.isPlaying}
      {trailLength}
      {covered}
      {kind}
      videoReady={(source?.info ?? null) !== null}
      {mediaFailed}
      host={element}
      onDraft={ms => (trail = ms ?? trailLength)}
      onHoverTime={onRailHover}
    />
  {/if}
</div>

<style>
  .playback-host {
    display: flex;
    flex-direction: column;
    width: fit-content;
    height: fit-content;
  }
</style>
