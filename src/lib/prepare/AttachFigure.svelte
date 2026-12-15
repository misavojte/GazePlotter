<script lang="ts">
  import { onDestroy, untrack } from 'svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { stimulusMedium } from '$lib/data/engine'
  import { ownVideos } from '$lib/data/library/ownScreens'
  import { andList, count, plural } from '$lib/data/library/format'
  import { sharedGoes, targetLabel, whyText } from '$lib/session/screenFileCheck'
  import type { ScreenTarget } from '$lib/data/ingest/screenFiles'
  import Figure from './kit/Figure.svelte'
  import type { AttachTask } from './attachTask.svelte'

  /**
   * The right side of the Attach task: which file goes to which stimulus,
   * one row each in the order they came. A row shows the picture itself
   * (a video as a dark box, an AOI file as an outline) and where it goes:
   * the stimulus, a participant's own screen on it, or in amber why it
   * goes nowhere. Under the table, what a participant's own file takes from
   * the screen for everyone, and the stimuli still without a picture or
   * video once these are attached.
   */
  interface Props {
    task: AttachTask
    /** The library's items, in list order. */
    stimuli: readonly { id: number; name: string }[]
    /** The data's version: what the stimuli show is read again on a change. */
    version: number
  }

  let { task, stimuli, version }: Props = $props()
  const { engine } = getGazePlotterSession()
  const plan = untrack(() => task.plan)

  /** The pictures shown in the rows, made once for the task's files and let go with it. */
  const urls = plan.read.map(r => (r.kind === 'picture' ? URL.createObjectURL(r.blob) : null))
  onDestroy(() => urls.forEach(url => url && URL.revokeObjectURL(url)))

  /** "Map 2020", or "P14 on Map 2020" for a participant's own screen. */
  function whereWords(t: ScreenTarget): string {
    const meta = engine.metadata
    if (!meta) return ''
    return t.participant === null ? (meta.stimuli.itemName[t.stimulus] ?? '') : targetLabel(meta, t)
  }

  const rows = $derived.by(() => {
    const meta = engine.metadata
    const read = plan.read.map((r, i) => {
      const target = task.targets[i]
      const look = plan.matches[i].look
      const to = target ? `${r.kind === 'aoi' ? 'AOIs of ' : ''}${whereWords(target)}` : look && meta ? whyText(meta, look) : 'Left out'
      return { name: r.name, kind: r.kind, url: urls[i], to, goes: target !== null }
    })
    const none = plan.unreadable.map(name => ({ name, kind: 'none' as const, url: null, to: 'Not a picture, video or AOI file', goes: false }))
    return [...read, ...none]
  })

  const files = $derived(rows.length)
  const byName = $derived(plan.matches.filter(m => m.target !== null).length)
  const byChoice = $derived(task.targets.filter(t => t !== null).length - byName)
  const media = $derived(plan.read.some((r, i) => r.kind !== 'aoi' && task.targets[i] !== null))
  const lead = $derived(
    [
      `${count(byName)} of ${plural(files, 'file', 'files')} found their stimulus by name${byChoice > 0 ? `, ${count(byChoice)} by your choice` : ''}.`,
      media ? "A picture or video new to its screen sits at its own size from the screen's top left corner, one that replaces another takes its place; open a stimulus to move it." : '',
    ]
      .filter(t => t !== '')
      .join(' ')
  )

  /** Each stimulus that a participant's own file turns into each participant's own, with what its screen for everyone loses. */
  const ownNotes = $derived.by(() => {
    void version
    const meta = engine.metadata
    if (!meta) return []
    const turned = new Set(task.targets.flatMap(t => (t && t.participant !== null ? [t.stimulus] : [])))
    return [...turned].flatMap(s => {
      const note = sharedGoes(meta, s)
      return note ? [{ name: meta.stimuli.itemName[s] ?? '', note }] : []
    })
  })

  /** The stimuli that still show nothing once the files attach: no picture or video for everyone, none coming, not each participant's own. */
  const without = $derived.by(() => {
    void version
    const coming = new Set(
      plan.read.flatMap((r, i) => {
        const t = task.targets[i]
        return r.kind !== 'aoi' && t ? [t.stimulus] : []
      })
    )
    return stimuli.filter(s => {
      if (coming.has(s.id) || ownVideos(engine, s.id)) return false
      const m = stimulusMedium(engine, s.id)
      return !m || m.kind === null
    })
  })

  /** "S3, Rest screen and 12 more" (at most eight names). */
  function names(list: readonly string[]): string {
    return list.length <= 8 ? andList(list) : `${list.slice(0, 8).join(', ')} and ${count(list.length - 8)} more`
  }
</script>

<Figure title="Which file goes to which stimulus" {lead}>
  <table class="files">
    <thead>
      <tr><th scope="col">File</th><th class="gap" aria-hidden="true"></th><th scope="col">Stimulus</th></tr>
    </thead>
    <tbody>
      {#each rows as row, i (i)}
        <tr>
          <td>
            <span class="file">
              <span class="swatch" class:dark={row.kind === 'video'} aria-hidden="true">
                {#if row.url}
                  <img src={row.url} alt="" />
                {:else if row.kind === 'aoi'}
                  <svg viewBox="0 0 40 26" width="40" height="26"><rect x="9.5" y="6.5" width="21" height="13" /></svg>
                {/if}
              </span>
              <span class="text">{row.name}</span>
            </span>
          </td>
          <td class="gap" aria-hidden="true">{#if row.goes}<span class="link"></span>{/if}</td>
          <td><span class="text" class:warn={!row.goes}>{row.to}</span></td>
        </tr>
      {/each}
    </tbody>
  </table>
  <div class="facts">
    {#each ownNotes as own (own.name)}
      <p class="fact"><span class="label warn">{own.name} becomes each participant's own</span> <span class="quiet">{own.note}</span></p>
    {/each}
    <p class="fact">
      <span class="label">Still without a picture or video: {count(without.length)}</span>
      {#if without.length > 0}<span class="quiet">{names(without.map(s => s.name))}</span>{/if}
    </p>
  </div>
</Figure>

<style>
  .files {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    font-size: var(--text-md);
  }
  th {
    padding: 0 0 8px;
    text-align: left;
    font-size: var(--text-sm);
    font-weight: 400;
    color: var(--c-darkgrey);
  }
  th:first-child {
    width: 300px;
  }
  .gap {
    width: 60px;
  }
  td {
    height: 40px;
    padding: 0;
    border-top: 1px solid var(--c-border);
    vertical-align: middle;
  }
  .file {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .swatch {
    flex: none;
    display: grid;
    place-items: center;
    width: 40px;
    height: 26px;
    overflow: hidden;
    border-radius: 2px;
    background: var(--c-lightgrey);
  }
  .swatch.dark {
    background: var(--c-darkgrey);
  }
  .swatch img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
  .swatch rect {
    fill: none;
    stroke: var(--c-darkgrey);
  }
  .text {
    display: block;
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .link {
    display: block;
    height: 1px;
    margin: 0 8px;
    background: var(--c-darkgrey);
    opacity: 0.6;
  }
  .warn {
    color: var(--c-warning);
  }
  .facts {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 22px;
  }
  .fact {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-md);
    line-height: 20px;
  }
  .label {
    font-weight: 600;
  }
  .quiet {
    color: var(--c-darkgrey);
  }
</style>
