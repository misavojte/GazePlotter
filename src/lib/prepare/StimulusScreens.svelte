<script lang="ts">
  import { getGazePlotterSession } from '$lib/session'
  import type { AxisMediaCommand } from '$lib/data/library/partLibraryData'
  import StimulusStage from './StimulusStage.svelte'
  import ScreenLanes from './ScreenLanes.svelte'
  import ScreenSwitch from './ScreenSwitch.svelte'
  import { screenLanes } from '$lib/data/library/ownScreens'

  /**
   * A stimulus's screens on its page. A stimulus with one picture or video
   * for everyone shows it on the stage. One that shows each participant's
   * own video switches between All participants (every participant's lane)
   * and one participant's screen: their video with their fixations.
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

{#snippet one(participant: number | null)}
  <StimulusStage bind:this={stage} {stimulus} {participant} {onmedia} onattach={() => onattach(participant)} {onaddfiles} {reading} />
{/snippet}

{#if lanes.length > 0}
  <ScreenSwitch participants={order} {screen} {onscreen}>
    {#if screen === null}
      <ScreenLanes {lanes} onopen={onscreen} />
    {:else}
      {@render one(screen)}
    {/if}
  </ScreenSwitch>
{:else}
  {@render one(null)}
{/if}
