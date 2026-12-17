import { nameKey } from '$lib/data/parts/table'
import { readTable, NOT_UTF8, type ReadTable } from '$lib/data/variables/readTable'
import { NO_ANSWERS, planTable, type NamePick, type TableAnswers, type TablePlan, type TableStudy } from '$lib/data/variables/tablePlan'
import { headlessWords } from '$lib/data/variables/tableWords'
import { StepPlace } from '$lib/shared/components/steps/StepFlow.svelte'

/**
 * Add a table, the Participants library's own task: what is known about the
 * participants, a row for each, from a file or the clipboard. A row goes to
 * the participant of its name; what a name leaves open is asked
 * (`answers`), and `plan` is what the table does as they stand. Nothing
 * changes before the commit.
 */
export class TableTask {
  readonly kind = 'table'
  readonly place = new StepPlace()
  /** What was pasted and could not be read stays in its field. */
  text = $state('')
  refusal = $state<string | null>(null)
  table = $state.raw<ReadTable | null>(null)
  /** The file the table shown was read from; null: it was pasted. */
  file = $state<string | null>(null)
  answers = $state.raw<TableAnswers>(NO_ANSWERS)
  readonly #study: () => TableStudy | null
  readonly plan = $derived.by((): TablePlan | null => {
    const study = this.#study()
    return this.table && study ? planTable(this.table, study, this.answers) : null
  })

  constructor(study: () => TableStudy | null) {
    this.#study = study
  }

  /**
   * Reads a table, from a file by its name or pasted (`file` null); `text`
   * null: a file that holds no text. A table without a row of column names
   * is refused too, so a typed one stays to be completed. One read in place of
   * another, a corrected file say, keeps the participants picked by name and
   * the column the names are in; whether close names are read is asked anew.
   */
  read(text: string | null, file: string | null): void {
    if (file === null) this.text = text ?? ''
    const read = text === null ? { ok: false as const, reason: NOT_UTF8 } : readTable(text)
    const { names, picks } = this.answers
    const column = names === null || !this.table || !read.ok ? -1 : read.head.findIndex(name => nameKey(name) === nameKey(this.table?.head[names] ?? ''))
    const answers = { ...NO_ANSWERS, picks, names: column < 0 ? null : column }
    const study = this.#study()
    const headless = read.ok && study ? planTable(read, study, answers).headless : null
    const reason = !read.ok ? read.reason : headless === null ? null : headlessWords(headless)
    // Over a table read before, the words say which one they are about.
    this.refusal = reason !== null && this.table ? `${file ?? 'What was pasted'} was not read: ${reason.charAt(0).toLowerCase()}${reason.slice(1)}` : reason
    if (!read.ok || reason !== null) return
    this.answers = answers
    this.table = { head: read.head, rows: read.rows }
    this.file = file
    this.text = ''
  }

  /** Another column holds the names: what was said of the old ones is void. */
  nameBy(column: number): void {
    const { codes, thousands } = this.answers
    this.answers = { ...NO_ANSWERS, codes, thousands, names: column }
  }

  answer(change: Partial<Pick<TableAnswers, 'near' | 'twice'>>): void {
    this.answers = { ...this.answers, ...change }
  }

  pick(name: string, pick: NamePick): void {
    this.answers = { ...this.answers, picks: new Map(this.answers.picks).set(name, pick) }
  }

  /** A tick of one variable, over. */
  toggle(which: 'codes' | 'thousands', variable: string): void {
    const next = new Set(this.answers[which])
    if (!next.delete(variable)) next.add(variable)
    this.answers = { ...this.answers, [which]: next }
  }
}
