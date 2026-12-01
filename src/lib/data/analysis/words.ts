/**
 * The words of an operation line. `"…"` or `'…'` holds spaces, and `\"` and
 * `\\` stand for themselves inside `"…"`. A token remembers whether any part
 * of it was quoted: a quoted token is a name, never a keyword.
 */
export interface Tok {
  text: string
  quoted: boolean
}

export function tokens(line: string): Tok[] {
  const out: Tok[] = []
  let word = null as Tok | null
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    // `#` alone, after a space (or at the start), begins a comment; `#3` and `#cccccc` are words.
    if (c === '#' && word === null && (i + 1 === line.length || /\s/.test(line[i + 1]))) break
    if (c === '"' || c === "'") {
      const end = (() => {
        for (let j = i + 1; j < line.length; j++) {
          if (c === '"' && line[j] === '\\' && (line[j + 1] === '"' || line[j + 1] === '\\')) j++
          else if (line[j] === c) return j
        }
        return -1
      })()
      if (end < 0) throw new Error(`a ${c} is not closed`)
      const inside = line.slice(i + 1, end)
      word = { text: (word?.text ?? '') + (c === '"' ? inside.replace(/\\(["\\])/g, '$1') : inside), quoted: true }
      i = end
    } else if (/\s/.test(c)) {
      if (word !== null) out.push(word)
      word = null
    } else word = { text: (word?.text ?? '') + c, quoted: word?.quoted ?? false }
  }
  if (word !== null) out.push(word)
  return out
}

/** The text of each word. */
export const words = (line: string): string[] => tokens(line).map(t => t.text)

/**
 * A word in quotes: single ones, which pass through a shell's double quotes
 * (`--do "selection aois Faces = 'Women faces'"`, also in PowerShell 5.1,
 * which drops inner double quotes); double ones for a word holding a `'`.
 */
export const quoted = (word: string): string => (word.includes("'") ? `"${word.replace(/[\\"]/g, '\\$&')}"` : `'${word}'`)

/** A word as it is written back: bare when it can be (no space, quote, backslash or `=`, not a lone `#`), else quoted. */
export const quote = (word: string): string => (word !== '#' && /^[^\s"'\\=]+$/.test(word) ? word : quoted(word))
