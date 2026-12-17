<script lang="ts">
  import { untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { getParticipant, getStimuli } from '$lib/data/engine'
  import Figure from './kit/Figure.svelte'
  import RecordingRows, { type RecordingRow } from './kit/RecordingRows.svelte'
  import { fixationSpans, participantRecordings } from '$lib/data/library/participantSummary'

  /**
   * A participant's recordings, one row per stimulus in the dataset's
   * order: each recording as a grey
   * band on one time axis, as long as it ran, with every fixation on it at
   * its true length, so the gaps between them (saccades, blinks, lost
   * tracking) show; the fixations counted beside it, none in bold. Given
   * several participants it is what joining them makes: each stimulus with
   * the one recording it would hold, and in amber where more than one of
   * them recorded it (the join is refused for that).
   */
  interface Props {
    participants: readonly number[]
    title: string
  }

  let { participants, title }: Props = $props()
  const { engine } = getGazePlotterSession()

  const view = $derived.by(() => {
    if (!engine.metadata) return null
    const cells = untrack(() => engine.cells)
    if (!cells) return null
    const stimuli = getStimuli(engine)
    const ids = stimuli.map(s => s.id)
    const each = participants.map(p => participantRecordings(cells, p, ids))
    const nameOf = (p: number) => getParticipant(engine, p).name
    const rows = stimuli.map((s, i): RecordingRow => {
      const who = participants.flatMap((p, k) => (each[k][i] ? [{ p, recording: each[k][i] }] : []))
      if (who.length > 1) return { id: s.id, name: s.name, recording: null, note: `recorded by ${who.length === 2 ? 'both' : `${who.length} of them`}: ${who.map(w => nameOf(w.p)).join(', ')}`, spans: null, count: null }
      const one = who[0]
      if (!one?.recording) return { id: s.id, name: s.name, recording: null, spans: null, count: null }
      const spans = fixationSpans(cells, s.id, one.p)
      const count = spans.length / 2
      return { id: s.id, name: s.name, recording: one.recording, spans, count, strong: count === 0 }
    })
    return { rows, extent: Math.max(0, ...rows.map(r => r.recording?.end ?? 0)) }
  })
</script>

{#if view}
  <Figure {title} lead="Each band is one recording, as long as it ran. Each dark piece in it is one fixation.">
    <RecordingRows countLabel="Fixations" extent={view.extent} rows={view.rows} />
  </Figure>
{/if}
