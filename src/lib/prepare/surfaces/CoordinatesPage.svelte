<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import { COORDINATES, COORDINATES_OF, type Coordinates, type Units } from '$lib/data/media/screens'
  import type { SurfaceGroup } from '$lib/data/library/surfaces'
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'
  import Screen from '../kit/Screen.svelte'
  import type { StimulusLibraryUi } from '../colouredLibraryUi'
  import ChoiceGrid from './ChoiceGrid.svelte'
  import ScreenAsk from './ScreenAsk.svelte'
  import { readingKinds } from './coordinatesFigure'
  import { COORDINATES_WORDS, originOf } from './coordinatesWords'
  import { peopleWord } from './surfaceWords'

  /** Where the gaze of some people's files counts from, asked only where the file does not say: the choices their values allow, a question for each kind of values. */
  interface Props {
    ui: StimulusLibraryUi
    groups: readonly SurfaceGroup[]
    participants: readonly number[]
    back: { label: string; onselect: () => void }
  }

  let { ui, groups, participants, back }: Props = $props()
  const { engine } = getGazePlotterSession()

  const kinds = $derived.by(() => {
    void engine.mediaVersion
    return readingKinds(engine, participants)
  })
  const on = $derived(groups.filter(g => g.participants.some(p => participants.includes(p))))
  const optionsOf = (units: Units) => COORDINATES_OF[units].map(c => ({ value: c, label: COORDINATES_WORDS[c].label, detail: COORDINATES_WORDS[c].used }))
  /** What the values look like, where files differ in it. */
  const LOOKS: Record<Units, string> = { px: 'pixels', 'centred-px': 'pixels from the centre', share: 'values from 0 to 1', centred: 'values around 0' }
  const readingOf = (value: string): Coordinates => COORDINATES.find(c => c === value) ?? 'px-top-left'
</script>

<Screen {back} current="Gaze coordinates">
  {#each kinds as kind (kind.units)}
    <PaneSection title="Where does your gaze data start?">
      <ChoiceGrid name="Where the gaze data starts, {LOOKS[kind.units]}" columns={2} options={optionsOf(kind.units)} value={kind.value} onchange={v => ui.run({ kind: 'coordinates', recordings: kind.recordings, coordinates: readingOf(v) }, { stay: true })}>
        {#snippet figure(v)}
          {const o = $derived(originOf(readingOf(v)))}
          {const x = $derived(4 + o.x * 64)}
          {const y = $derived(4 + o.y * 36)}
          <svg width="72" height="44" viewBox="0 0 72 44" aria-hidden="true">
            <rect class="screen" x="4" y="4" width="64" height="36" />
            <path class="axis" d="M{x} {y} h22 m-5 -3 l5 3 l-5 3 M{x} {y} v{o.down * 16} m-3 {o.down * -5} l3 {o.down * 5} l3 {o.down * -5}" />
            <circle class="origin" cx={x} cy={y} r="3" />
          </svg>
        {/snippet}
      </ChoiceGrid>
      <p>{peopleWord(kind.participants.length)} whose file does not say{kinds.length > 1 ? `, ${LOOKS[kind.units]}` : ''}.</p>
    </PaneSection>
  {/each}
  <PaneSection>
    <ScreenAsk {ui} groups={on} />
  </PaneSection>
</Screen>

<style>
  svg {
    display: block;
    fill: none;
  }
  .screen {
    fill: var(--c-white);
    stroke: var(--c-faint);
  }
  .axis {
    stroke: var(--c-stimuli);
    stroke-width: 1.5;
  }
  .origin {
    fill: var(--c-stimuli);
  }
  p {
    margin: 12px 0 0;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
</style>
