import type { NamedCommand, NamedItem } from '$lib/data/library/namedItems'
import type { ParticipantLibraryData, VariableCommand } from '$lib/data/library/participantLibraryData'
import { isNoValue, oddValues, valueKey, type ItemColumn } from '$lib/data/variables/column'
import type { ColumnEdit } from '$lib/data/variables/edit'
import type { KitOutcome } from '../kit/libraryData'
import { LibraryUi, type ChangeWords } from '../kit/libraryUi.svelte'
import type { KitCommand } from '../kit/libraryData'
import { TableTask } from '../tableTask.svelte'
import { doneWords } from '$lib/data/variables/tableWords'

/** The Participants library's own screen: one variable, by its id, so a new name changes nothing on it. */
export type VariableScreen = { view: 'variable'; id: number }

/** What a field does with a typed text (`NameField`). */
type Typed = 'done' | 'keep' | 'revert'

/**
 * What the Participants library shows: the kit's list and pages, a page for
 * each variable, and whom the figures mark. Pointing at a dot, a value's
 * row or a name in the list marks the same people in every row
 * (`pointed`); a row pressed keeps its people marked and named (`pressed`),
 * the one way on touch and by keyboard.
 */
export class ParticipantLibraryUi extends LibraryUi<NamedItem, NamedCommand | VariableCommand, TableTask, KitOutcome, number, ParticipantLibraryData, VariableScreen> {
  /** The people under the pointer; null for none. */
  pointed = $state.raw<ReadonlySet<number> | null>(null)
  /** The key of the figure's row pressed; null for none. */
  pressed = $state<string | null>(null)

  readonly variables = $derived.by((): readonly ItemColumn[] => {
    void this.version
    return this.data.variableValues()
  })

  /** The variable whose page shows. */
  readonly variable = $derived.by((): ItemColumn | null => {
    const { screen } = this
    return screen ? (this.variables.find(v => v.id === screen.id) ?? null) : null
  })

  /** A list row's second line: "Dyslexie: ano, Třída: 5". Null while nothing is known about anybody. */
  valuesLine(id: number): string | null {
    if (this.variables.length === 0) return null
    const values = this.variables.flatMap(v => {
      const level = v.of.get(id)
      return level ? [`${v.name}: ${level.name}`] : []
    })
    return values.join(', ') || 'no values'
  }

  /** Whether a participant's value is one of the few that keep the variable from being numbers. */
  isOdd(variable: ItemColumn, id: number): boolean {
    const level = variable.of.get(id)
    return level !== undefined && oddValues(variable).includes(level)
  }

  /** Opens Add a table, empty. */
  startTable(): TableTask {
    const task = new TableTask(() => {
      void this.version
      return this.data.tableStudy()
    })
    this.closePage()
    this.start(task)
    return task
  }

  /** A table that came from outside the task goes to it: to the one running, or a new one. False, and said, while another task runs. */
  takeTable(text: string | null, file: string | null): boolean {
    const { task } = this
    if (this.busy && !(task instanceof TableTask)) {
      this.refuse('Finish or cancel this task first.')
      return false
    }
    ;(task instanceof TableTask ? task : this.startTable()).read(text, file)
    return true
  }

  /** The task's commit: one step, and the list shows its result. */
  addTable(task: TableTask): void {
    const command = task.plan?.command
    if (command && !task.plan?.waits && this.run(command, { stay: true }).ok) this.leaveTask()
  }

  /** A table's change says what it did, with the rows it left out. */
  protected override wordsOf(command: KitCommand | NamedCommand | VariableCommand): ChangeWords {
    const { task } = this
    const plan = task instanceof TableTask ? task.plan : null
    return plan?.command === command ? { notice: doneWords(plan), spoken: null } : super.wordsOf(command)
  }

  openVariable(id: number): void {
    this.showScreen({ view: 'variable', id })
  }

  point(people: Iterable<number> | null): void {
    this.pointed = people === null ? null : new Set(people)
  }

  /** A row pressed, or pressed again: let go. */
  press(key: string): void {
    this.pressed = this.pressed === key ? null : key
  }

  #change(edit: ColumnEdit, target: string): Typed {
    if (!this.run({ kind: 'variables', edits: [edit] }, { stay: true }).ok) return 'keep'
    this.confirmOn(target)
    return 'done'
  }

  /** A participant's value typed on their page; an empty text takes it away. */
  setValue(id: number, variable: ItemColumn, text: string): Typed {
    const now = variable.of.get(id)
    if (isNoValue(text) ? !now : now !== undefined && valueKey(text) === valueKey(now.name)) return 'revert'
    return this.#change({ kind: 'set', variable: variable.name, values: [{ item: id, value: text }] }, `value:${variable.id}`)
  }

  renameVariable(id: number, name: string): Typed {
    return this.#change({ kind: 'rename', id, name }, 'field:name')
  }

  /** A value's new name; another value's name makes the two one. */
  renameValue(id: number, level: number, name: string): Typed {
    return this.#change({ kind: 'value', id, level, name }, `level:${level}`)
  }

  deleteVariable(id: number): void {
    this.run({ kind: 'variables', edits: [{ kind: 'remove', id }] }, { stay: true })
  }

  protected override stands(screen: VariableScreen): boolean {
    return this.variables.some(v => v.id === screen.id)
  }

  protected override moveOn(): void {
    super.moveOn()
    this.pointed = null
    this.pressed = null
  }

  /** Esc lets a pressed row go first. */
  override escape(home: string | null = null): boolean {
    if (this.pressed !== null && !this.busy) {
      this.pressed = null
      return true
    }
    return super.escape(home)
  }
}
