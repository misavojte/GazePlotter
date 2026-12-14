<script lang="ts">
  import { untrack } from 'svelte'
  import { timedKeys } from '$lib/data/aois/outlines'
  import { nameKey } from '$lib/data/parts/table'
  import InputRadio from '$lib/shared/components/InputRadio.svelte'
  import InputText from '$lib/shared/components/InputText.svelte'
  import PaneFactRow from '$lib/workspace/pane/PaneFactRow.svelte'
  import PaneTable, { type PaneTableGroup, type PaneTableRow } from '$lib/workspace/pane/PaneTable.svelte'
  import NameField from '../kit/NameField.svelte'
  import TaskScreen from '../kit/TaskScreen.svelte'
  import type { Step } from '$lib/shared/components/steps/step'
  import type { Track } from '$lib/data/hits/types'
  import PickSeveral from '$lib/shared/components/steps/PickSeveral.svelte'
  import { getLibraryUi } from './ui.svelte'
  import OutlineShapeRows from './OutlineShapeRows.svelte'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import { copyTargets, isSketch, leavesWith, newAoiBlock, type SketchTask, type Task, type Tool } from './steps'
  import { count, matches, plural, stimuliWord } from '$lib/data/library/format'
  import {
    alsoIn,
    colorName,
    EDGE,
    fileWords,
    MISSING,
    OVERLAP_WORDS,
    outlineName,
    ringsWords,
    selectionWords,
    noNewAoiWords,
    notCountedWords,
    type FactValue,
  } from '$lib/data/library/words'
  import type { FlowSide } from './libraryData'

  /**
   * A running AOI task in place of the panel's content, on the kit's task
   * screen like every library's (3.12, 3.25): the mode header with the
   * Title, the Now rows (fixed when the task opens; none for
   * New AOI), the numbered steps ending in Check, and the footer with Cancel
   * beside the commit (Next sits in the open step). These are the tasks that need steps beside
   * the picture: New AOI, Add outline (also Redraw), Copy outline, Own AOI
   * on a stimulus and Move (a name in the file, or one outline). A drawing task asks for the
   * outline on the picture in its Draw step (the shape picked there, the
   * one picked last answering it), after New AOI's name: drawing commits the
   * outline at once, every later edit is an undo step of its own, Undo stops
   * at the task's start, and its last step only checks and ends it (Done);
   * Cancel takes back every step it made. Join and Rename several are the kit's direct tasks (NamedTask);
   * Delete AOI and Delete outline apply at once, with Undo.
   * The Check is an account in a fixed order: change rows (an outline drawn
   * or moved into an AOI that will not count it says so; a drawn one with
   * the door to the rule), the file
   * sentence, the flow table (its rows sum to the Now count, or the overlap
   * sentence says why not), the rings sentence, one edge sentence, the
   * selections. Every number comes from the data's preview of the very
   * command the commit runs. Cancel, a crumb and Esc without an answer
   * leave the same way, nothing changed; Esc with an answer focuses Cancel.
   */
  interface Props {
    task: Task
  }

  let { task }: Props = $props()
  const ui = getLibraryUi()
  const here = $derived(ui.stimulus)
  /** The one AOI the task is about (New AOI has none until drawing creates it). */
  const aoi = $derived(task.aoi === null ? null : ui.aoiNamed(task.aoi))
  const software = $derived(ui.software)
  const stimulusName = ui.stimulusName

  /** The open step's id: where the task's steps stand, kept on the task. */
  const open = $derived(task.place.open)

  // ── Inputs held by the task (its answers survive a close) ─────────────────

  const name = $derived(task.kind === 'separate' || task.kind === 'move' ? task.name : '')
  const ticked = $derived(task.kind === 'copy' ? task.ticked : [])
  /** Typed into the name field: the task keeps it. */
  function setName(value: string) {
    if (task.kind === 'separate' || task.kind === 'move') ui.task = { ...task, name: value }
  }
  let find = $state('')
  const typed = $derived(ui.taskNames.typed)

  // ── The command the commit runs, and its preview ──────────────────────────

  /** What Move moves: a name in the file, or one outline (moved whole, keyframes and hidden spans too). */
  const movingName = $derived(task.kind === 'move' && task.moving.kind === 'name' ? task.moving.name : null)
  const movingOutline = $derived(task.kind === 'move' && task.moving.kind === 'outline' ? task.moving : null)
  /** Move's new AOI: an outline's is named in the task; a name's is the name itself when free, else with a number (3.25). */
  const ownName = $derived(ui.taskNames.own)
  const takenName = $derived(ui.taskNames.taken)
  /** What Move moves, as its title and radio say it ("logo", "Outline 2"). */
  const movingWords = $derived(movingName ?? (movingOutline ? outlineName(movingOutline.index) : ''))
  const ownLabel = $derived(movingOutline ? 'A new AOI' : `Its own AOI, ${ownName}`)

  /** The command the commit runs and the data's preview of it: the library's, so the picture rings what the Check counts. */
  const command = $derived(ui.taskCommand)
  const preview = $derived(ui.taskPreview)
  const measured = $derived(preview?.ok ? preview.effect : null)

  // ── Words: one verb per task (3.25) ───────────────────────────────────────

  const VERB: Record<Task['kind'], string> = {
    'new-aoi': 'Create',
    outline: 'Add',
    separate: 'Create',
    copy: 'Copy',
    move: 'Move',
  }

  /** The task's verb: a redraw replaces its outline, so it never says Add. */
  const verb = $derived(task.kind === 'outline' && task.redraw !== null ? 'Replace' : VERB[task.kind])

  /** The imported name Own AOI is made from on its stimulus, else the AOI's name. */
  const separateFrom = $derived.by(() => {
    void ui.version
    if (task.kind !== 'separate') return ''
    return ui.data.fileNames(task.aoi).get(task.stimulus)?.[0] ?? task.aoi
  })

  const title = $derived.by(() => {
    switch (task.kind) {
      case 'new-aoi':
        return task.stimulus === null ? 'Create AOI' : `Create AOI on ${stimulusName(task.stimulus)}`
      case 'separate':
        return `Create AOI from ${separateFrom}`
      case 'outline':
        return task.redraw === null ? `Add outline to ${aoi?.name ?? task.aoi}` : `Redraw ${outlineName(task.redraw)}`
      case 'copy':
        return `Copy ${outlineName(task.part)}`
      case 'move':
        return `Move ${movingWords}`
    }
  })

  /** What the task holds that only Cancel discards (2.10). */
  const answer = $derived.by((): 'outline' | 'points' | 'name' | 'ticks' | null => {
    switch (task.kind) {
      case 'new-aoi':
        return task.drawn !== null ? 'outline' : task.corners.length > 0 ? 'points' : typed !== '' ? 'name' : null
      case 'outline':
        return task.drawn !== null ? 'outline' : task.corners.length > 0 ? 'points' : null
      case 'separate':
        return typed !== '' && typed !== task.suggested ? 'name' : null
      case 'copy':
        return ticked.length > 0 ? 'ticks' : null
      case 'move':
        return movingOutline && task.choice?.kind === 'own' && typed !== '' ? 'name' : null
      default:
        return null
    }
  })

  // ── Copy ──────────────────────────────────────────────────────────────────

  const targets = $derived.by(() => {
    void ui.version
    return task.kind === 'copy' && task.participant === null && aoi ? copyTargets(aoi, task.from, task.part, ui.stimuli, (s, a) => ui.data.outlines(s, a)) : null
  })
  /** Copying between participants' own videos: the ticks are participants. */
  const toPeople = $derived(task.kind === 'copy' && task.participant !== null)
  /** Every other participant with a video here; one that has this outline already is listed, greyed, as a stimulus is. */
  const peopleItems = $derived.by(() => {
    void ui.version
    if (task.kind !== 'copy' || task.participant === null || !aoi) return []
    const from = task.participant
    const others = ui.screens.filter(s => s.participant !== from)
    const gains = new Set(ui.data.peopleGains(task.from, aoi.name, from, task.part, others.map(s => s.participant)))
    return others.map(s => ({ key: s.participant, name: s.name, reason: gains.has(s.participant) ? null : 'Already there' }))
  })
  /** A stimulus that has this outline already is listed, greyed: a tick always means a change. */
  const copyItems = $derived(
    toPeople ? peopleItems : targets ? targets.fits.map(id => ({ key: id, name: stimulusName(id), reason: targets.there.has(id) ? 'Already there' : null })) : []
  )
  const personName = (p: number) => ui.screens.find(s => s.participant === p)?.name ?? ''

  /** "Shelf 1, Shelf 2 and 9 more". */
  const tickedWords = $derived.by(() => {
    const names = toPeople ? ui.screens.filter(s => ticked.includes(s.participant)).map(s => s.name) : ui.stimuli.filter(s => ticked.includes(s.id)).map(s => s.name)
    if (names.length <= 2) return names.join(' and ')
    return `${names.slice(0, 2).join(', ')} and ${count(names.length - 2)} more`
  })

  // ── Move: where the name or the outline goes ──────────────────────────────

  const pickList = $derived.by(() => {
    if (task.kind !== 'move') return []
    const self = task.aoi
    return ui.items.filter(a => (self === null || nameKey(a.name) !== nameKey(self)) && (!find || matches(a.name, find)))
  })
  const importedRow = $derived.by(() => {
    void ui.version
    return task.kind === 'move' && movingName !== null ? (ui.data.parts(task.aoi).find(r => r.name === movingName) ?? null) : null
  })

  // ── Now: fixed when the task opens (3.25; no Now row restates the Title) ──

  type Row = { label: string; value: FactValue; swatch?: string | null }
  const plain = (text: string): Row['value'] => ({ lines: [text], tone: 'neutral' })
  const nowRows: Row[] = untrack((): Row[] => {
    const a = aoi
    switch (task.kind) {
      case 'new-aoi':
        return []
      case 'outline':
        return a ? [{ label: 'AOI', value: plain(a.name), swatch: a.color }, { label: 'Stimulus', value: plain(stimulusName(task.stimulus)) }] : []
      case 'separate':
        return a
          ? [
              { label: 'AOI', value: plain(a.name), swatch: a.color },
              { label: 'Stimulus', value: plain(stimulusName(task.stimulus)) },
              { label: 'Fixations', value: plain(count(ui.data.numbers(task.stimulus).aois.get(a.name)?.fixations ?? 0)) },
            ]
          : []
      // The title names the name and the Check shows From, To and the fixations: a Now block would say it all twice.
      case 'move':
        return []
      case 'copy':
        return a
          ? [
              { label: 'AOI', value: plain(a.name), swatch: a.color },
              { label: 'Stimulus', value: plain(stimulusName(task.from)) },
              ...(task.participant === null ? [] : [{ label: 'Video of', value: plain(personName(task.participant)) }]),
            ]
          : []
    }
  })

  // ── Steps ─────────────────────────────────────────────────────────────────

  const nameMissing = $derived(typed === '' ? MISSING.name : takenName ? MISSING.freeName : null)

  /** The drawing task's committed outline as it is stored now, or null before it is drawn (or after Undo took it back). */
  const drawnPart = $derived.by((): Track | null => {
    void ui.version
    if (!isSketch(task) || task.drawn === null || task.stimulus === null) return null
    return ui.data.outlines(task.stimulus, task.drawn.aoi)[task.drawn.part] ?? null
  })

  const steps = $derived.by((): Step[] => {
    const check: Step = { id: 'check', title: `Check and ${verb.toLowerCase()}`, answer: null, missing: null, check: true }
    const redraws = task.kind === 'outline' && task.redraw !== null
    const draw = (t: SketchTask): Step => ({
      id: 'draw',
      title: redraws ? 'Draw the new outline' : 'Draw the outline',
      answer: drawnPart ? drawnWords(drawnPart) : null,
      missing: t.drawn !== null ? null : t.tool === null ? MISSING.shape : MISSING.draw,
      auto: true,
    })
    const done: Step = { id: 'check', title: 'Check', answer: null, missing: null, check: true }
    switch (task.kind) {
      case 'new-aoi': {
        const named = task.drawn?.aoi ?? null
        return [{ id: 'name', title: 'Name the AOI', answer: named ?? (typed || null), missing: named !== null ? null : nameMissing }, draw(task), done]
      }
      case 'outline':
        return [draw(task), done]
      case 'separate':
        return [{ id: 'name', title: 'Name the AOI', answer: typed || null, missing: nameMissing }, check]
      case 'copy':
        return task.participant === null
          ? [{ id: 'stimuli', title: 'Pick the stimuli', answer: tickedWords || null, missing: ticked.length > 0 ? null : MISSING.stimuli }, check]
          : [{ id: 'participants', title: 'Pick the participants', answer: tickedWords || null, missing: ticked.length > 0 ? null : MISSING.participants }, check]
      case 'move': {
        const own = task.choice?.kind === 'own'
        const where: Step = {
          id: 'where',
          title: 'Pick where it goes',
          answer: task.choice?.kind === 'into' ? task.choice.aoi : own ? ownLabel : null,
          missing: task.choice !== null ? null : MISSING.pick,
          auto: true,
        }
        // An outline's new AOI is named here, like New AOI's.
        return own && movingOutline ? [where, { id: 'name', title: 'Name the AOI', answer: typed || null, missing: nameMissing }, check] : [where, check]
      }
    }
  })

  const commitLabel = $derived.by(() => {
    switch (task.kind) {
      case 'copy':
        return ticked.length === 0 ? verb : toPeople ? `Copy to ${plural(ticked.length, 'participant', 'participants')}` : `Copy to ${stimuliWord(ticked.length)}`
      case 'new-aoi':
      case 'outline':
        return 'Done'
      default:
        return verb
    }
  })

  /** The commit: the command the Check previewed; a drawing task's Done only ends it, its steps kept. */
  function commit() {
    if (isSketch(task)) {
      ui.finishTask()
      return
    }
    const c = command
    if (!c || !preview?.ok) return
    ui.run(c)
  }

  /** The Draw step's answer: on a video, how it moves. */
  function drawnWords(part: Track): string {
    const keys = timedKeys(part)
    return keys > 1 ? `Drawn, ${count(keys)} keyframes` : 'Drawn'
  }

  /** The shapes of the Draw step, each with what the picture then takes. */
  const TOOLS: Record<Tool, { label: string; description: string }> = {
    box: { label: 'Box', description: 'Drag across the stimulus.' },
    ellipse: { label: 'Oval', description: 'Drag across the stimulus.' },
    polygon: { label: 'Polygon', description: 'Click each corner.' },
  }

  function choose(nextTask: Task) {
    ui.task = nextTask
  }

  // ── The Check, from the preview ───────────────────────────────────────────

  const colorOfName = (nameOf: string): string | null => {
    if (nameKey(nameOf) === nameKey(ui.noAoi.name)) return ui.noAoi.color
    return ui.aoiNamed(nameOf)?.color ?? null
  }
  /** The colour a new AOI of this task takes (3.19: the study-wide default). */
  const newColor = $derived.by(() => {
    void ui.version
    return ui.data.newColor()
  })

  /** The change rows (required, 3.12). */
  const changeRows = $derived.by((): Row[] => {
    const a = aoi
    switch (task.kind) {
      // A drawing task's Check says what is there now: it was committed when drawn.
      case 'new-aoi':
      case 'outline': {
        const drawn = task.drawn
        const owner = drawn === null ? null : ui.aoiNamed(drawn.aoi)
        if (drawn === null || !owner || !drawnPart) return []
        const fixations = ui.numbers.aois.get(owner.name)?.fixations ?? 0
        return [
          { label: 'AOI', value: plain(owner.name), swatch: owner.color },
          { label: 'Outline', value: plain(outlineName(drawn.part)) },
          ...(timedKeys(drawnPart) > 1 ? [{ label: 'Keyframes', value: plain(count(timedKeys(drawnPart))) }] : []),
          { label: 'Fixations', value: plain(count(fixations)) },
        ]
      }
      case 'separate':
        return a
          ? [
              { label: 'Moves', value: plain(separateFrom) },
              { label: 'From', value: plain(a.name), swatch: a.color },
              { label: 'To', value: plain(typed), swatch: newColor },
              { label: 'Stimulus', value: plain(stimulusName(task.stimulus)) },
              { label: 'Colour', value: plain(colorName(newColor)), swatch: newColor },
            ]
          : []
      case 'move': {
        if (!task.choice) return []
        const to = task.choice.kind === 'into' ? task.choice.aoi : ownName
        const moved = measured?.flow?.goes.total ?? importedRow?.fixations ?? 0
        const from = a ? { label: 'From', value: plain(a.name), swatch: a.color } : { label: 'From', value: plain(ui.noAoi.name), swatch: ui.noAoi.color }
        const into = { label: 'To', value: plain(task.choice.kind === 'own' ? `${to}, a new AOI` : to), swatch: colorOfName(to) ?? newColor }
        if (movingOutline) return [from, into, { label: 'Stimulus', value: plain(stimulusName(movingOutline.stimulus)) }, { label: 'Fixations', value: plain(count(moved)) }]
        return [from, into, { label: 'Fixations', value: plain(`${count(moved)} on ${plural(importedRow?.stimuli ?? 0, 'stimulus', 'stimuli')}`) }]
      }
      default:
        return []
    }
  })

  /**
   * The AOI an outline lands in (drawn, or moved into another AOI), when that
   * AOI counts its file marks: there the outline counts nothing.
   */
  const notCounted = $derived.by((): string | null => {
    const holder =
      isSketch(task) && task.drawn !== null && drawnPart ? task.drawn.aoi : movingOutline && task.kind === 'move' && task.choice?.kind === 'into' ? task.choice.aoi : null
    const owner = holder === null ? null : ui.aoiNamed(holder)
    return owner && owner.countBy === 'given' ? notCountedWords(owner.name, software) : null
  })

  /** The file sentence (when imported names are touched), before numbers. */
  const fileSentence = $derived.by((): string | null => {
    void ui.version
    const a = aoi
    switch (task.kind) {
      case 'separate': {
        const names = a ? (ui.data.fileNames(a.name).get(task.stimulus) ?? []) : []
        return names.length > 0 && typed ? fileWords(software, names, typed) : null
      }
      default:
        return null
    }
  })

  /** The flow table's side: where the focus object's fixations go, or come from. */
  const flowSide = $derived.by((): { side: FlowSide; head: string } | null => {
    const flow = measured?.flow
    if (!flow) return null
    switch (task.kind) {
      case 'copy':
        return flow.comes.total > 0 ? { side: flow.comes, head: 'Comes from' } : null
      case 'separate':
      case 'move':
        return flow.goes.total > 0 ? { side: flow.goes, head: 'Goes to' } : null
      default:
        return null
    }
  })

  /** The table says something only when the fixations split: all of them going to the one AOI the change rows name says it twice. */
  const flowSplits = $derived(flowSide !== null && !(flowSide.head === 'Goes to' && flowSide.side.rows.length === 1 && flowSide.side.rows[0].kind === 'aoi'))

  const flowGroups = $derived.by((): PaneTableGroup[] => {
    const f = flowSide
    if (!f) return []
    const rows: PaneTableRow[] = f.side.rows.map(r => {
      const label = r.kind === 'also' ? alsoIn(r.name) : r.name
      const swatch = r.kind === 'aoi' || r.kind === 'also' ? (colorOfName(r.name) ?? newColor) : r.kind === 'no-aoi' ? ui.noAoi.color : null
      return { cells: [label, count(r.fixations)], swatch }
    })
    return [{ rows }]
  })

  /** Rings on the picture here: how many, and the sentence that explains them. */
  const ringsSentence = $derived.by((): string | null => {
    const r = ui.rings
    const s = ui.scope
    if (!r || s === null || !here?.hasGazePositions) return null
    void ui.version
    const { count: n, row } = ui.data.fixations(s)
    let gained = 0
    let lost = 0
    for (let i = 0; i < n; i++) {
      if (r.gained.has(row[i])) gained++
      else if (r.lost.has(row[i])) lost++
    }
    if (gained + lost === 0) return null
    const a = aoi?.name ?? (task.kind === 'new-aoi' ? typed : null)
    switch (task.kind) {
      case 'move':
        return ringsWords(lost || gained, aoi?.name ?? null, task.choice?.kind === 'into' ? task.choice.aoi : ownName)
      case 'separate':
        return ringsWords(lost || gained, aoi?.name ?? null, typed)
      default:
        return gained > 0 ? ringsWords(gained, null, a) : ringsWords(lost, a, null)
    }
  })

  /** At most one edge sentence (3.12). */
  const edgeSentence = $derived.by((): string | null => {
    const a = aoi
    if (movingOutline && a && task.kind === 'move' && task.choice !== null) {
      void ui.version
      if (leavesWith(a, ui.data.outlines(movingOutline.stimulus, a.name).length)) return EDGE.leaves(a.name, stimulusName(movingOutline.stimulus))
    }
    if (movingName !== null && task.kind === 'move' && task.choice?.kind === 'into') {
      const into = ui.aoiNamed(task.choice.aoi)
      if (into && into.countBy === 'outline') return EDGE.targetCountsOutlines(into.name)
    }
    if (movingName !== null && task.kind === 'move' && task.choice?.kind === 'own' && nameKey(ownName) !== nameKey(movingName)) {
      const owner = ui.ownerOf(movingName, task.aoi)?.aoi.name ?? ui.aoiNamed(movingName)?.name ?? task.aoi ?? ui.noAoi.name
      return EDGE.nameTaken(movingName, owner, ownName)
    }
    if (task.kind === 'copy' && targets && targets.leftOut.length > 0) return EDGE.leftOut(targets.leftOut.map(s => s.name))
    const nc = measured?.flow?.notCounted ?? []
    if (nc.length > 0) return EDGE.notCounted(stimulusName(nc[0].stimulus), nc[0].fixations)
    return null
  })

  const selectionSentences = $derived(measured ? measured.selections.map(g => selectionWords(g.name, g.added, g.removed)) : [])

  /** Copy targets (3.6): every ticked stimulus by name, with how many outlines of the AOI it then has (each gains one). */
  const copyGroups = $derived.by((): PaneTableGroup[] => {
    void ui.version
    const a = aoi
    if (task.kind !== 'copy' || !a) return []
    const from = task.from
    const rows =
      task.participant === null
        ? ui.stimuli.filter(s => ticked.includes(s.id)).map(s => ({ cells: [s.name, count(ui.data.outlines(s.id, a.name).length + 1)] }))
        : ui.screens
            .filter(s => ticked.includes(s.participant))
            .map(s => ({ cells: [s.name, count(ui.data.screenOutlines(from, s.participant, a.name).length + 1)] }))
    return rows.length > 0 ? [{ rows }] : []
  })

  /** On Check: why the commit is refused, when it is. */
  const note = $derived(preview && !preview.ok ? preview.reason : null)
</script>

{#snippet rows(list: readonly Row[])}
  {#each list as r (r.label)}<PaneFactRow label={r.label} lines={r.value.lines} tone={r.value.tone} swatch={r.swatch ?? null} />{/each}
{/snippet}

{#snippet sentence(text: string | null)}
  {#if text}<p>{text}</p>{/if}
{/snippet}

{#snippet check()}
    {@render rows(changeRows)}
    <!-- The rule is changed on the AOI page, where a drawing task's Done lands: its door ends the task there, the rule open. A Move has not happened yet: the sentence only. -->
    {#if notCounted}
      <div class="rule">
        <p>{notCounted}</p>
        {#if isSketch(task)}<PaneEditLink onclick={() => ui.finishTask(true)}>Counted by</PaneEditLink>{/if}
      </div>
    {/if}
    <!-- A drawing task's outline is committed: its shape is edited here, next to it. -->
    {#if isSketch(task) && drawnPart && task.drawn}
      <OutlineShapeRows aoi={task.drawn.aoi} index={task.drawn.part} />
    {/if}
    {#if task.kind === 'copy' && copyGroups.length > 0}
      <PaneTable label="Copy targets" columns={[toPeople ? 'Participant' : 'Stimulus', 'Outlines after']} groups={copyGroups} />
    {/if}
    {@render sentence(fileSentence)}
    {#if flowSide && flowSplits && flowGroups.length > 0}
      <div class="part">
        <PaneTable
          label="Where the fixations go"
          columns={[flowSide.head, 'Fixations']}
          groups={flowGroups}
          total={flowSide.side.rows.length > 1 ? { cells: ['Together', count(flowSide.side.total)] } : null}
          note={flowSide.side.overlap ? OVERLAP_WORDS : null}
        />
      </div>
    {/if}
    {@render sentence(ringsSentence)}
    {@render sentence(edgeSentence)}
    {#each selectionSentences as line, i (i)}{@render sentence(line)}{/each}
{/snippet}

{#snippet findRow(label: string)}
  <div class="find" data-no-enter><InputText bind:value={find} {label} showLabel={false} placeholder="Find" compact /></div>
{/snippet}

{#snippet sketchBody(id: string)}
  {#if isSketch(task)}
    {#if !(drawnPart && task.drawn)}
      {@const block = newAoiBlock(task.stimulus === null ? null : (ui.stimuli.find(s => s.id === task.stimulus) ?? null))}
      {#if block !== null}
        <p>{noNewAoiWords(block === 'pick-stimulus' ? 'all' : block, task.stimulus === null ? '' : stimulusName(task.stimulus))}</p>
      {:else}
        <!-- A redraw replaces the whole outline: any shape, starting on the one it has. -->
        <InputRadio
          layout="list"
          ariaLabel="Shape"
          value={task.tool ?? ''}
          options={(['box', 'ellipse', 'polygon'] as const).map(tool => ({ value: tool, label: TOOLS[tool].label, description: TOOLS[tool].description }))}
          onchange={event => isSketch(task) && ui.pickTool(task, event.detail === 'ellipse' ? 'ellipse' : event.detail === 'polygon' ? 'polygon' : 'box')}
        />
        {#if task.tool === 'polygon' && task.corners.length >= 6}
          <PaneEditLink flush onclick={() => ui.closePolygon()}>Close the outline</PaneEditLink>
        {/if}
      {/if}
    {/if}
  {/if}
{/snippet}

{#snippet body(id: string)}
  {#if isSketch(task) && id === 'draw'}
    {@render sketchBody(id)}
  {:else if task.kind === 'new-aoi'}
    <!-- Once drawn, the AOI exists under this name: it is renamed on its page. -->
    <NameField value={task.drawn?.aoi ?? task.name} label="Name" mode="task" disabled={task.drawn !== null} oninput={v => ui.nameNew(v)} />
  {:else if task.kind === 'separate'}
    <NameField value={name} label="Name" mode="task" oninput={setName} />
  {:else if task.kind === 'copy' && aoi && (targets || toPeople)}
    <PickSeveral items={copyItems} picked={ticked} many={toPeople ? 'participants' : 'stimuli'} onchange={next => task.kind === 'copy' && choose({ ...task, ticked: next })} />
  {:else if task.kind === 'move' && id === 'name'}
    <NameField value={name} label="Name" mode="task" oninput={setName} />
  {:else if task.kind === 'move'}
    {#if ui.items.length > 12}{@render findRow('Find AOIs')}{/if}
    <InputRadio
      layout="list"
      ariaLabel="Where {movingWords} goes"
      value={task.choice?.kind === 'own' ? '\u0000own' : task.choice?.kind === 'into' ? task.choice.aoi : ''}
      options={[{ value: '\u0000own', label: ownLabel, swatch: newColor }, ...pickList.map(a => ({ value: a.name, label: a.name, swatch: a.color }))]}
      onchange={event => task.kind === 'move' && choose({ ...task, choice: event.detail === '\u0000own' ? { kind: 'own' } : { kind: 'into', aoi: event.detail } })}
    />
  {/if}
{/snippet}

{#snippet now()}
  {@render rows(nowRows)}
{/snippet}

<div class="task">
  <TaskScreen
    {title}
    {steps}
    {note}
    {commitLabel}
    canCommit={isSketch(task) ? task.drawn !== null : command !== null && (preview?.ok ?? false)}
    {body}
    {check}
    now={nowRows.length > 0 ? now : undefined}
    oncancel={() => ui.cancelTask()}
    oncommit={commit}
    holds={answer}
    place={task.place}
    guard={ui.guard}
  />
</div>

<style>
  .task {
    display: contents;
  }
  .part {
    padding-block: 4px;
  }
  /* The sentence, then its door at the end of the line. */
  .rule {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }
  /* On the step column: the stepper places it. */
  .find {
    padding-bottom: 4px;
  }
</style>
