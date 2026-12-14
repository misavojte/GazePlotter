/**
 * `main` parses and validates the command line, then runs the command.
 * `bin.ts` wires it to the process so tests can run it in place.
 *
 *   commands/    the table of commands (index.ts), and set, inspect, run
 *   options.ts   the options and the rules of their values
 *   help.ts      help metrics, help operations, help capabilities
 *   load.ts      recordings in, `--do` operations applied
 *   entities.ts  participants, stimuli and AOIs asked for by name or selection
 */
import { parseArgs } from 'node:util'
import { didYouMean } from '$lib/data/analysis'
import { GAZEPLOTTER_VERSION } from '$lib/version'
import { COMMANDS, commandHelp, commandLines, usage, type Command, type CommandName } from './commands'
import { once, Unmatched, type Io } from './io'
import { expand } from './load'
import { LISTS, OPTIONS, hasValue, type Option, type Values } from './options'

export { expand }
export type { Io }

const isStudy = (path: string) => /\.gazeplotter$/i.test(path)

export async function main(argv: string[], io: Io): Promise<number> {
  io = once(io)
  try {
    // Not strict: unknown options are reported with every other problem.
    const { values, positionals, tokens } = parseArgs({
      args: argv,
      allowPositionals: true,
      tokens: true,
      strict: false,
      options: OPTIONS,
    })
    const [command, ...rest] = positionals
    // `run --help` says what run takes; alone, or after help, everything.
    if (values.help)
      return io.stdout(command && command !== 'help' && Object.hasOwn(COMMANDS, command) ? commandHelp(command as CommandName) : usage()), 0
    if (values.version) return io.stdout(`${GAZEPLOTTER_VERSION}\n`), 0
    if (!command) return io.stderr(usage()), 1

    // All problems at once, so one retry fixes them.
    const known: Command | undefined = Object.hasOwn(COMMANDS, command) ? COMMANDS[command as keyof typeof COMMANDS] : undefined
    const problems: string[] = []
    const given = new Set<string>()
    const unusable = new Set<string>()
    for (const token of tokens) {
      if (token.kind !== 'option') continue
      const { name, rawName } = token
      const option = Object.hasOwn(OPTIONS, name) ? OPTIONS[name as Option] : undefined
      const flaw = !option
        ? `Unknown option ${rawName}.${didYouMean(rawName, Object.keys(OPTIONS).map(o => `--${o}`))}`
        : known && !known.options.includes(name as Option)
          ? `${command} does not take --${name}` +
            (known.options.length > 0 ? ` (it takes ${known.options.map(o => `--${o}`).join(', ')}).` : '.')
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
    // An option with a flaw is treated as not given.
    const clean = Object.fromEntries(
      Object.entries(OPTIONS).map(([name, option]) => {
        const value = values[name]
        const fallback = 'default' in option ? option.default : undefined
        if (Array.isArray(value)) return [name, value.filter(item => typeof item === 'string')]
        return [name, unusable.has(name) || value === undefined ? fallback : value]
      })
    ) as Values
    if (!known)
      problems.unshift(`Unknown command ${command}.${didYouMean(command, Object.keys(COMMANDS))}\n${commandLines().trimEnd()}`)
    else {
      problems.push(...(known.check?.(clean) ?? []))
      // The study first, but for a help topic; files after it only where the command takes them.
      if (known.args !== 'topic' && problems.length === 0) {
        if (rest.length === 0 || !isStudy(rest[0]))
          problems.push(`${command} takes the study first: ${command} study.gazeplotter${known.args === 'study, files' ? ' <recordings...>' : ''}.`)
        else if (known.args === 'study' && rest.length > 1) problems.push(`${command} takes one study file and nothing after it.`)
        else if (rest.slice(1).some(isStudy)) {
          const other = rest.slice(1).find(isStudy)!
          problems.push(`set takes one study, the first argument; recordings follow it. To use the analysis of ${other}: --do ${other}; to copy it, copy the file.`)
        }
      }
    }
    if (problems.length > 0) throw new Error(`${problems.join('\n')} See --help.`)
    await known!.run(known!.args === 'topic' ? rest : expand(rest), clean, io)
    return 0
  } catch (error) {
    io.stderr(`gazeplotter: ${error instanceof Error ? error.message : String(error)}\n`)
    return error instanceof Unmatched ? 2 : 1
  }
}

