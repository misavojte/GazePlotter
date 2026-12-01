/**
 * The program: `main` reads the command line, checks it whole, and runs the
 * command. `bin.ts` wires it to the process so tests can run it in place.
 *
 *   options.ts   what each command takes, and the values' rules
 *   help.ts      the usage text and `help`
 *   load.ts      recordings in, `--do` operations applied
 *   entities.ts  participants, stimuli and AOIs asked for by name or selection
 *   commands/    set, inspect, run
 */
import { parseArgs } from 'node:util'
import { didYouMean } from '$lib/data/analysis'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { runCommand } from './commands/run'
import { setCommand } from './commands/set'
import { inspectCommand } from './commands/inspect'
import { COMMAND_LINES, USAGE, helpCommand } from './help'
import { once, Unmatched, type Io } from './io'
import { expand } from './load'
import { LISTS, OPTIONS, TAKES, hasValue, valueProblems, type Option, type Values } from './options'

export { expand }
export type { Io }

const COMMANDS: Record<string, (paths: string[], values: Values, io: Io) => Promise<void>> = {
  help: helpCommand,
  set: setCommand,
  inspect: inspectCommand,
  run: runCommand,
}

const isStudy = (path: string) => /\.gazeplotter$/i.test(path)

export async function main(argv: string[], io: Io): Promise<number> {
  io = once(io)
  try {
    // Not strict: an unknown option is ours to report, with every other one.
    const { values, positionals, tokens } = parseArgs({
      args: argv,
      allowPositionals: true,
      tokens: true,
      strict: false,
      options: OPTIONS,
    })
    if (values.help) return io.stdout(USAGE), 0
    if (values.version) return io.stdout(`${GAZEPLOTTER_VERSION}\n`), 0
    const [command, ...rest] = positionals
    if (!command) return io.stderr(USAGE), 1

    // Every problem with the command line at once, so that one more try can fix them all.
    const known = Object.hasOwn(COMMANDS, command)
    const problems: string[] = []
    const given = new Set<string>()
    const unusable = new Set<string>()
    for (const token of tokens) {
      if (token.kind !== 'option') continue
      const { name, rawName } = token
      const option = Object.hasOwn(OPTIONS, name) ? OPTIONS[name as Option] : undefined
      const flaw = !option
        ? `Unknown option ${rawName}.${didYouMean(rawName, Object.keys(OPTIONS).map(o => `--${o}`))}`
        : known && !TAKES[command].includes(name)
          ? `${command} does not take --${name}` +
            (TAKES[command].length > 0 ? ` (it takes ${TAKES[command].map(o => `--${o}`).join(', ')}).` : '.')
          : given.has(name) && !('multiple' in option)
            ? `--${name} is given twice.${LISTS.includes(name) ? ' List its values in one, comma-separated.' : ''}`
            : option.type === 'boolean' && token.value !== undefined
              ? `--${name} takes no value.`
              : option.type === 'string' && !hasValue(token.value, token.inlineValue, LISTS.includes(name))
                ? `--${name} needs a value.`
                : null
      if (flaw) {
        problems.push(flaw)
        unusable.add(name)
      }
      given.add(name)
    }
    // The values as their types promise: an option with a flaw is as if not given.
    const clean = Object.fromEntries(
      Object.entries(OPTIONS).map(([name, option]) => {
        const value = values[name]
        const fallback = 'default' in option ? option.default : undefined
        if (Array.isArray(value)) return [name, value.filter(item => typeof item === 'string')]
        return [name, unusable.has(name) || value === undefined ? fallback : value]
      })
    ) as Values
    if (!known)
      problems.unshift(`Unknown command ${command}.${didYouMean(command, Object.keys(COMMANDS))}\n${COMMAND_LINES.trimEnd()}`)
    else {
      problems.push(...valueProblems(clean))
      // The study comes first for every command but help; only set takes recordings after it.
      if (command !== 'help' && problems.length === 0) {
        if (rest.length === 0 || !isStudy(rest[0]))
          problems.push(`${command} takes the study first: ${command} study.gazeplotter${command === 'set' ? ' <recordings...>' : ''}.`)
        else if (command !== 'set' && rest.length > 1) problems.push(`${command} takes one study file and nothing after it.`)
        else if (rest.slice(1).some(isStudy)) problems.push('set takes one study, the first argument; recordings follow it.')
      }
    }
    if (problems.length > 0) throw new Error(`${problems.join('\n')} See --help.`)
    await COMMANDS[command](command === 'help' ? rest : expand(rest), clean, io)
    return 0
  } catch (error) {
    io.stderr(`gazeplotter: ${error instanceof Error ? error.message : String(error)}\n`)
    return error instanceof Unmatched ? 2 : 1
  }
}

