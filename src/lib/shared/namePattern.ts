/**
 * Conditions written into names: `Map_easy` is task Map, difficulty easy.
 *
 * A pattern is the name with each varying part replaced by `{factor}`:
 * `{task}_{difficulty}`. Everything else in it is literal text, matched
 * exactly (case included) from the first character to the last. One module
 * for the command line and, later, the app's "split names into factors"
 * table, so both read a name the same way.
 */

export interface NamePattern {
  /** The pattern as written. */
  source: string
  /** The factor names, in the order written. */
  factors: string[]
  /**
   * The factor values of a name, in the order of `factors`; `'none'` when
   * the name does not fit the pattern, `'ambiguous'` when it fits in more than
   * one way (see `parseNamePattern`).
   */
  match(name: string): string[] | 'none' | 'ambiguous'
}

const FACTOR_NAME = /^[A-Za-z][A-Za-z0-9_]*$/

const escapeLiteral = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * Reads a pattern. Throws an Error worded for the person who wrote it when
 * the pattern itself is wrong: no `{factor}`, a stray brace, a factor named
 * twice or like a column of the table (`reserved`, compared without case),
 * or two `{factors}` side by side, which no name can tell apart.
 *
 * A factor takes one or more characters. Where a name fits in several ways
 * (`{a} {b}` on `x y z`), the lazy and the greedy reading disagree; that is
 * the test for `'ambiguous'`, so a name is never split by an arbitrary rule.
 */
export function parseNamePattern(source: string, reserved: readonly string[] = []): NamePattern {
  // Split at each {…}: even parts are literal text, odd parts the factor names.
  const parts = source.split(/\{([^{}]*)\}/)
  const factors = parts.filter((_, i) => i % 2 === 1)
  const literals = parts.filter((_, i) => i % 2 === 0)
  if (literals.some(text => /[{}]/.test(text))) throw new Error(`${source}: a { or } with no partner.`)
  if (factors.length === 0)
    throw new Error(`${source}: no {factor} in it; write the varying parts as {name}, e.g. "{task}_{difficulty}".`)
  for (const name of factors)
    if (!FACTOR_NAME.test(name))
      throw new Error(`${source}: {${name}} is not a factor name (letters, digits and _, starting with a letter).`)
  const lower = factors.map(name => name.toLowerCase())
  const twice = lower.find((name, i) => lower.indexOf(name) !== i)
  if (twice) throw new Error(`${source}: {${factors[lower.indexOf(twice)]}} is written twice.`)
  const taken = factors.find(name => reserved.some(column => column.toLowerCase() === name.toLowerCase()))
  if (taken) throw new Error(`${source}: {${taken}} is a column of the table already; name the factor otherwise.`)
  // A literal between two factors, or none of them could be told apart.
  if (literals.slice(1, -1).some(text => text === ''))
    throw new Error(`${source}: two {factors} touch; put the text that separates them between.`)

  const body = literals.map(escapeLiteral)
  const build = (quantifier: string) =>
    new RegExp(`^${body.map((text, i) => (i < factors.length ? `${text}(.${quantifier})` : text)).join('')}$`, 's')
  const lazy = build('+?')
  const greedy = build('+')
  return {
    source,
    factors,
    match(name) {
      const first = lazy.exec(name)
      if (!first) return 'none'
      const other = greedy.exec(name)!
      return first.slice(1).every((value, i) => value === other[i + 1]) ? first.slice(1) : 'ambiguous'
    },
  }
}

/** The first `base (n)` with n >= from that `isTaken` does not claim. */
export function withFreeSuffix(base: string, isTaken: (name: string) => boolean, from = 2): string {
  let n = from
  while (isTaken(`${base} (${n})`)) n++
  return `${base} (${n})`
}

/** The levels of each factor over some rows, in first-seen order, or
 *  numerically where all are numbers (`1, 2, 10`, not `1, 10, 2`). */
export function factorLevels(rows: readonly (readonly string[])[], count: number): string[][] {
  return Array.from({ length: count }, (_, i) => {
    const levels = [...new Set(rows.map(row => row[i]))]
    return levels.every(level => level.trim() !== '' && Number.isFinite(Number(level)))
      ? levels.sort((a, b) => Number(a) - Number(b))
      : levels
  })
}
