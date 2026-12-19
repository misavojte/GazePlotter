<script lang="ts">
  import { agree, andList, count, plural } from '$lib/data/library/format'
  import { headName, type NamePick, type PlannedRow } from '$lib/data/variables/tablePlan'
  import { tableText } from '$lib/data/variables/readTable'
  import { commitWords, exampleRows, headlessWords, noteWords, unnamedWords } from '$lib/data/variables/tableWords'
  import Button from '$lib/shared/components/Button.svelte'
  import InputCheck from '$lib/shared/components/InputCheck.svelte'
  import InputRadio from '$lib/shared/components/InputRadio.svelte'
  import Select from '$lib/shared/components/Select.svelte'
  import PaneEditLink from '$lib/workspace/pane/PaneEditLink.svelte'
  import TaskScreen from './kit/TaskScreen.svelte'
  import type { ParticipantLibraryUi } from './participants/participantUi.svelte'
  import type { TableTask } from './tableTask.svelte'

  /**
   * Add a table, the Participants library's own task: first where the table
   * comes from, a file or a paste; then how many rows it has and the column
   * the names are in, only the questions its names leave open, and what each
   * column adds or changes. The right side shows which row goes to whom
   * (TableFigure). The commit is one undo step.
   */
  interface Props {
    ui: ParticipantLibraryUi
    task: TableTask
  }

  let { ui, task }: Props = $props()

  const plan = $derived(task.plan)
  const answers = $derived(task.answers)
  const nameOf = (id: number) => ui.item(id)?.name ?? ''

  // ── The questions ──────────────────────────────────────────────────────────
  const close = $derived(plan?.rows.filter(row => row.why === 'near' || row.why === 'number') ?? [])
  const several = $derived(plan?.rows.filter(row => row.why === 'several') ?? [])
  const joinable = $derived(several.filter(row => row.apart === null))
  const fitsWords = $derived.by(() => {
    const [first, ...rest] = several
    if (!first) return ''
    const each = rest.every(row => row.fits.length === first.fits.length) ? `${count(first.fits.length)} each` : 'several'
    const more = rest.length > 0 ? `, and ${count(rest.length)} more ${agree(rest.length, 'name fits', 'names fit')} ${rest.length === 1 ? count(rest[0].fits.length) : each}` : ''
    return `${first.byNumber ? 'By number only, ' : ''}${first.name} fits ${andList(first.fits.map(nameOf))}${more}.`
  })
  const twiceOptions = $derived.by(() => {
    const times = several[0]?.fits.length ?? 2
    const alike = several.every(row => row.fits.length === times)
    const left = ui.items.length - joinable.reduce((n, row) => n + row.fits.length - 1, 0)
    return [
      {
        value: 'one',
        label: `One person, recorded ${!alike ? 'several times' : times === 2 ? 'twice' : `${count(times)} times`}`,
        description: `${plural(ui.items.length, 'participant', 'participants')} become ${count(left)}. Every recording stays, on its own stimulus.`,
        disabled: joinable.length === 0,
        reason: several[0]?.apart ?? null,
      },
      { value: 'different', label: 'Different people', description: 'Each gets the values of the row.' },
      { value: 'each', label: 'Pick for each name' },
    ]
  })

  // ── A participant for each name that has none ──────────────────────────────
  /** A name that could only be left out asks nothing. */
  const asked = $derived(plan ? plan.asked.map(i => plan.rows[i]).filter(row => optionsOf(row).length > 1) : [])
  const open = $derived(asked.filter(row => !row.picked).length)
  const free = $derived.by(() => {
    const taken = new Set(plan?.rows.flatMap(row => row.to))
    return ui.items.filter(item => !taken.has(item.id))
  })
  const ONE = 'one'
  const ALL = 'all'
  const valueOf = ({ to, join }: PlannedRow) => (to.length === 0 ? '' : to.length === 1 ? String(to[0]) : join ? ONE : ALL)
  function optionsOf(row: PlannedRow) {
    const first = [...new Set([...row.fits, ...(row.to.length === 1 ? row.to : [])])]
    return [
      { value: '', label: 'Leave out' },
      ...first.map(id => ({ value: String(id), label: nameOf(id) })),
      ...(row.why === 'several' ? [{ value: ALL, label: 'All of them' }, ...(row.apart === null ? [{ value: ONE, label: 'One person' }] : [])] : []),
      ...free.filter(item => !first.includes(item.id)).map(item => ({ value: String(item.id), label: item.name })),
    ]
  }
  function pickOf(row: PlannedRow, value: string): NamePick {
    if (value === '') return { to: [], join: false }
    return value === ONE || value === ALL ? { to: row.fits, join: value === ONE } : { to: [Number(value)], join: false }
  }

  const field = `table-${crypto.randomUUID()}`
  /** How a typed table looks, with names of this study. */
  const typed = $derived(['Name, Group, Age', ...exampleRows(ui.items).map(row => `${row.name}, ${row.group}, ${row.age}`)].join('\n'))

  // ── Reading ────────────────────────────────────────────────────────────────
  let picker = $state<HTMLInputElement | null>(null)
  async function readFile(file: File | undefined) {
    if (file) task.read(tableText(new Uint8Array(await file.arrayBuffer())), file.name)
  }
  /** Text put in at once is read; typed text waits for its button. */
  function put(event: Event) {
    if (event instanceof InputEvent && /^insertFrom(Paste|Drop)/.test(event.inputType)) task.read(task.text, null)
  }
</script>

{#snippet source()}
  <p>The first row names the columns. Under it, one row per participant.</p>
  <div class="from">
    <div><Button variant="primary" onclick={() => picker?.click()}>Choose a .csv file</Button></div>
    <label for={field}>Or paste it from Excel, Numbers or SPSS, or type it:</label>
    <textarea id={field} placeholder={typed} spellcheck="false" autocomplete="off" bind:value={task.text} oninput={put}></textarea>
    {#if task.refusal}<p class="warn" role="alert">{task.refusal}</p>{/if}
    {#if task.text.trim() !== ''}<div><Button variant="secondary" onclick={() => task.read(task.text, null)}>Read the table</Button></div>{/if}
  </div>
  <p class="quiet">Next you see which row goes to which participant. Nothing is added before that.</p>
{/snippet}

{#snippet body()}
  <div class="work">
    {#if !plan || !task.table}
      {@render source()}
    {:else}
      {const table = $derived(task.table)}
      <div class="came">
        {#if task.refusal}<p class="warn" role="alert">{task.refusal}</p>{/if}
        <div class="again">
          <p>{plural(table.rows.length, 'row', 'rows')} read{task.file === null ? '' : ` from ${task.file}`}.</p>
          <PaneEditLink onclick={() => picker?.click()}>{task.file === null ? 'Paste again or choose a file' : 'Choose another file'}</PaneEditLink>
        </div>
        {#if plan.headless !== null}<p class="warn" role="alert">{headlessWords(plan.headless)}</p>{/if}
        {#if plan.unnamed.length > 0}<p class="warn">{unnamedWords(plan.unnamed)}</p>{/if}
      </div>
      <Select
        compact
        label="Names are in"
        options={table.head.flatMap((_, c) => (table.head[c] === '' && table.rows.every(row => row.cells[c] === '') ? [] : [{ value: String(c), label: headName(table, c) }]))}
        value={String(plan.names)}
        onchange={event => task.nameBy(Number(event.detail))}
      />
      {#if plan.headless === null}
        {#if close.length > 0}
          {const n = $derived(close.length)}
          <InputCheck
            label={close.every(row => row.byNumber) ? `Match ${plural(n, 'name', 'names')} by ${agree(n, 'its', 'their')} number only` : n === 1 ? 'Read the close name as that participant' : `Read the ${count(n)} close names as those participants`}
            sublabel="{close[0].name} as {nameOf(close[0].fits[0])}"
            checked={answers.near}
            onchange={() => task.answer({ near: !answers.near })}
          />
        {/if}
        {#if several.length > 0}
          <div class="twice">
            <p>{fitsWords}</p>
            <InputRadio
              layout="list"
              ariaLabel="What a name that fits several means"
              options={twiceOptions}
              value={answers.twice ?? ''}
              onchange={event => task.answer({ twice: event.detail === 'one' || event.detail === 'different' ? event.detail : 'each' })}
            />
          </div>
        {/if}
        {#if asked.length > 0}
          <div class="asked">
            {#if open > 0}<p class="quiet">{open === 1 ? 'This name goes' : `These ${count(open)} names go`} to nobody yet. Pick the participant, or leave the row out.</p>{/if}
            <div class={['names', asked.length > 12 && 'many']}>
              {#each asked as row (row.key)}
                <Select compact label={row.name} options={optionsOf(row)} value={valueOf(row)} subLabel={row.clash ?? (answers.twice === 'one' ? (row.apart ?? undefined) : undefined)} onchange={event => task.pick(row.key, pickOf(row, String(event.detail)))} />
              {/each}
            </div>
          </div>
        {/if}
        <section>
          <h3>{plan.variables.some(v => !v.isNew) ? 'What changes' : 'What is added'}</h3>
          {#each plan.variables as v (v.key)}
            <div class="variable">
              <span class="name">{v.name}</span>
              <div class="says">
                <p class="quiet">{v.read}</p>
                {#if v.replaced > 0}<p class="warn">Replaces {plural(v.replaced, 'value', 'values')}</p>{/if}
                {#if v.filled > 0}<p>Fills in {count(v.filled)}</p>{/if}
                {#if v.cleared > 0}<p class="warn">Clears {count(v.cleared)}</p>{/if}
              </div>
              {#if v.codes}<div class="over"><InputCheck label={v.codes.label} checked={v.codes.ticked} onchange={() => task.toggle('codes', v.key)} /></div>{/if}
              {#if v.thousands}<div class="over"><InputCheck label={v.thousands.label} checked={v.thousands.ticked} onchange={() => task.toggle('thousands', v.key)} /></div>{/if}
              {#if v.odd}<p class="over warn">{v.odd}</p>{/if}
            </div>
          {/each}
          {#each plan.notAdded as left, i (i)}
            <div class="not">
              <p class="warn">Not added: {left.names.join(', ')}</p>
              <p class="quiet">{left.detail}</p>
            </div>
          {/each}
        </section>
      {/if}
    {/if}
  </div>
{/snippet}

<input
  class="file"
  type="file"
  accept=".csv,.txt,.tsv"
  bind:this={picker}
  onchange={event => {
    const file = event.currentTarget.files?.[0]
    void readFile(file)
    event.currentTarget.value = ''
  }}
/>

<TaskScreen
  title="Add a table"
  steps={[]}
  note={plan ? noteWords(plan) : null}
  commitLabel={plan ? commitWords(plan) : 'Add'}
  canCommit={plan !== null && plan.command !== null && !plan.waits}
  {body}
  place={task.place}
  guard={ui.guard}
  holds={task.table || task.text !== '' ? 'table' : null}
  oncancel={() => ui.cancelTask()}
  oncommit={() => ui.addTable(task)}
/>

<style>
  .work {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 12px var(--edge) 16px;
    font-size: var(--text-md);
    line-height: 19px;
    color: var(--c-black);
  }
  .work p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  .work .quiet {
    color: var(--c-darkgrey);
  }
  .work .warn {
    color: var(--c-warning);
  }
  .file {
    display: none;
  }
  .again {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    column-gap: 8px;
  }
  .from,
  .came,
  .twice,
  .asked,
  .names,
  section {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  textarea {
    box-sizing: border-box;
    width: 100%;
    height: 96px;
    padding: 8px 10px;
    border: 1px solid var(--c-border);
    border-radius: var(--rounded-field);
    background: var(--c-white);
    color: var(--c-black);
    font: inherit;
    resize: vertical;
  }
  textarea::placeholder {
    color: var(--c-darkgrey);
  }
  textarea:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -1px;
  }
  /* Many names scroll in their own place, so what is added stays near. */
  .many {
    max-height: 360px;
    overflow-y: auto;
  }
  section {
    margin: 0 calc(-1 * var(--edge));
    padding: 14px var(--edge) 0;
    border-top: 1px solid var(--c-border);
  }
  h3 {
    margin: 0;
    font-size: var(--text-md);
    font-weight: 600;
    line-height: 20px;
  }
  .variable {
    display: grid;
    grid-template-columns: 116px minmax(0, 1fr);
    column-gap: 12px;
  }
  .name {
    overflow-wrap: anywhere;
  }
  .over {
    grid-column: 1 / -1;
  }
  .not {
    display: flex;
    flex-direction: column;
    gap: 4px;
    margin-top: 4px;
  }
</style>
