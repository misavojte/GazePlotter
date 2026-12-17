/** What the Add a table task says of its plan: the commit, what stays out, and what was done. */
import { agree, andList, count, plural } from '$lib/data/library/format'
import { isOpen, type TablePlan } from './tablePlan'

/** "1, 2, 3 and 3 more". */
const firstOf = (names: readonly string[]): string => (names.length <= 4 ? andList(names) : `${names.slice(0, 3).join(', ')} and ${count(names.length - 3)} more`)

/** An answer is missing, so what the table does is not settled: a name waits, or nobody is named yet. */
const isUnsettled = ({ headless, waits, rows }: TablePlan): boolean => headless !== null || waits || rows.some(isOpen) || !rows.some(row => row.to.length > 0)

/** The commit: what it does, to how many. */
export function commitWords(plan: TablePlan): string {
  const { command, variables, people } = plan
  if (!command) return isUnsettled(plan) ? 'Add' : 'Nothing changes'
  const to = plural(people.reach, 'participant', 'participants')
  if (command.joins) return people.reach > 0 ? `Join and add to ${to}` : `Join ${plural(command.joins.reduce((n, join) => n + join.ids.length + 1, 0), 'participant', 'participants')}`
  return variables.some(variable => !variable.isNew) ? `Update ${to}` : `Add to ${to}`
}

/** Over the figure: how many the commit gives a value or changes, the number on its button. */
export function leadWords(plan: TablePlan): string {
  const { headless, command, variables, people } = plan
  if (headless !== null) return 'The table has no row of column names.'
  if (people.reach > 0) {
    const of = people.reach === people.all ? `All ${count(people.all)}` : `${count(people.reach)} of ${count(people.all)}`
    const does = variables.some(variable => !variable.isNew) ? agree(people.all, 'changes', 'change') : `${agree(people.all, 'gets', 'get')} values`
    return `${of} ${agree(people.all, 'participant', 'participants')} ${does}. Nothing has changed yet.`
  }
  const joined = (command?.joins ?? []).reduce((n, join) => n + join.ids.length, 0)
  if (joined > 0) return `${plural(people.all + joined, 'participant', 'participants')} become ${count(people.all)}. Nothing has changed yet.`
  return isUnsettled(plan) ? 'No participant gets a value yet.' : 'Nothing would change.'
}

/** In place of the commit: the first row is a participant's. */
export const headlessWords = (name: string): string => `The first row looks like ${name}, not like names of columns. Add a row above it, for example: Name, Group.`

/** A small table with names of the study, to show what one looks like. */
export const exampleRows = (people: readonly { readonly name: string }[]) =>
  people.slice(0, 3).map(({ name }, i) => ({ name, group: ['A', 'B', 'A'][i], age: [19, 28, 20][i] }))

/** Beside the commit: the name that waits for its answer, else the rows that stay out. */
export function noteWords({ rows, waits, leftOut }: TablePlan): string | null {
  if (waits) return `Say who ${rows.find(row => row.why === 'several')?.name ?? ''} is first.`
  if (leftOut.rows === 0) return null
  return `${plural(leftOut.rows, 'row is', 'rows are')} left out: ${firstOf(leftOut.names)}.`
}

/** "Rows 3, 4 and 5 have no name and are left out." */
export function unnamedWords(lines: readonly number[]): string {
  return `${agree(lines.length, 'Row', 'Rows')} ${firstOf(lines.map(count))} ${agree(lines.length, 'has no name and is', 'have no name and are')} left out. Merged cells? Fill the name in every row.`
}

/** What the commit did, only the parts that happened: "3 variables added, 4 values replaced, 2 filled in, 6 rows left out." */
export function doneWords({ command, variables, leftOut, unnamed }: TablePlan): string {
  const sum = (of: 'replaced' | 'filled' | 'cleared') => variables.reduce((n, variable) => n + variable[of], 0)
  const added = variables.filter(variable => variable.isNew && variable.given > 0).length
  const values = ([['replaced', 'replaced'], ['filled', 'filled in'], ['cleared', 'cleared']] as const).flatMap(([of, said]) => (sum(of) > 0 ? [{ n: sum(of), said }] : []))
  const joined = (command?.joins ?? []).reduce((n, join) => n + join.ids.length, 0)
  const out = leftOut.rows + unnamed.length
  const parts = [
    ...(added > 0 ? [`${plural(added, 'variable', 'variables')} added`] : []),
    ...values.map(({ n, said }, i) => `${i === 0 ? plural(n, 'value', 'values') : count(n)} ${said}`),
    ...(joined > 0 ? [`${count(joined)} joined`] : []),
    ...(out > 0 ? [`${plural(out, 'row', 'rows')} left out`] : []),
  ]
  return `${parts.join(', ')}.`
}
