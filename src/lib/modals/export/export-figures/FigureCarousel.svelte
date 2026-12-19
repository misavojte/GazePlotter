<script lang="ts">
  import ChevronLeft from 'lucide-svelte/icons/chevron-left'
  import ChevronRight from 'lucide-svelte/icons/chevron-right'
  import type { Attachment } from 'svelte/attachments'
  import { getGazePlotterSession } from '$lib/session'
  import type { AllGridTypes } from '$lib/workspace/grid'
  import { reducedMotion } from '$lib/shared/motion'
  import FigurePreview from './FigurePreview.svelte'
  import { itemExportProps } from './view'

  /**
   * The figures as they will export, as an M3 hero carousel: the current
   * figure large in the middle, its neighbours peeking at both sides,
   * smaller and dimmed. The browser scrolls it: a touch or trackpad swipe
   * stops at the next figure (scroll snapping, one stop per swipe), and the
   * arrow keys, the round edge buttons and a click on a peeking figure
   * scroll there too. The scroll position alone says which figure is
   * current, so the caption never disagrees with what is in the middle.
   * Figures near the current one stay drawn, so none arrives blank. Under
   * it: the figure's name and details, where it is in the set, and its real
   * output size.
   */
  interface Props {
    items: readonly AllGridTypes[]
    dpi: number
    margin: number
    /** A figure's name and its details ("Scarf Plot", "Shelf 3, Experts"). */
    describe: (item: AllGridTypes) => { name: string; detail: string }
  }

  let { items, dpi, margin, describe }: Props = $props()
  const { grid } = getGazePlotterSession()

  const HEIGHT = 360
  /** Figures each side of the current one that stay drawn: the peeking ones and the next to come. */
  const DRAWN = 2

  let track = $state<HTMLElement | null>(null)
  const slides: (HTMLElement | null)[] = $state([])
  /** The slide nearest the middle of the track, as last scrolled. */
  let nearest = $state(0)

  const many = $derived(items.length > 1)
  const at = $derived(Math.min(nearest, Math.max(0, items.length - 1)))
  const current = $derived(items[at] ?? null)
  const about = $derived(current ? describe(current) : null)
  const size = $derived.by(() => {
    if (!current) return null
    const props = itemExportProps(current, grid, margin)
    const w = Math.round(props.width * (dpi / 96))
    const h = Math.round(props.height * (dpi / 96))
    const cm = (px: number) => ((px / dpi) * 2.54).toFixed(1)
    return `${w} × ${h} px, ${cm(w)} × ${cm(h)} cm at ${dpi} DPI`
  })

  /** Which slide's centre is closest to the track's centre. */
  function measure() {
    if (!track) return
    const middle = track.scrollLeft + track.clientWidth / 2
    let best = 0
    let gap = Infinity
    slides.forEach((slide, i) => {
      if (!slide) return
      const d = Math.abs(slide.offsetLeft + slide.offsetWidth / 2 - middle)
      if (d < gap) {
        gap = d
        best = i
      }
    })
    nearest = best
  }

  /** Scroll a figure to the middle; the scroll itself then makes it current. */
  function go(to: number) {
    const slide = slides[Math.max(0, Math.min(items.length - 1, to))]
    slide?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
  }

  /** The carousel pattern: the focused track moves with the arrow keys. */
  const arrows: Attachment<HTMLElement> = node => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      go(at + (event.key === 'ArrowRight' ? 1 : -1))
    }
    node.addEventListener('keydown', key)
    return () => node.removeEventListener('keydown', key)
  }

  /** A click on a peeking figure brings it to the middle. */
  const bringIn =
    (i: number): Attachment<HTMLElement> =>
    node => {
      const click = () => i !== at && go(i)
      node.addEventListener('click', click)
      return () => node.removeEventListener('click', click)
    }
</script>

<section class={['carousel', many && 'many']} aria-roledescription="carousel" aria-label="Figures as they will export">
  <div class="viewport">
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="track" bind:this={track} onscroll={measure} {@attach arrows} tabindex={many ? 0 : -1} role="group" aria-label="Figures, use the arrow keys">
      {#each items as item, i (item.id)}
        <!-- One markup whatever the slide's place, so a drawn figure is never torn down when it becomes the current one. -->
        <div class={['slide', i === at && 'current']} bind:this={slides[i]} role="group" aria-roledescription="slide" aria-label="{i + 1} of {items.length}, {describe(item).name}" {@attach bringIn(i)}>
          {#if Math.abs(i - at) <= DRAWN}
            <FigurePreview {item} {margin} maxHeight={HEIGHT - 32} />
          {:else}
            <span class="placeholder">{describe(item).name}</span>
          {/if}
        </div>
      {/each}
    </div>
    {#if many && at > 0}
      <button type="button" class="nav prev" aria-label="Previous figure" onclick={() => go(at - 1)}><ChevronLeft size={20} strokeWidth={2} /></button>
    {/if}
    {#if many && at < items.length - 1}
      <button type="button" class="nav next" aria-label="Next figure" onclick={() => go(at + 1)}><ChevronRight size={20} strokeWidth={2} /></button>
    {/if}
  </div>
  {#if about}
    <div class="caption">
      <p class="name"><span class="title">{about.name}</span>{#if about.detail}<span class="detail">{about.detail}</span>{/if}</p>
      {#if many}<span class="count" aria-live="polite">{at + 1} of {items.length}</span>{/if}
      {#if size}<p class="size">{size}</p>{/if}
    </div>
  {/if}
</section>

<style>
  .carousel {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .viewport {
    position: relative;
  }
  /* Snapping track; with several figures the current one takes 80% and the neighbours peek in the rest. */
  .track {
    display: flex;
    gap: 12px;
    overflow-x: auto;
    scroll-snap-type: x mandatory;
    scrollbar-width: none;
    overscroll-behavior-x: contain;
    border-radius: 16px;
  }
  .track::-webkit-scrollbar {
    display: none;
  }
  .track:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 2px;
  }
  .many .track {
    padding-inline: 10%;
    scroll-padding-inline: 10%;
  }
  /* A slide: an M3 carousel item, a tonal surface with large corners. */
  .slide {
    flex: 0 0 100%;
    display: grid;
    place-items: center;
    box-sizing: border-box;
    height: 360px;
    padding: 16px;
    border-radius: 16px;
    background: var(--c-stage);
    scroll-snap-align: center;
    /* Each swipe stops at the next figure, however fast: the browser's own paging, for touch and trackpad alike. */
    scroll-snap-stop: always;
    transition:
      opacity var(--motion-medium) var(--ease-standard),
      transform var(--motion-medium) var(--ease-emphasized);
  }
  .many .slide {
    flex-basis: 80%;
  }
  .many .slide:not(.current) {
    opacity: 0.5;
    transform: scale(0.92);
  }
  .many .slide:not(.current) {
    cursor: pointer;
  }
  .placeholder {
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  /* M3 icon buttons on the edges: round, raised, over the peeking figures. */
  .nav {
    position: absolute;
    top: 50%;
    display: grid;
    place-items: center;
    width: 40px;
    height: 40px;
    margin-top: -20px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: var(--c-white);
    color: var(--c-black);
    box-shadow:
      0 1px 2px color-mix(in srgb, var(--c-black) 14%, transparent),
      0 2px 6px color-mix(in srgb, var(--c-black) 10%, transparent);
    cursor: pointer;
  }
  .nav:hover {
    background: var(--c-lightgrey);
  }
  .nav:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 2px;
  }
  .prev {
    left: 8px;
  }
  .next {
    right: 8px;
  }
  .caption {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 2px 12px;
    padding-inline: 4px;
  }
  .name {
    margin: 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .title {
    font-weight: 600;
  }
  .detail {
    margin-left: 8px;
    color: var(--c-darkgrey);
  }
  .count {
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
    font-variant-numeric: tabular-nums;
  }
  .size {
    grid-column: 1 / -1;
    margin: 0;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
    font-variant-numeric: tabular-nums;
  }
  @media (prefers-reduced-motion: reduce) {
    .slide {
      transition: none;
    }
  }
</style>
