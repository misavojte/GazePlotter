<script lang="ts">
  import { untrack } from 'svelte'
  import type { StimulusId, LibraryAoi } from './libraryData'
  import { type AoiLibraryUi, type Screen, setLibraryUi } from './ui.svelte'
  import Library from '../kit/Library.svelte'
  import RowText from '../kit/RowText.svelte'
  import ListFoot from './ListFoot.svelte'
  import AoiPage from './AoiPage.svelte'
  import OutlinePage from './OutlinePage.svelte'
  import BucketPage from './BucketPage.svelte'
  import TaskPanel from './TaskPanel.svelte'
  import Stage from './Stage.svelte'
  import StimuliGrid from './StimuliGrid.svelte'
  import RenameFigure from '../kit/RenameFigure.svelte'
  import VideoBar from './VideoBar.svelte'
  import ScreenSwitch from '../ScreenSwitch.svelte'
  import ScreenLanes from '../ScreenLanes.svelte'
  import Button from '$lib/shared/components/Button.svelte'
  import { canOutline, isOn, type Task } from './steps'
  import { takesKey, type KeyPlace } from './keys'
  import { REFUSE, peopleWords } from '$lib/data/library/words'
  import { count } from '$lib/data/library/format'
  import { useTooltipAction } from '$lib/tooltip'

  const tooltipAction = useTooltipAction()

  /**
   * The AOI library in the kit's library shell: an AOI's page as the kit's
   * item page, its own screens (an AOI's outline page, a
   * bucket), the stepped tasks,
   * the buckets and New AOI under the list, and the picture on the right
   * with the transport and lanes under a video. A press on an outline
   * shows that AOI, nothing else. It reads and changes data only through
   * `ui.data`.
   *
   * Esc is the library's (AoiLibraryUi.escape, called by the dialog first):
   * it climbs one level per press and never discards work; only from the
   * list does it let the dialog close. Single-key shortcuts act only on the
   * picture or the body background (2.10); in the video bar K, H, Delete and
   * Space also work from its controls, never from the time field.
   */
  interface Props {
    /** The open stimulus, or null for All stimuli. The library follows it without starting over. */
    scope?: StimulusId | null
    /** The library's state, made by the host with its data and the app's notices. */
    ui: AoiLibraryUi
    onattach?: (stimulus: StimulusId) => void
    /** Opens another stimulus in the host's picker. */
    onstimulus?: (stimulus: StimulusId | null) => void
  }

  let { scope = null, ui: given, onattach, onstimulus }: Props = $props()

  const ui = setLibraryUi(untrack(() => given))
  // The ui outlives this view (Prepare keeps it): closed, it opens nothing through a gone dialog.
  $effect(() => {
    ui.onattach = onattach ?? null
    ui.onstimulus = onstimulus ?? null
    return () => {
      ui.onattach = null
      ui.onstimulus = null
    }
  })
  // One stimulus scope: the host's picker. The screen stays across a switch.
  $effect(() => {
    const next = scope
    untrack(() => ui.follow(next))
  })

  let videoBar = $state<ReturnType<typeof VideoBar> | null>(null)
  let stage = $state<ReturnType<typeof Stage> | null>(null)

  const selectedOutline = $derived(ui.openAoi !== null && ui.outlinePage && canOutline(ui.stimulus) ? ui.selected : null)

  /** Where a key was pressed: shortcuts act on the picture and the body background, never on a control (2.10), save the video keys in the video bar. */
  function place(target: EventTarget | null): KeyPlace {
    if (!(target instanceof HTMLElement) || target instanceof HTMLCanvasElement) return 'picture'
    if (target.closest('input, select, textarea, [contenteditable="true"]') !== null) return 'text'
    const control = target.closest('button, a, [role="radio"], [role="menuitem"], [role="slider"]')
    if (control === null) return 'picture'
    if (!videoBar?.contains(control)) return 'control'
    return control instanceof HTMLButtonElement ? 'bar-button' : 'bar-control'
  }

  /** The picture's own keys: placing a box, dropping or stepping corners, nudging the selected outline. True when the key was the picture's. */
  function pictureKey(event: KeyboardEvent): boolean {
    const handled =
      (event.key === 'Enter' && stage?.placeBox()) ||
      (event.code === 'Backspace' && stage?.dropPoint()) ||
      // Corners mode: Tab steps through the corners (past the last, Tab leaves the picture), Delete takes the selected one away.
      (event.key === 'Tab' && !event.altKey && stage?.stepCorner(event.shiftKey ? -1 : 1)) ||
      ((event.key === 'Delete' || event.key === 'Backspace') && stage?.deleteCorner())
    if (handled) {
      event.preventDefault()
      return true
    }
    // Arrows nudge the selected outline: the open AOI's, or the one a drawing task drew. A selected corner moves alone, on a video too.
    const nudges = ui.selected !== null && ((ui.openAoi !== null && !ui.task) || Boolean(ui.sketchTask?.drawn))
    if (event.key.startsWith('Arrow') && !event.altKey && nudges && (!ui.isVideo || stage?.cornerSelected())) {
      const step = event.shiftKey ? 10 : 1
      const dx = event.key === 'ArrowLeft' ? -step : event.key === 'ArrowRight' ? step : 0
      const dy = event.key === 'ArrowUp' ? -step : event.key === 'ArrowDown' ? step : 0
      if (stage?.nudge(dx, dy)) {
        event.preventDefault()
        arrows.add(event.code)
      }
      return true
    }
    return false
  }

  /** The arrow keys down in a run of nudges: the run commits when the last one is released, or at any other key. */
  const arrows = new Set<string>()

  function endNudge() {
    arrows.clear()
    stage?.endNudge()
  }

  function keyUp(event: KeyboardEvent) {
    if (!arrows.delete(event.code) || arrows.size > 0) return
    stage?.endNudge()
  }

  function key(event: KeyboardEvent) {
    if (arrows.size > 0 && !event.key.startsWith('Arrow')) endNudge()
    const at = place(event.target)
    if (!takesKey(at, event.key) || event.metaKey || event.ctrlKey) return
    if (at === 'picture' && pictureKey(event)) return
    if (!ui.isVideo || event.altKey) return
    // K and H act on an outline (an open AOI's, or the one a drawing task drew): the list has none to act on.
    if ((event.code === 'KeyK' || event.code === 'KeyH') && ui.openAoi === null && !ui.sketchTask?.drawn) {
      event.preventDefault()
      ui.refuse(REFUSE.pickOutline)
      return
    }
    const k = event.key.toLowerCase()
    if (k === 'delete' || k === 'backspace') {
      if (videoBar?.removeSelectedKey()) event.preventDefault()
      return
    }
    if (k === 'c') {
      if (videoBar?.jumpClick()) event.preventDefault()
      return
    }
    if (k === ' ') videoBar ? videoBar.togglePlay() : ui.player.toggle()
    else if (k === 'arrowleft' || k === 'arrowright') {
      const by = k === 'arrowleft' ? -1 : 1
      if (event.shiftKey) videoBar?.jumpKey(by)
      else videoBar?.stepFrames(by)
    } else if (k === 'home') videoBar?.seekEdge('start')
    else if (k === 'end') videoBar?.seekEdge('end')
    else if (k === 'k') videoBar?.addKey()
    else if (k === 'h') videoBar?.toggleShown()
    else return
    event.preventDefault()
  }
</script>

<svelte:window onkeyup={keyUp} onblur={endNudge} />

<!-- An AOI's row: how many people looked at it in scope, out of every participant ("14 of 15 people"), or "Not here". -->
{#snippet row(aoi: LibraryAoi)}
  {@const absent = ui.stimulus !== null && !isOn(aoi, ui.stimulus.id)}
  {@const looked = ui.numbers.aois.get(aoi.name)?.participants ?? 0}
  <RowText name={aoi.name} swatch={aoi.color} {absent} word={absent ? 'Not here' : peopleWords(looked, ui.numbers.roster)} nobody={!absent && looked === 0} />
{/snippet}

{#snippet foot()}<ListFoot />{/snippet}

{#snippet stepTask(task: Task)}<TaskPanel {task} />{/snippet}

{#snippet page(aoi: LibraryAoi)}
  {#if selectedOutline !== null}
    <OutlinePage {aoi} index={selectedOutline} />
  {:else}
    <AoiPage {aoi} />
  {/if}
{/snippet}

{#snippet screenView(screen: Screen)}<BucketPage bucket={screen.bucket} />{/snippet}

{#snippet stageAndBar()}
  <div class="stage-wrap">
    <Stage bind:this={stage} />
  </div>
  {#if ui.isVideo}
    <VideoBar bind:this={videoBar} />
  {/if}
{/snippet}

{#snippet checkTool()}
  {#if ui.toCheck.length > 0 && ui.task === null}
    {@const single = ui.toCheck.length === 1}
    {#if single}
      <span class="unchecked">{ui.toCheck[0]} copied, not checked</span>
    {:else}
      <span class="unchecked" use:tooltipAction={{ content: ui.toCheck.join(', ') }}>{count(ui.toCheck.length)} AOIs copied, not checked</span>
    {/if}
    <Button variant="secondary" onclick={() => ui.looksRight()}>{single ? 'Looks right' : 'All look right'}</Button>
  {/if}
{/snippet}

{#snippet picture()}
  <div class="picture">
    {#if ui.scope === null && ui.renaming}
      <!-- Rename several reads names, the same in every library; on one stimulus the stage stays, to see what is renamed. -->
      <RenameFigure rename={ui.renaming} words={ui.data.words} />
    {:else if ui.scope === null}
      <StimuliGrid />
    {:else if ui.screens.length > 0}
      <!-- Each participant's own video: All participants shows every lane for the open AOI; one participant, their video. -->
      <ScreenSwitch participants={ui.screens} screen={ui.onScreen} onscreen={p => ui.view(p)} tools={checkTool}>
        {#if ui.onScreen === null}
          <ScreenLanes lanes={ui.lanes} color={ui.openAoi?.color ?? null} onopen={p => ui.view(p)} />
        {:else}
          {@render stageAndBar()}
        {/if}
      </ScreenSwitch>
    {:else}
      {@render stageAndBar()}
    {/if}
  </div>
{/snippet}

<Library
  {ui}
  scope={ui.scope}
  label="AOIs"
  {row}
  links={aoi => [ui.deleteLink(aoi)]}
  {page}
  subpage={selectedOutline !== null ? `outline:${selectedOutline}` : null}
  {screenView}
  {foot}
  onhover={id => (ui.hovered = id === null ? null : (ui.item(id)?.name ?? null))}
  pane={picture}
  paneLabel="Stimulus"
  dataName="stimulus"
  ownTask={stepTask}
  onkey={key}
/>

<style>
  .picture {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
  }
  .stage-wrap {
    position: relative;
    flex: 1;
    min-height: 0;
  }

  .unchecked {
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
</style>
