<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { SHARED } from '$lib/data/media/table'
  import { COORDINATES, COORDINATES_LABEL, hasVisualAngle, pxPerDegree, type Coordinates, type RecordingScreen } from '$lib/data/media/screens'
  import type { ScreenValues } from '$lib/data/media/mediaChange'
  import { plural } from '$lib/data/library/format'
  import InputNumber from '$lib/shared/components/InputNumber.svelte'
  import InputRadio from '$lib/shared/components/InputRadio.svelte'
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import Screen from './kit/Screen.svelte'
  import type { AxisLibraryUi } from './colouredLibraryUi'
  import { implausible, screenSummary, type ScreenGroup } from './screenPage'

  /**
   * The screen the study's gaze was measured on, in place of the Stimuli
   * list: its size in pixels and millimetres, the viewing distance, and
   * how gaze coordinates count where a file does not say, so placement rules can put pictures on
   * it and classifiers and metrics can work in degrees of visual angle.
   * What the eye tracker recorded is used as it is; what is typed here
   * fills only what it left unknown, for every recording. The groups say
   * what each set of recordings has now and where it comes from; values
   * that look wrong are said, never refused. Each change is one undo step.
   */
  interface Props {
    ui: AxisLibraryUi
  }

  let { ui }: Props = $props()
  const { engine } = getGazePlotterSession()

  const BLANK: ScreenValues = { widthPx: Number.NaN, heightPx: Number.NaN, widthMm: Number.NaN, heightMm: Number.NaN, distanceMm: Number.NaN, coordinates: null }

  /** What is typed for every recording, and the rows single recordings brought from combined studies. */
  const typed = $derived.by(() => {
    void engine.mediaVersion
    const media = engine.metadata?.media
    if (!media) return { values: BLANK, own: 0 }
    const row = media.screenRecord(media.screenAt(SHARED))
    let own = 0
    for (let id = 0; id < media.screenIds; id++) if (media.isScreen(id) && media.scrRecording[id] !== SHARED) own++
    if (!row) return { values: BLANK, own }
    const { recording: _, ...values } = row
    return { values, own }
  })
  const summary = $derived.by(() => {
    void engine.mediaVersion
    const cells = untrack(() => engine.cells)
    return cells ? screenSummary(cells) : null
  })

  function put(change: Partial<ScreenValues>, dropOwn = false) {
    ui.run({ kind: 'screen', values: { ...$state.snapshot(typed.values), ...change }, dropOwn }, { stay: true })
  }
  const number = (key: 'widthPx' | 'heightPx' | 'widthMm' | 'heightMm' | 'distanceMm') => (value: number | undefined) => {
    const next = value ?? Number.NaN
    if (Object.is(next, typed.values[key]) || (Number.isNaN(next) && Number.isNaN(typed.values[key]))) return
    put({ [key]: next })
  }
  const shown = (v: number) => (Number.isFinite(v) ? v : undefined)

  const from = (source: RecordingScreen['pxFrom']) => (source === 'tracker' ? 'from the tracker' : 'typed')
  const pxWords = (s: RecordingScreen) => (s.pxFrom ? `${s.widthPx} × ${s.heightPx} px, ${from(s.pxFrom)}` : 'Size in pixels unknown')
  const mmWords = (s: RecordingScreen) => (s.mmFrom ? `${Math.round(s.widthMm)} × ${Math.round(s.heightMm)} mm, ${from(s.mmFrom)}` : 'Size in millimetres unknown')
  function angleWords({ screen: s, inPixels }: ScreenGroup): string {
    const missing = [!s.pxFrom && 'the size in pixels', !s.mmFrom && 'the size in millimetres', !s.distanceFrom && 'the viewing distance', !inPixels && s.coordinatesFrom === null && 'how gaze coordinates count'].filter(Boolean)
    if (missing.length > 0) return `No visual angle: needs ${missing.length > 1 ? `${missing.slice(0, -1).join(', ')} and ` : ''}${missing[missing.length - 1]}`
    const deg = pxPerDegree(s)
    if (s.distanceFrom === 'tracker') return deg === null ? 'Visual angle, with the distance from the tracker' : `Visual angle, with the distance from the tracker: 1° is about ${Math.round(deg)} px at the centre`
    return deg === null ? 'Visual angle' : `Visual angle: 1° is about ${Math.round(deg)} px at the centre`
  }

  const COORDINATES_HELP: Record<Coordinates, string> = {
    'px-top-left': 'Tobii and SMI, and most screen software.',
    'px-bottom-left': 'As on a chart; some lab scripts.',
    'px-centre-down': 'Some lab scripts.',
    'px-centre-up': 'PsychoPy in pix units.',
    'share-top-left': '0 to 1, y down: normalized gaze, as in the Tobii Pro SDK.',
    'share-bottom-left': '0 to 1, y up: Pupil Labs surfaces.',
    norm: 'PsychoPy in norm units.',
    height: 'PsychoPy in height units.',
  }
  const coordinateOptions = COORDINATES.map(c => ({ value: c, label: COORDINATES_LABEL[c], description: COORDINATES_HELP[c] }))
  const coordinatesOf = (value: string): Coordinates => COORDINATES.find(c => c === value) ?? 'px-top-left'
  /** What looks wrong in the typed values, said beside them. */
  const doubts = $derived(implausible(typed.values))
</script>

{#snippet originMark(value: string)}
  {@const c = coordinatesOf(value)}
  {@const left = c === 'px-top-left' || c === 'px-bottom-left' || c === 'share-top-left' || c === 'share-bottom-left'}
  {@const top = c === 'px-top-left' || c === 'share-top-left'}
  {@const bottom = c === 'px-bottom-left' || c === 'share-bottom-left'}
  {@const x = left ? 4 : 16}
  {@const y = top ? 3 : bottom ? 17 : 10}
  {@const dy = top || c === 'px-centre-down' ? 6 : -6}
  <svg width="32" height="20" viewBox="0 0 32 20" aria-hidden="true">
    <rect class="screen" x="2.5" y="1.5" width="27" height="17" />
    <line class="axis" x1={x} y1={y} x2={x + 8} y2={y} />
    <line class="axis" x1={x} y1={y} x2={x} y2={y + dy} />
    <circle class="origin" cx={x} cy={y} r="1.75" />
  </svg>
{/snippet}

<Screen back={{ label: 'Stimuli', onselect: () => ui.closePage() }} current="Screen">
  <PaneSection>
    <p class="lead">The screen the gaze was measured on. What the eye tracker recorded is used as it is; what you type here fills only what it left unknown, for every recording.</p>
  </PaneSection>

  {#if summary && (summary.groups.length > 0 || summary.mapped > 0)}
    <PaneSection title="Recordings">
      {#each summary.groups as g, i (i)}
        <div class="group">
          <b>{summary.groups.length === 1 ? `All ${plural(g.recordings.length, 'recording', 'recordings')}` : plural(g.recordings.length, 'recording', 'recordings')}</b>
          <span>{pxWords(g.screen)}</span>
          <span>{mmWords(g.screen)}</span>
          <span class:warn={!g.inPixels || !hasVisualAngle(g.screen)}>{angleWords(g)}</span>
        </div>
      {/each}
      <div class="lines">
        {#if summary.mapped > 0}
          <p>{plural(summary.mapped, 'recording was', 'recordings were')} mapped onto pictures by the export: their gaze is in the pictures' own pixels, on no screen.</p>
        {/if}
        {#if summary.unframed.size > 0}
          <p class="warn">{plural(summary.unframed.size, 'recording counts', 'recordings count')} gaze from another corner or as shares of the screen, and needs the screen's size in pixels; until then its fixations stay as imported.</p>
        {/if}
        {#if summary.unframed.share > 0}
          <p class="warn">{plural(summary.unframed.share, 'recording has', 'recordings have')} gaze positions between about 0 and 1, so they look like shares of the screen, not pixels. Pick how they count under Gaze coordinates below.</p>
        {/if}
        {#if summary.unframed.centred > 0}
          <p class="warn">{plural(summary.unframed.centred, 'recording has', 'recordings have')} gaze positions around zero, between about -1 and 1, so they look like PsychoPy's norm or height units, not pixels. Check which the experiment used, then pick it under Gaze coordinates below.</p>
        {/if}
        {#if typed.own > 0}
          <p>
            {plural(typed.own, 'recording keeps the screen typed in its own study', 'recordings keep the screens typed in their own studies')}, from before the studies were combined; what you type here fills only what {typed.own === 1 ? 'it leaves' : 'they leave'} unknown.
            <PaneEditLink onclick={() => put({}, true)}>Use these values for every recording</PaneEditLink>
          </p>
        {/if}
      </div>
    </PaneSection>
  {/if}

  <PaneSection title="Size">
    <div class="pairs">
      <div class="pair" role="group" aria-label="Size in pixels">
        <span class="k">In pixels</span>
        <span class="number"><InputNumber compact showLabel={false} label="Width in pixels" unit="px" step="any" allowEmpty value={shown(typed.values.widthPx)} onValueChange={number('widthPx')} /></span>
        <span class="by">×</span>
        <span class="number"><InputNumber compact showLabel={false} label="Height in pixels" unit="px" step="any" allowEmpty value={shown(typed.values.heightPx)} onValueChange={number('heightPx')} /></span>
      </div>
      <div class="pair" role="group" aria-label="Size in millimetres">
        <span class="k">In millimetres</span>
        <span class="number"><InputNumber compact showLabel={false} label="Width in millimetres" unit="mm" step="any" allowEmpty value={shown(typed.values.widthMm)} onValueChange={number('widthMm')} /></span>
        <span class="by">×</span>
        <span class="number"><InputNumber compact showLabel={false} label="Height in millimetres" unit="mm" step="any" allowEmpty value={shown(typed.values.heightMm)} onValueChange={number('heightMm')} /></span>
      </div>
    </div>
    {#each doubts.size as doubt (doubt)}<p class="doubt">{doubt}</p>{/each}
    <p class="note">The resolution the experiment ran at (it can differ from the monitor's own, for example with display scaling), and the lit area of the screen measured with a ruler, without its frame.</p>
  </PaneSection>

  <PaneSection title="Viewing distance">
    <div class="pair" role="group" aria-label="Viewing distance">
      <span class="k">Eyes to screen</span>
      <span class="number"><InputNumber compact showLabel={false} label="Viewing distance in millimetres" unit="mm" step="any" allowEmpty value={shown(typed.values.distanceMm)} onValueChange={number('distanceMm')} /></span>
    </div>
    {#each doubts.distance as doubt (doubt)}<p class="doubt">{doubt}</p>{/each}
    <p class="note">From the eyes to the centre of the screen, as set up in the lab (with a chin rest), or else the mean distance the tracker reported.</p>
    <p class="note">Used only where the tracker did not record the eyes' positions. The eye is then taken to sit before the screen's centre the whole time, so head movement is not followed; a distance 5 cm off changes angles and speeds by about 8 %.</p>
  </PaneSection>

  {#if summary && summary.unstated > 0}
    <PaneSection title="Gaze coordinates">
      <p class="note lead-note">For the {plural(summary.unstated, 'recording', 'recordings')} from files that do not say how their gaze counts. Tobii, SMI and OGAMA files state it, and it is kept.{typed.values.coordinates === null ? ' Not set yet: read as pixels from the top left until you pick.' : ''}</p>
      {#key typed.values.coordinates}
        <InputRadio layout="list" legend="How the gaze coordinates count" options={coordinateOptions} value={typed.values.coordinates ?? ''} figure={originMark} onchange={e => put({ coordinates: coordinatesOf(e.detail) })} />
      {/key}
    </PaneSection>
  {/if}
</Screen>

<style>
  .lead-note {
    margin-bottom: 8px;
  }
  .lead,
  .note,
  .lines p {
    margin: 0;
    font-size: var(--text-md);
    line-height: 20px;
    color: var(--c-darkgrey);
  }
  .note {
    margin-top: 8px;
    font-size: var(--text-sm);
    line-height: 17px;
  }
  .lines {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 8px;
  }
  .lines p {
    color: var(--c-black);
  }
  .lines .warn {
    color: var(--c-warning);
  }
  .group {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 8px;
    font-size: var(--text-md);
    line-height: 20px;
  }
  .group b {
    font-weight: 600;
  }
  .group .warn {
    color: var(--c-warning);
  }
  .pairs {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .pair {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .k {
    width: 112px;
    flex: none;
    color: var(--c-darkgrey);
  }
  .by {
    color: var(--c-darkgrey);
  }
  .number {
    width: 104px;
  }
  .doubt {
    margin: 8px 0 0;
    font-size: var(--text-sm);
    line-height: 17px;
    color: var(--c-warning);
  }
  .screen {
    fill: var(--c-white);
    stroke: var(--c-midgrey);
  }
  .axis {
    stroke: var(--c-black);
    stroke-width: 1.25;
  }
  .origin {
    fill: var(--c-stimuli);
  }
</style>
