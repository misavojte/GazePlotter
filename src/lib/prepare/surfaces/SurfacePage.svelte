<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import { getStimulus } from '$lib/data/engine'
  import { NO_SCREEN, type ScreenValues, type Trial } from '$lib/data/media/screenChange'
  import type { SurfaceSource } from '$lib/data/media/screens'
  import { typedValues, type SurfaceGroup } from '$lib/data/library/surfaces'
  import { cm, count, stimuliWord } from '$lib/data/library/format'
  import Button from '$lib/shared/components/Button.svelte'
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'
  import PaneDivider from '$lib/workspace/pane/PaneDivider.svelte'
  import Screen from '../kit/Screen.svelte'
  import type { StimulusLibraryUi } from '../colouredLibraryUi'
  import { AnotherScreenTask } from './anotherScreen.svelte'
  import CheckMark from './CheckMark.svelte'
  import LengthFields from './LengthFields.svelte'
  import ScreenFields from './ScreenFields.svelte'
  import { peopleWord, screenName, sharesStimuli } from './surfaceWords'

  /**
   * One surface the study's gaze was measured on, in place of the Stimuli
   * list. A screen: its values, what the tracker recorded as read, the rest
   * typed (ScreenFields), and the way to say that some stimuli or people
   * were on another one; with several screens, which one is shown is picked
   * first. Pictures the gaze was mapped onto: how wide each really was and
   * how far from the eyes. Each change is one undo step.
   */
  interface Props {
    ui: StimulusLibraryUi
    groups: readonly SurfaceGroup[]
    group: SurfaceGroup
    back: { label: string; onselect: () => void }
    onselect: (at: Trial) => void
  }

  let { ui, groups, group, back, onselect }: Props = $props()
  const { engine } = getGazePlotterSession()
  const CM = 10

  const screens = $derived(groups.filter(g => g.kind === 'screen'))
  const title = $derived(group.kind === 'picture' ? 'The picture itself' : screens.length > 1 ? `${count(screens.length)} screens` : group.px || group.unknown ? screenName(group) : 'Screen')
  const byPeople = $derived(sharesStimuli(screens))
  const check = (key: 'screen' | 'size' | 'distance') => group.checks.find(c => c.key === key)
  const tracked = (from: readonly SurfaceSource[]) => from.every(f => f === 'tracker')
  const recorded = $derived({
    px: tracked(group.pxFrom) && group.px ? screenName(group) : null,
    mm: tracked(group.mmFrom) && group.mm ? `${cm(group.mm.width)} × ${cm(group.mm.height)} cm` : null,
    distance: tracked(group.distanceFrom) && group.distance ? `${cm(group.distance.median)} cm` : null,
    spread: check('distance')?.spread ?? null,
  })
  const typed = $derived.by(() => {
    const cells = engine.cells
    return cells ? typedValues(cells, group) : NO_SCREEN
  })
  const put = (trials: readonly Trial[], values: Partial<ScreenValues>) => ui.run({ kind: 'screen', change: { trials, values, as: 'here' } }, { stay: true })

  /** Each real picture with what is known of it. */
  const pictures = $derived.by(() => {
    const cells = engine.cells
    if (group.kind !== 'picture' || !cells) return []
    return group.stimuli.map(id => {
      const trials = group.trials.filter(([s]) => s === id)
      const surface = cells.surface(...trials[0])
      return { id, name: getStimulus(engine, id).name, trials, widthMm: surface?.widthMm ?? Number.NaN, distanceMm: surface?.distanceMm ?? Number.NaN }
    })
  })
</script>

<Screen {back} current={title}>
  {#if group.kind === 'picture'}
    <div class="pictures">
      <div class="head" aria-hidden="true"><span></span><span></span><span>Whole width</span><span>From eyes</span></div>
      {#each pictures as p (p.id)}
        <div class="picture" role="group" aria-label={p.name}>
          <CheckMark state={Number.isFinite(p.widthMm) && Number.isFinite(p.distanceMm) ? 'known' : 'optional'} />
          <span class="name" title={p.name}>{p.name}</span>
          <LengthFields labels={['Whole width in cm']} unit="cm" values={[p.widthMm / CM]} onchange={([w]) => put(p.trials, { widthMm: w * CM })} />
          <LengthFields labels={['From the eyes in cm']} unit="cm" values={[p.distanceMm / CM]} onchange={([d]) => put(p.trials, { distanceMm: d * CM })} />
        </div>
      {/each}
    </div>
  {:else}
    {#if screens.length > 1}
      <div class="screens" role="radiogroup" aria-label="Screens">
        {#each screens as s (s.key)}
          <label class="screen">
            <input class="sr-only" type="radio" name="screen" checked={s === group} onchange={() => onselect(s.trials[0])} />
            <span class="size">{screenName(s)}</span>
            <span class="who">{byPeople ? peopleWord(s.participants.length) : stimuliWord(s.stimuli.length)}</span>
            <CheckMark state={s.unknown ? 'unknown' : s.checks.some(c => c.state === 'needed' && c.key === 'screen') ? 'needed' : s.pxPerDegree ? 'known' : 'optional'} />
          </label>
        {/each}
      </div>
      <PaneDivider />
    {/if}
    <PaneSection>
      <ScreenFields
        values={typed}
        onchange={values => put(group.trials, values)}
        {recorded}
        states={{ px: check('screen')?.state ?? 'known', mm: check('size')?.state ?? 'known', distance: check('distance')?.state ?? 'known' }}
      />
    </PaneSection>
    <PaneDivider />
    <PaneSection>
      <p class="on">{stimuliWord(group.stimuli.length)}, {peopleWord(group.participants.length)}</p>
      <div class="more">
        {#if group.stimuli.length > 1 || group.participants.length > 1}
          <Button size="sm" onclick={() => ui.start(new AnotherScreenTask(group.trials))}>Some were on another screen…</Button>
        {/if}
        {#if group.another}
          <Button size="sm" onclick={() => ui.run({ kind: 'screen', change: { trials: group.trials, values: null, as: 'own' } }, { stay: true })}>Put back on the first screen</Button>
        {/if}
      </div>
    </PaneSection>
  {/if}
</Screen>

<style>
  .pictures {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px var(--edge);
  }
  .head,
  .picture {
    display: grid;
    grid-template-columns: 14px minmax(0, 1fr) 92px 92px;
    align-items: center;
    gap: 8px;
  }
  .head {
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .screens {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 4px 8px 8px;
  }
  .screen {
    position: relative;
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 36px;
    padding: 0 8px;
    border-radius: var(--rounded-md);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
  }
  .screen:hover {
    background: var(--c-well);
  }
  .screen:has(input:checked) {
    background: var(--c-white);
    box-shadow: inset 0 0 0 1.5px var(--c-black);
    font-weight: 600;
  }
  .screen:has(input:focus-visible) {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
  }
  .size {
    flex: 1;
    min-width: 0;
  }
  .who {
    font-size: var(--text-sm);
    font-weight: 400;
    color: var(--c-darkgrey);
  }
  .on {
    margin: 0 0 8px;
    font-weight: 600;
  }
  .more {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }
</style>
