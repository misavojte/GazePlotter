<script lang="ts">
  import Scan from 'lucide-svelte/icons/scan'
  import LocateOff from 'lucide-svelte/icons/locate-off'
  import Button from '$lib/shared/components/Button.svelte'
  import Foot from '../kit/Foot.svelte'
  import Rows from '../kit/Rows.svelte'
  import RowText from '../kit/RowText.svelte'
  import { getLibraryUi } from './ui.svelte'
  import { newAoiBlock } from './steps'
  import { BUCKET_TITLES, noNewAoiWords, peopleWords } from '$lib/data/library/words'
  import type { Bucket } from './libraryData'

  /**
   * Under the AOI list (3.5): a dock holds the buckets (No AOI with its
   * swatch, Outside the stimulus and No gaze position with their icons; a
   * bucket that cannot be computed is not listed), in the rows' unit, and
   * New AOI, offered only where an outline can be drawn (else the footer
   * note says why).
   */
  const ui = getLibraryUi()

  const here = $derived(ui.stimulus)

  /** New AOI needs this stimulus to carry an outline (a picture and gaze X and Y); under All stimuli it is absent. */
  const block = $derived(newAoiBlock(ui.stimulus))
  const footNote = $derived(block === null ? null : noNewAoiWords(block === 'pick-stimulus' ? 'all' : block, here?.name ?? ''))

  /** The buckets: listed only where they can be computed (3.5), a computed 0 shows as 0. */
  const buckets = $derived.by((): { id: number; bucket: Bucket; name: string; n: number }[] => {
    const n = ui.numbers
    const out: { id: number; bucket: Bucket; name: string; n: number }[] = []
    // The same unit as the AOI rows: people who have fixations there.
    const st = here
    const noAoiComputable = st === null || st.hasGazePositions || ui.items.some(a => a.countBy === 'given' && a.stimuli.includes(st.id))
    if (noAoiComputable) out.push({ id: 0, bucket: 'no-aoi', name: ui.noAoi.name, n: n.noAoi.participants })
    if (n.outside) out.push({ id: 1, bucket: 'outside', name: BUCKET_TITLES.outside, n: n.outside.participants })
    if (n.noGaze) out.push({ id: 2, bucket: 'no-gaze', name: BUCKET_TITLES['no-gaze'], n: n.noGaze.participants })
    return out
  })

  function open(id: number) {
    const b = buckets.find(b => b.id === id)
    if (b) ui.showScreen({ kind: 'bucket', bucket: b.bucket })
  }
</script>

{#snippet bucketRow(b: { bucket: Bucket; name: string; n: number })}
  {const noAoi = $derived(b.bucket === 'no-aoi')}
  {#snippet icon()}
    {#if b.bucket === 'outside'}<Scan size={16} strokeWidth={1.5} />{:else}<LocateOff size={16} strokeWidth={1.5} />{/if}
  {/snippet}
  <RowText name={b.name} swatch={noAoi ? ui.noAoi.color : null} glyph={noAoi ? undefined : icon} word={peopleWords(b.n, ui.numbers.roster)} nobody={b.n === 0} />
{/snippet}

<div class="dock">
  <Rows rows={buckets} label="Other fixations" row={bucketRow} onopen={open} />
</div>
<Foot note={footNote}>
  {#if block === null}
    <Button variant="primary" onclick={() => ui.newAoi(ui.scope)}>New AOI…</Button>
  {/if}
</Foot>

<style>
  /* The rest of the fixations, always in view above the footer buttons. */
  .dock {
    flex: none;
    padding: 0 0 8px;
    border-top: 1px solid var(--c-border);
    background: var(--c-panel);
  }
  .dock + :global(.foot) {
    border-top: 0;
    padding-top: 4px;
  }
</style>
