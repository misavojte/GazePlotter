<script lang="ts" generics="I extends KitItem, C extends { kind: string }, T extends { kind: string }, O extends KitOutcome, F">
  import { untrack } from 'svelte'
  import InputText from '$lib/shared/components/InputText.svelte'
  import InputRadio from '$lib/shared/components/InputRadio.svelte'
  import { andList, applyPattern, count, matches, namePattern, plural } from '$lib/data/library/format'
  import { renameByPattern } from '$lib/data/library/namedItems'
  import { MISSING } from '$lib/data/library/words'
  import TaskScreen from './TaskScreen.svelte'
  import NameField from './NameField.svelte'
  import PickSeveral from '$lib/shared/components/steps/PickSeveral.svelte'
  import RowText from './RowText.svelte'
  import type { Step } from '$lib/shared/components/steps/step'
  import type { KitTask, LibraryUi } from './libraryUi.svelte'
  import type { KitCommand, KitItem, KitOutcome, ListLibraryData } from './libraryData'

  /**
   * The shared tasks of every library (slice 3b). The right keeps showing
   * the row last tapped (`ui.peek`), so what is picked can be checked
   * against its data or picture.
   *
   * - Join several (Actions): one decision per numbered step. Pick: tap
   *   rows to tick them, or type in Pick by name to tick every match (taps
   *   win over the name). How (only where the library keeps parts, AOIs):
   *   make them one, or keep them as AOIs too. Into: make them one picks
   *   one of them; keep names what counts them (an item's name joins into
   *   it, a new one makes it). Check says what joins what, and what a join
   *   changes beyond the rows (`ui.join`, which the right side previews too).
   * - Join into another (an item's page): one decision, so direct: tap the
   *   one it joins into. "Join P07 retake into P07".
   * - Rename several: one decision with its result live, so direct: a
   *   pattern and what it becomes. Rows that match show at once; a row
   *   landing on a taken name says which row it joins (the one that keeps
   *   its colour and place), the join's note shows under the rows, and the
   *   commit names both ("Rename 12 and join 2"). Never a silent join.
   *
   * A refused commit says why and stays off.
   */
  interface Props {
    ui: LibraryUi<I, C, T, O, F, ListLibraryData<I, C, O, F>, unknown>
    task: KitTask
  }

  let { ui, task }: Props = $props()
  const words = $derived(ui.data.words)

  /** A locked item (Fixation) is never renamed by a pattern, nor joined. */
  const open = $derived(ui.items.filter(i => ui.data.lockedReason(i) === null))
  const nameOf = (id: number) => ui.item(id)?.name ?? ''
  /** "Anna, Ben and 3 more" (at most eight names). */
  function namesWord(ids: readonly number[]): string {
    const names = ids.map(nameOf)
    return names.length <= 8 ? andList(names) : `${names.slice(0, 8).join(', ')} and ${count(names.length - 8)} more`
  }

  // ── Join ──────────────────────────────────────────────────────────────────

  const picking = untrack(() => task.kind === 'join' && task.pick)
  /** Join into another: the one item it is about. */
  const itemId = untrack(() => (task.kind === 'join' && !picking ? (task.ids[0] ?? null) : null))
  const item = $derived(itemId === null ? null : ui.item(itemId))

  // The answers live on the task (tasks.svelte.ts), so a reopened Prepare finds them as they were.
  const join = $derived(task.kind === 'join' ? task : null)
  const byName = $derived(join?.byName ?? '')
  const tapped = $derived(join?.tapped ?? new Map<number, boolean>())
  const chosen = $derived(join?.chosen ?? null)
  /** With keep: the name of what counts them (an item's, or a new one). */
  const intoName = $derived(join?.intoName ?? '')
  const setByName = (value: string) => {
    if (join) join.byName = value
  }
  const hows = $derived([
    { value: 'one', label: `Make them one ${words.one}`, description: 'One of them stays and takes in the others.' },
    { value: 'keep', label: `Keep them as ${words.many} too`, description: `They stay, and one ${words.one} counts them all.` },
  ])

  // What the answers come to: the ui works it out, so the right side previews the same join.
  const ids = $derived(ui.join?.picked ?? [])
  /** What it joins into: the one chosen, or with keep a typed name (an item's id when it names one). */
  const into = $derived(ui.join?.into ?? null)
  /** Keep them as items too: the one joined into counts them, they stay. Null until chosen (AOIs); never asked elsewhere. */
  const keep = $derived(ui.join?.keep ?? null)
  const joining = $derived(ui.join?.joining ?? [])
  const joinNote = $derived(ui.join?.note ?? null)
  const intoLabel = $derived(typeof into === 'string' ? into : into === null ? null : nameOf(into))

  const rows = $derived(ui.pickItems.filter(p => open.some(i => i.id === p.key)))
  /** Join into another: every other row, narrowed by Find. */
  const targets = $derived(rows.filter(i => !ids.includes(i.key) && (!byName.trim() || matches(i.name, byName))))
  const pickedRows = $derived(rows.filter(i => ids.includes(i.key)))

  /** Join into: the rows as radio options, the chosen one checked. */
  const intoOptions = (items: typeof rows) => items.map(i => ({ value: String(i.key), label: i.name, swatch: i.swatch, trailing: i.note }))
  const intoValue = $derived(typeof into === 'number' ? String(into) : '')

  /** Taps win over Pick by name: each key whose tick changed is kept as tapped; a single one shows on the right. */
  function tick(next: number[]) {
    const now = new Set(next)
    const changed = [...new Set([...ids, ...next])].filter(key => ids.includes(key) !== now.has(key))
    if (changed.length === 1) ui.peek = changed[0]
    if (join) join.tapped = new Map([...tapped, ...changed.map(key => [key, now.has(key)] as const)])
  }
  function choose(value: string) {
    const key = Number(value)
    ui.peek = key
    if (join) join.chosen = key
  }

  // ── Rename several ────────────────────────────────────────────────────────

  const rename = $derived(task.kind === 'rename-names' ? task : null)
  const pattern = $derived(rename?.pattern ?? '')
  const patternTo = $derived(rename?.patternTo ?? '')
  const byPattern = $derived(renameByPattern(open, pattern, patternTo))
  /** Names that land on a name another row has (or gets): they join it. */
  const joinCount = $derived(byPattern.moves.length - byPattern.renamed.length)
  const moved = $derived(new Set(byPattern.moves.map(m => m.row)))
  /** The row that keeps a name the rename joins rows into: the one holding it now, else the first renamed to it. */
  function keeperOf(name: string): I | null {
    return open.find(i => i.name === name && !moved.has(i)) ?? byPattern.moves.find(m => m.to === name && byPattern.renamed.some(r => r.from === m.row.name))?.row ?? null
  }
  /** Every name to match against, then the names the pattern catches, then what each becomes. */
  const renameRows = $derived.by((): { row: I; becomes: string | null }[] => {
    if (!patternTo.trim() || !namePattern(pattern)) return open.filter(i => !namePattern(pattern) || applyPattern(i.name, pattern, '') !== null).map(row => ({ row, becomes: null }))
    return byPattern.moves.map(({ row, to }) => {
      const joins = byPattern.joined.find(j => j.from.includes(row.name))
      return { row, becomes: joins ? `Becomes ${to}, joins ${keeperOf(joins.into)?.name ?? joins.into}` : `Becomes ${to}` }
    })
  })
  /** What each join of the rename changes beyond the rows, once per sentence. */
  const renameNotes = $derived.by(() => {
    if (!patternTo.trim()) return []
    const notes = byPattern.joined.flatMap(j => {
      const keeper = keeperOf(j.into)
      const from = byPattern.moves.filter(m => j.from.includes(m.row.name) && m.row !== keeper).map(m => m.row.id)
      const note = keeper && from.length > 0 ? (ui.data.joinNote?.(from, keeper.id) ?? null) : null
      return note ? [note] : []
    })
    return [...new Set(notes)]
  })

  // ── The command the commit runs, and its preview ──────────────────────────

  const command = $derived.by((): KitCommand | null => {
    switch (task.kind) {
      case 'join':
        if (into === null || joining.length === 0) return null
        if (keep) return { kind: 'join', ids: joining, into, keep: true }
        return typeof into === 'number' ? { kind: 'join', ids: joining, into } : null
      case 'rename-names':
        return pattern.trim() && patternTo.trim() && byPattern.moves.length > 0 ? { kind: 'rename-names', find: pattern, to: patternTo } : null
    }
  })
  const preview = $derived.by(() => {
    void ui.version
    return command ? ui.data.preview(command) : null
  })

  function commit() {
    if (!command) return
    if (ui.run(command).ok) ui.leaveTask()
  }

  // ── Steps and words ───────────────────────────────────────────────────────

  const steps = $derived.by((): Step[] => {
    if (!picking) return []
    return [
      { id: 'pick', title: `Pick the ${words.many}`, answer: ids.length > 0 ? plural(ids.length, words.one, words.many) : null, missing: ids.length < 2 ? `Pick 2 or more ${words.many} first.` : null },
      ...(ui.data.keepsParts ? [{ id: 'how', title: 'Choose how they join', answer: keep === null ? null : hows[keep ? 1 : 0].label, missing: keep === null ? 'Choose one first.' : null, auto: true }] : []),
      keep
        ? { id: 'into', title: `Name the ${words.one} that counts them`, answer: intoLabel, missing: into === null ? MISSING.name : null }
        : { id: 'into', title: 'Choose the one they join into', answer: intoLabel, missing: into === null ? 'Choose one first.' : null, auto: true },
      { id: 'check', title: 'Check and join', answer: null, missing: null, check: true },
    ]
  })

  const title = $derived(task.kind === 'join' ? (picking ? `Join ${words.many}` : `Join ${item?.name ?? ''}`) : `Rename ${words.many}`)
  const status = $derived.by((): string | null => {
    if (task.kind === 'join' || !pattern.trim() || !patternTo.trim()) return null
    return byPattern.moves.length === 0 ? `No ${words.one} matches` : `${count(byPattern.moves.length)} change`
  })
  const commitLabel = $derived.by(() => {
    if (task.kind === 'join') {
      if (intoLabel === null || joining.length === 0) return 'Join'
      return picking ? `Join ${count(joining.length)} into ${intoLabel}` : `Join ${item?.name ?? ''} into ${intoLabel}`
    }
    const renamed = byPattern.renamed.length
    if (renamed === 0 && joinCount === 0) return 'Rename'
    if (joinCount === 0) return `Rename ${count(renamed)}`
    return renamed === 0 ? `Join ${count(joinCount)}` : `Rename ${count(renamed)} and join ${count(joinCount)}`
  })
  const note = $derived(preview && !preview.ok ? preview.reason : null)
  /** Typed or picked work only Cancel throws away. */
  const holds = $derived(
    task.kind === 'join'
      ? picking
        ? ids.length > 0 || keep
          ? 'picks'
          : null
        : chosen !== null && chosen !== task.into
          ? 'choice'
          : null
      : pattern.trim() !== ''
        ? 'pattern'
        : null
  )
</script>

{#snippet body(id: string)}
  {#if task.kind === 'join' && id === 'pick'}
    <div data-no-enter><InputText bind:value={() => byName, setByName} label="Pick by name" showLabel={false} placeholder="Pick by name" compact /></div>
    <PickSeveral items={rows} picked={ids} many={words.many} shown={ui.peek} onchange={tick} />
  {:else if task.kind === 'join' && id === 'how'}
    <InputRadio layout="list" ariaLabel="How they join" options={hows} value={keep === null ? '' : keep ? 'keep' : 'one'} onchange={event => join && (join.keep = event.detail === 'keep')} />
  {:else if task.kind === 'join' && id === 'into' && keep}
    <NameField value={intoName} label="Name" mode="task" oninput={v => join && (join.intoName = v)} />
  {:else if task.kind === 'join' && id === 'into'}
    <InputRadio layout="list" ariaLabel="{words.one} to join into" options={intoOptions(pickedRows)} value={intoValue} onchange={event => choose(event.detail)} />
  {:else if task.kind === 'join'}
    <div class="field">
      <InputText bind:value={() => byName, setByName} label="Find {words.many}" showLabel={false} placeholder="Find by name" compact />
    </div>
    {#if targets.length > 0}
      <InputRadio layout="list" ariaLabel="{words.one} to join into" options={intoOptions(targets)} value={intoValue} onchange={event => choose(event.detail)} />
    {:else}<p class="none">No {words.one} matches.</p>{/if}
    {#if joinNote}<p class="edge">{joinNote}</p>{/if}
  {:else}
    <div class="fields">
      <!-- The examples teach the one rule: a whole name, * for any text, repeated in the new name. -->
      <InputText bind:value={() => pattern, v => rename && (rename.pattern = v)} label="Names like" placeholder="Price *" compact />
      <InputText bind:value={() => patternTo, v => rename && (rename.patternTo = v)} label="Change to" placeholder="Cost *" compact />
    </div>
    {#if renameRows.length > 0}
      <ul class="names" aria-label="What each name becomes">
        {#each renameRows as { row, becomes } (row.id)}
          <li class="name-row">
            <span class="line"><RowText name={row.name} swatch={row.color} /></span>
            {#if becomes}<span class="becomes">{becomes}</span>{/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p class="none">No {words.one} matches.</p>
    {/if}
    {#each renameNotes as line (line)}<p class="edge">{line}</p>{/each}
  {/if}
{/snippet}

{#snippet check()}
  {#if intoLabel !== null}
    {#if !keep}
      <p>{namesWord(joining)} {joining.length === 1 ? 'joins' : 'join'} {intoLabel}.</p>
    {:else if typeof into === 'string'}
      <p>A new {words.one}, {intoLabel}, counts {namesWord(joining)}. They stay as {words.many} too.</p>
    {:else}
      <p>{intoLabel} counts {namesWord(joining)} too. They stay as {words.many}.</p>
    {/if}
    {#if joinNote}<p>{joinNote}</p>{/if}
  {/if}
{/snippet}

<TaskScreen
  {title}
  {status}
  {steps}
  {note}
  {commitLabel}
  canCommit={preview?.ok ?? false}
  {body}
  {check}
  {holds}
  place={task.place}
  guard={ui.guard}
  oncancel={() => ui.cancelTask()}
  oncommit={commit}
/>

<style>
  .field {
    padding: 10px 8px 2px;
  }
  .fields {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px var(--edge) 0;
  }
  /* The library's rows, read-only: swatch and name on the row line, what it becomes under the name. */
  .names {
    margin: 0;
    padding: 8px 0 4px;
    list-style: none;
  }
  .name-row {
    display: flex;
    flex-direction: column;
    justify-content: center;
    min-height: 32px;
    padding: 4px var(--edge);
    box-sizing: border-box;
    font-size: var(--text-md);
  }
  .line {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }
  .becomes {
    padding-left: 26px;
    font-size: var(--text-sm);
    line-height: 16px;
    color: var(--c-darkgrey);
    overflow-wrap: anywhere;
  }
  .edge {
    margin: 4px var(--edge) 0;
    padding: 8px 0 0;
    border-top: 1px solid var(--c-border);
    font-size: var(--text-md);
    line-height: 20px;
  }
  .none {
    margin: 0;
    padding: 6px var(--edge);
    font-size: var(--text-md);
    color: var(--c-darkgrey);
  }
</style>
