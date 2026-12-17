<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import { getStimulus, stimulusMedium } from '$lib/data/engine'
  import { surfaceDegrees } from '$lib/data/media/screens'
  import type { SurfaceGroup } from '$lib/data/library/surfaces'
  import { cm, count } from '$lib/data/library/format'
  import Figure from '../kit/Figure.svelte'
  import ScreenThumb from '../ScreenThumb.svelte'
  import EyeScreen from './EyeScreen.svelte'
  import PictureStrip from './PictureStrip.svelte'
  import { sharesStimuli } from './surfaceWords'

  /**
   * Beside a surface's page: what one degree of view covers there. A screen
   * is drawn before the eye, every screen of the study to one scale where
   * they have their size in cm; the pictures gaze was mapped onto stand
   * side by side to one scale, each with the degrees it filled.
   */
  interface Props {
    groups: readonly SurfaceGroup[]
    group: SurfaceGroup
  }

  let { groups, group }: Props = $props()
  const { engine } = getGazePlotterSession()

  const screens = $derived(groups.filter(g => g.kind === 'screen'))
  const same = $derived(sharesStimuli(screens))
  const degreeOf = (g: SurfaceGroup) => (g.pxPerDegree ? (g.pxPerDegree[0] + g.pxPerDegree[1]) / 2 : null)
  const degreeText = (g: SurfaceGroup) => {
    const [least, most] = (g.pxPerDegree ?? []).map(v => count(v))
    return least === most ? least : `${least} to ${most}`
  }
  const title = $derived(
    group.kind === 'picture' ? 'How big the pictures really were'
    : screens.length > 1 ? (same ? `The same stimuli on ${count(screens.length)} screens` : `${count(screens.length)} screens`)
    : group.pxPerDegree ? `One degree of view is ${degreeText(group)} px here` : 'The eye and the screen'
  )
  const lead = $derived(
    group.kind === 'picture'
      ? 'Pictures of known width are drawn to one scale. The wider one is and the closer the eyes, the more degrees it fills.'
      : "A degree is an angle seen from the eye. Its size in pixels depends on the screen's pixels, its width in cm and its distance."
  )
  /** The drawn height of each screen: to one scale where every one has its size in cm. */
  const tallest = $derived(screens.every(g => g.mm) ? Math.max(...screens.map(g => g.mm?.height ?? 0)) : null)
  const heightOf = (g: SurfaceGroup) => (screens.length === 1 ? 230 : tallest && g.mm ? (170 * g.mm.height) / tallest : 150)

  /** The canvas's width, for the pictures' common scale. */
  let width = $state(0)
  const pictures = $derived.by(() => {
    const cells = engine.cells
    if (group.kind !== 'picture' || !cells || width === 0) return []
    const all = group.stimuli.map(id => {
      const trial = group.trials.find(([s]) => s === id)
      const surface = trial ? cells.surface(...trial) : null
      const medium = stimulusMedium(engine, id)
      const ratio = medium && medium.width > 0 ? medium.height / medium.width : 0.7
      return { id, name: getStimulus(engine, id).name, medium, ratio, mm: surface?.mmFrom ? surface.widthMm : null, distance: surface?.distanceFrom ? surface.distanceMm : null, degrees: surface ? surfaceDegrees(surface) : null }
    })
    const known = all.flatMap(p => (p.mm ? [p.mm] : []))
    const widest = Math.max(1, ...known)
    const highest = Math.max(1, ...all.flatMap(p => (p.mm ? [p.mm * p.ratio] : [])))
    const k = Math.min(Math.min(320, width) / widest, 260 / highest)
    return all.map(p => {
      const w = p.mm ? Math.max(12, p.mm * k) : 100
      return { ...p, w, h: w * p.ratio }
    })
  })
</script>

<Figure {title} {lead}>
  {#if group.kind === 'picture'}
    <div class="pictures" bind:clientWidth={width}>
      {#each pictures as p (p.id)}
        <figure>
          {#if p.mm && p.medium?.kind}
            <ScreenThumb width={p.w} height={p.h} screen={null} region={{ x: 0, y: 0, width: p.medium.width, height: p.medium.height }} picture={{ blob: engine.files.getBlob(p.medium.file), kind: p.medium.kind }} dots={null} />
          {:else}
            <span class="open" style:width="{p.w}px" style:height="{p.h}px">How wide?</span>
          {/if}
          {#if p.mm}<span class="bar" style:width="{p.w}px"></span>{/if}
          <figcaption>
            {#if p.degrees}<b>{count(p.degrees)}° wide</b>{/if}
            {#if p.mm}<span>{cm(p.mm)} cm{p.distance ? `, from ${cm(p.distance)} cm` : ''}</span>{/if}
            <span class="name" title={p.name}>{p.name}</span>
          </figcaption>
        </figure>
      {/each}
    </div>
  {:else}
    <div class="screens">
      {#each screens as g (g.key)}
        <EyeScreen px={g.px} mm={g.mm} distanceMm={g.distance?.median ?? null} degree={degreeOf(g)} height={heightOf(g)} note={screens.length > 1 ? `1° = ${degreeText(g)} px` : '1°, to scale'} faded={g !== group} />
      {/each}
    </div>
    <h3>Shown on it</h3>
    <PictureStrip stimuli={group.stimuli} />
  {/if}
</Figure>

<style>
  .screens {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }
  h3 {
    margin: 24px 0 12px;
    font-size: var(--text-md);
    font-weight: 600;
    line-height: 20px;
  }
  .pictures {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-end;
    gap: 32px 36px;
  }
  figure {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    max-width: 100%;
    margin: 0;
  }
  .open {
    display: grid;
    place-items: center;
    box-sizing: border-box;
    border: 1px dashed var(--c-darkgrey);
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  .bar {
    height: 7px;
    box-sizing: border-box;
    border: solid var(--c-black);
    border-width: 0 1px;
    background: linear-gradient(var(--c-black), var(--c-black)) center / 100% 1px no-repeat;
  }
  figcaption {
    display: flex;
    flex-direction: column;
    align-items: center;
    min-width: 96px;
    max-width: 160px;
    min-height: 56px;
    font-size: var(--text-sm);
    line-height: 18px;
    color: var(--c-darkgrey);
    text-align: center;
  }
  figcaption b {
    font-size: var(--text-md);
    font-weight: 600;
    color: var(--c-black);
  }
  .name {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--c-black);
  }
</style>
