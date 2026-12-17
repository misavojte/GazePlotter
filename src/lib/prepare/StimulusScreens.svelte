<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import type { AxisMediaCommand } from '$lib/data/library/stimulusLibraryData'
  import Figure from './kit/Figure.svelte'
  import StimulusStage from './StimulusStage.svelte'
  import ScreenLanes from './ScreenLanes.svelte'
  import ScreenSwitch from './ScreenSwitch.svelte'
  import { screenLanes } from '$lib/data/library/ownScreens'

  /**
   * A stimulus's screens on its page, each as one figure. A stimulus with
   * one picture or video for everyone shows it on the stage. One that shows
   * each participant's own video switches between All participants (every
   * participant's lane) and one participant's screen: their video with
   * their fixations. The switch heads both figures at the same place.
   */
  interface Props {
    stimulus: number
    /** The participant whose screen is open; null: All participants. */
    screen: number | null
    onscreen: (participant: number | null) => void
    onmedia: (command: AxisMediaCommand) => void
    /** Opens the file picker for one screen's file: the stimulus's for everyone (null), or a participant's own. */
    onattach: (participant: number | null) => void
    /** Opens the file picker for many files on this stimulus. */
    onaddfiles: () => void
    reading: boolean
  }

  let { stimulus, screen, onscreen, onmedia, onattach, onaddfiles, reading }: Props = $props()
  const { engine } = getGazePlotterSession()

  const lanes = $derived(screenLanes(engine, stimulus))
  /** The participants in study order, for stepping. */
  const order = $derived(
    [...lanes]
      .sort((a, b) => (engine.metadata?.participants.slotOf[a.participant] ?? 0) - (engine.metadata?.participants.slotOf[b.participant] ?? 0))
      .map(l => ({ participant: l.participant, name: l.name }))
  )

  let stage = $state<ReturnType<typeof StimulusStage> | null>(null)
  /** Fits the stage to the screen: after its file changed. */
  export function fit() {
    stage?.fit()
  }
</script>

{#snippet switcher()}
  <ScreenSwitch --screens-pad="0" participants={order} {screen} {onscreen} />
{/snippet}

{#if lanes.length === 0}
  <StimulusStage bind:this={stage} {stimulus} participant={null} {onmedia} onattach={() => onattach(null)} {onaddfiles} {reading} />
{:else if screen === null}
  <Figure
    title="Each person's own video"
    lead="Everyone saw their own screen recording here. A lane is one person: the thin line is their recording, the thick one their video, so a video that starts late or ends early shows. Open a person to check their video against their fixations."
  >
    {@render switcher()}
    <div class="lanes"><ScreenLanes --lanes-pad="12px 0" {lanes} onopen={onscreen} /></div>
  </Figure>
{:else}
  <StimulusStage bind:this={stage} {stimulus} participant={screen} {onmedia} onattach={() => onattach(screen)} {onaddfiles} {reading} {switcher} />
{/if}

<style>
  .lanes {
    margin-top: 8px;
  }
</style>
