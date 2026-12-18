import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { OPERATIONS, VERBS, applyOperation } from '../src/lib/data/analysis/operations'
import { isPlotLine, parsePlotLines } from '../src/cli/plotLine'
import { ingest } from '../src/lib/data/ingest/ingest'
import { GET } from '../src/routes/llms.txt/+server'
import { COMMAND_TEXT } from '../src/lib/cliText'

// Every operation a reader is shown must be one the parser reads. The names in
// an example need not be in these data: a name that matches nothing is a miss,
// not a mistake of the line; a line the grammar refuses is.
const GAZE = `Time,Participant,Stimulus,AOI
0,P1,Map_A,Region_1
1,P1,Map_A,Region_2
`

/** What a refusal says when the line itself is wrong, as opposed to a name it names. */
const GRAMMAR = /usage:|is now written|no operation|no axis|is a keyword|not expected|is a position|expected name=value|needs (a|an|one)|is given twice|is not closed|words now, not JSON|is one of|is a number|is true or false|does not apply to|cannot be cut|no scope|name at least one participant|means no value/

/**
 * Operation lines in a text: lines of code blocks (not `text` blocks, which
 * show what the program says), `--do "..."` values, and inline code of three
 * words or more, that start with a verb.
 */
function operationsIn(raw: string): string[] {
  // A checkout may give the docs CRLF line ends (core.autocrlf).
  const text = raw.replace(/\r\n/g, '\n')
  const lines: string[] = []
  const starts = (line: string) => VERBS.includes(line.trim().split(/\s+/)[0])
  for (const block of text.matchAll(/```([a-z]*)\n([\s\S]*?)```/g))
    if (block[1] !== 'text') for (const line of block[2].split('\n')) if (starts(line)) lines.push(line.trim())
  for (const flag of text.matchAll(/--do "([^"]+)"/g)) lines.push(flag[1])
  for (const inline of text.matchAll(/`([a-z]+ [^`]*)`/g))
    if (starts(inline[1]) && inline[1].split(' ').length >= 3 && !inline[1].includes('<')) lines.push(inline[1])
  return lines
}

async function refusedByGrammar(lines: string[]): Promise<string[]> {
  const data = (await ingest([new File([GAZE], 'rec.csv')])).engine.toDataType()!
  // A plot line is read by its own parser (plot command); the names it holds are checked against a study when it is drawn.
  const [plots, operations] = [lines.filter(isPlotLine), lines.filter(line => !isPlotLine(line))]
  return [
    ...plots.flatMap(line => parsePlotLines([line]).problems),
    ...operations.flatMap(line => applyOperation(data, line).unmatched.filter(why => GRAMMAR.test(why)).map(why => `${line}  →  ${why}`)),
  ]
}

describe('the operations a reader is shown', () => {
  it('in the command-line docs are all read by the parser', async () => {
    const pages = ['headless', 'operations'].map(page => readFileSync(join(__dirname, `../docs/advanced/${page}.md`), 'utf8'))
    const lines = pages.flatMap(operationsIn)
    expect(lines.length).toBeGreaterThan(15)
    // The form before 1.11.0 is named in the docs as refused, not shown as a line to use.
    expect(await refusedByGrammar(lines)).toEqual([])
  })

  it('in llms.txt are all read by the parser', async () => {
    const text = await (await GET()).text()
    const lines = operationsIn(text)
    expect(lines.length).toBeGreaterThanOrEqual(OPERATIONS.length)
    expect(await refusedByGrammar(lines)).toEqual([])
    expect(text).not.toMatch(/\bunselect\b|select participants|design stimulus /)
  })

  it('in llms.txt name every command as the command table does', async () => {
    const text = await (await GET()).text()
    for (const [name, c] of Object.entries(COMMAND_TEXT)) expect(text).toContain(`\`npx gazeplotter ${name} ${c.synopsis[0]}\`: ${c.synopsis[1]}`)
  })

  it('in help operations are all read by the parser', async () => {
    expect(await refusedByGrammar(OPERATIONS.flatMap(o => [...o.examples]))).toEqual([])
  })
})
