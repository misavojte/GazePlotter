import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { copyFile, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { main } from '../src/cli/gazeplotter'

// Runs the program in process, in this Node environment, which has no DOM.
expect(typeof document).toBe('undefined')

const GAZE = `Time,Participant,Stimulus,AOI
0,P1,Map_A,Region_1
1,P1,Map_A,Region_1
2,P1,Map_A,Region_2
3,P1,Map_A,
4,P2,Map_A,Region_1
5,P2,Map_A,Region_1
6,P1,Map_B,Region_1
7,P1,Map_B,Region_2
`

const call = async (argv: string[]) => {
  const out: string[] = []
  const err: string[] = []
  const notes: string[] = []
  // Notes point to the next step and are checked on their own; `err` is warnings and errors.
  const code = await main(argv, { stdout: s => out.push(s), stderr: s => (s.startsWith('note: ') ? notes : err).push(s) })
  return { code, out: out.join(''), err: err.join(''), notes: notes.join('') }
}

/**
 * The command line as it is typed: only `import` reads recordings, so a test that
 * names recordings for another command imports them first (with the options
 * `import` takes) and runs the command on the study that makes.
 */
const run = async (argv: string[]) => {
  const [command, ...rest] = argv
  const isRaw = (arg: string) => !arg.startsWith('--') && !/\.gazeplotter$/i.test(arg) && existsSync(arg)
  if (!['inspect', 'run'].includes(command) || !rest.some(isRaw)) return call(argv)
  const files: string[] = []
  const toImport: string[] = []
  const toCommand: string[] = []
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    const name = arg.split('=')[0]
    const takesValue = arg.startsWith('--') && !arg.includes('=') && !['--lenient', '--codebook', '--help', '--version'].includes(arg)
    if (['--analysis', '--prompt'].includes(name)) {
      toImport.push(arg)
      if (takesValue) toImport.push(rest[++i])
    } else if (isRaw(arg)) files.push(arg)
    else {
      toCommand.push(arg)
      if (takesValue && i + 1 < rest.length) toCommand.push(rest[++i])
      if (arg === '--lenient' && !toImport.includes(arg)) toImport.push(arg)
    }
  }
  const study = join(await mkdtemp(join(tmpdir(), 'gazeplotter-study-')), 'study.gazeplotter')
  const imported = await call(['set', study, ...files, ...toImport])
  if (imported.code !== 0) return imported
  const result = await call([command, study, ...toCommand])
  // What import says about the files (warnings, the design as read) comes first; that it wrote a file is the helper's.
  return { ...result, err: imported.err.replace(/^Wrote .*\n/m, '') + result.err, notes: imported.notes + result.notes }
}

/** A folder with the recording in it, and a writer for more files there. */
const study = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'gazeplotter-'))
  const file = async (name: string, content: unknown) => {
    const path = join(dir, name)
    await writeFile(path, typeof content === 'string' ? content : JSON.stringify(content))
    return path
  }
  const rec = await file('rec.csv', GAZE)
  const made = join(dir, 'made.gazeplotter')
  await call(['set', made, rec])
  return { dir, rec, made, file }
}

describe('cli', () => {
  it('prints usage, its version, and the catalog', async () => {
    const { code, err } = await run([])
    expect(code).toBe(1)
    expect(err).toContain('Usage:')
    const help = await run(['--help'])
    expect(help.code).toBe(0)
    expect(help.out.split('\n').length).toBeLessThanOrEqual(56)
    expect((await run(['--version'])).out).toMatch(/^\S+\n$/)

    const catalog = await run(['help', 'metrics'])
    expect(catalog.code).toBe(0)
    // A line a metric, not a JSON dump: the id, its unit and shape, a short description.
    expect(catalog.out).toMatch(/^absoluteTime +\S+ +\S+ +\S/m)
    expect(catalog.out.split('\n').length).toBeLessThan(60)
    // A metric in full says when its value is empty, or that it never is.
    const [det, count] = JSON.parse((await run(['help', 'metrics', 'rqaDet', 'fixationCount'])).out)
    expect(det.emptyWhen).toMatch(/^The sequence has fewer than 2 fixations .*, or no AOI recurs in it at all/)
    expect(count.emptyWhen).toBe('Never: what was not observed counts as 0.')
  })

  it('points to the other forms of a metric where the next step is taken', async () => {
    const { rec } = await study()
    const looked = (await run(['inspect', rec])).notes
    expect(looked).toContain('run <study> --metrics scalar --format wide')
    // Worded for any table; a value per AOI pair suggests one number per trial first.
    const pairs = await run(['run', rec, '--metrics', 'transitionCount'])
    expect(pairs.notes).toContain('note: each metric is computed in one form. help metrics <metric> lists the others it takes')
    expect(pairs.notes).toContain('summed, averaged, or picked to one number per trial')
    expect((await run(['run', rec, '--metrics', 'rqaRec'])).notes).not.toContain('per AOI pair')
    // `scalar`: one number per trial, the starter totals and trial duration among them, with no ids to look up.
    const trials = await run(['run', rec, '--metrics', 'scalar', '--format', 'wide'])
    expect(trials.code).toBe(0)
    const [header, p1a] = trials.out.split('\n')
    expect(header).toContain(',trialDuration,')
    expect(header).toContain(',transitionCount-visit-total,returnCount-visit-total,')
    expect(header).not.toContain('Region_1')
    expect(header).not.toContain('windowed')
    expect(trials.notes).toMatch(/note: scalar takes the \d+ instances giving one number per trial and leaves out \d+ /)
    const column = (name: string) => p1a.split(',')[header.split(',').indexOf(name)]
    // P1 on Map_A: samples at 0-3 ms; visits Region_1, Region_2, then off every AOI: 2 switches, no return.
    expect(column('trialDuration')).toBe('3')
    expect(column('transitionCount-visit-total')).toBe('2')
    expect(column('returnCount-visit-total')).toBe('0')
    // Within a time range, the length of the range the recording covers.
    expect((await run(['run', rec, '--metrics', 'trialDuration', '--start', '1'])).out).toContain('0,P1,Map_A,trialDuration,ms,2\n')
    expect((await run(['run', rec, '--metrics', 'scalar,visitCount'])).err).toContain('scalar stands alone')
  })

  it('starts the time range at an event, per trial, and says which trials lack it', async () => {
    const { dir, file } = await study()
    // P1: Region_1 0–20 ms, Region_2 30–50 ms, "Task start" at 25 ms. P2 has no Task start.
    const rec = await file(
      'trial.csv',
      'Time,Participant,Stimulus,AOI\n0,P1,S,Region_1\n10,P1,S,Region_1\n20,P1,S,Region_1\n30,P1,S,Region_2\n40,P1,S,Region_2\n50,P1,S,Region_2\n' +
        '0,P2,S,Region_2\n10,P2,S,Region_2\n20,P2,S,Region_1\n30,P2,S,Region_1\n'
    )
    const events = await file('events.csv', 'stimulus,participant,eventName,start,duration\nS,P1,Task start,25,0\nS,P1,Task start,45,10\n')
    // Event rows of a participant with no gaze rows: one warning for them, not one per row.
    const strays = await file(
      'strays.csv',
      'stimulus,participant,eventName,start,duration\nS,P9,Task start,1,0\nS,P9,Task start,2,0\nS,P9,Task start,3,0\n'
    )
    const stray = await run(['run', rec, strays, '--metrics', 'timeToFirstFixation'])
    expect(stray.err.match(/Participant "P9"/g)).toHaveLength(1)
    expect(stray.err).toContain('Participant "P9" not found, 3 event rows skipped')
    const ttff = (...range: string[]) => run(['run', rec, events, '--metrics', 'timeToFirstFixation', ...range])
    const fromEvent = await ttff('--start', 'Task start', '--out', join(dir, 'ev.csv'))
    expect(fromEvent.code).toBe(0)
    const table = await readFile(join(dir, 'ev.csv'), 'utf8')
    // Counted from 25 ms: Region_2 at 30 ms is 5 ms away. P2 has no window, so no rows.
    expect(table).toContain('0,P1,S,Region_2,timeToFirstFixation,ms,5\n')
    expect(table).not.toContain(',P2,')
    // The console says a range was applied, and to how many trials, without the run record.
    expect(fromEvent.notes).toContain('note: time range t ≥ Task start applied to 1 of 2 trials')
    expect(fromEvent.notes).toContain('note: 1 trials lack an event the time range needs (no Task start), so the table leaves them out')
    const record = JSON.parse(await readFile(join(dir, 'ev.run.json'), 'utf8'))
    expect(record.noTimeRange).toEqual([{ participant: 'P2', stimulus: 'S', reason: 'no Task start' }])
    expect(record.timeRange).toBe('t ≥ Task start')
    // An offset moves the start: 5 ms before the event is 20 ms, so Region_2 is 10 ms away.
    expect((await ttff('--start', 'Task start-5')).out).toContain('0,P1,S,Region_2,timeToFirstFixation,ms,10\n')
    // "#2" picks the second occurrence (45–55 ms), ":end" its end; the run record words the window.
    const second = await ttff('--start', 'Task start#2:end-5', '--out', join(dir, 'ev2.csv'))
    expect(second.code).toBe(0)
    expect(JSON.parse(await readFile(join(dir, 'ev2.run.json'), 'utf8')).timeRange).toBe('t ≥ 2nd Task start offset − 5 ms')
    expect((await ttff('--start', 'Task start#0')).err).toContain('--start is ms from time 0 or an event')
    // Names are checked against the files' event channels.
    const typo = await ttff('--start', 'Task strat')
    expect(typo.code).toBe(2)
    expect(typo.err).toContain('--start: no event Task strat.')
    const noEvents = await run(['run', rec, '--metrics', 'timeToFirstFixation', '--start', 'Task start'])
    expect(noEvents.err).toContain('these files have no event data; add the event files to the same command')
    expect((await run(['run', rec, '--metrics', 'visitCount', '--start', '-5'])).err).toContain('--start is ms from time 0 or an event')
  })

  it('measures time to first fixation from the start of the time range', async () => {
    const { file } = await study()
    // P1 looks at Region_1 from 0 to 20 ms, at Region_2 from 30 ms.
    const rec = await file('ttf.csv', 'Time,Participant,Stimulus,AOI\n0,P1,S,Region_1\n10,P1,S,Region_1\n20,P1,S,Region_1\n30,P1,S,Region_2\n40,P1,S,Region_2\n')
    const ttff = async (...range: string[]) =>
      (await run(['run', rec, '--metrics', 'timeToFirstFixation', ...range])).out
    expect(await ttff()).toContain(',Region_2,timeToFirstFixation,ms,30\n')
    // From 5 ms: Region_2 is 25 ms away, and Region_1, already looked at, is 0.
    const later = await ttff('--start', '5')
    expect(later).toContain(',Region_2,timeToFirstFixation,ms,25\n')
    expect(later).toContain(',Region_1,timeToFirstFixation,ms,0\n')
  })

  it('inspects, exports a table with its analysis and run record, and names mistakes', async () => {
    const { dir, rec } = await study()

    // A `*` in a file name is expanded here, for shells that do not.
    const made = join(dir, 'star.gazeplotter')
    expect((await run(['set', made, join(dir, 're*.csv')])).code).toBe(0)
    const seen = await run(['inspect', made])
    expect(seen.code).toBe(0)
    expect(JSON.parse(seen.out).participants).toEqual(['P1', 'P2'])
    // An instance the table cannot hold as it is says so.
    const instances = JSON.parse((await run(['inspect', rec])).out).metrics as { id: string; table?: false }[]
    expect(instances.find(m => m.id === 'movementCount')?.table).toBe(false)
    expect(instances.find(m => m.id === 'visitCount-any')).toEqual({ id: 'visitCount-any', shape: 'scalar' })

    const out = join(dir, 'metrics.csv')
    const wrote = await run(['run', rec, '--metrics', 'all', '--out', out, '--codebook', '--format', 'wide', '--participants', 'P1,P2'])
    expect(wrote.code).toBe(0)
    expect(wrote.err).toMatch(/^warning: left out \d+ instances this table cannot hold: .*\nWrote \d+ rows/)
    const table = await readFile(out, 'utf8')
    expect(table.startsWith('Participant_ID')).toBe(true)
    expect(table.endsWith('\n') && !table.endsWith('\n\n')).toBe(true)
    expect((await readFile(join(dir, 'metrics-codebook.csv'), 'utf8')).startsWith('Metric,Metric_ID')).toBe(true)
    const record = JSON.parse(await readFile(join(dir, 'metrics.run.json'), 'utf8'))
    expect(record.inputs[0].name).toBe('rec.csv')
    expect(record.inputs[0].sha256).toHaveLength(64)
    expect(record.study.sha256).toHaveLength(64)
    expect(record.participants).toEqual(['P1', 'P2'])
    expect(record.notApplied).toEqual([])
    // A trial with no fixation has no rows: said, and listed in the run record.
    expect(record.emptyTrials).toEqual([{ participant: 'P2', stimulus: 'Map_B' }])
    expect(wrote.notes).toContain('note: 1 of 4 trials (participant × stimulus) have no fixation, so the table leaves them out; ')
    expect(wrote.notes).toContain('metrics.run.json lists them as emptyTrials')

    const unchosen = await run(['run', rec])
    expect(unchosen.code).toBe(1)
    expect(unchosen.err).toContain('Say which metrics to compute')
    expect(unchosen.err).toContain('absoluteTime')

    // The run record holds the command that repeats the run, options included.
    const some = join(dir, 'some.csv')
    await run(['run', rec, '--metrics', 'fixationCount-any,Recurrence rate', '--stimuli', 'Map_A', '--end', '3', '--out', some])
    const rerun: string[] = JSON.parse(await readFile(join(dir, 'some.run.json'), 'utf8')).rerun
    expect(rerun.slice(-2)).toEqual(['--stimuli=Map_A', '--end=3'])
    expect((await run(rerun)).out).toBe(await readFile(some, 'utf8'))
    // Also for a run that went on leniently, in the wide layout, with a decimal comma.
    const loose = join(dir, 'loose.csv')
    const lenient = ['--metrics', 'relativeTime,nope', '--participants', 'P1,Ghost', '--lenient', '--format', 'wide', '--decimal', ',']
    expect((await run(['run', rec, ...lenient, '--out', loose])).code).toBe(0)
    const again = await run(JSON.parse(await readFile(join(dir, 'loose.run.json'), 'utf8')).rerun)
    expect(again.code).toBe(0)
    expect(again.out).toBe(await readFile(loose, 'utf8'))
    // No Any_Fixation column: a share of the whole is 100 % by definition.
    expect(again.out).toContain('0,P1,Map_A,100,0,0\n')
    // With `all`, a metric is named by its instance id, never by a label that others share.
    const every = await run(['run', rec, '--metrics', 'all'])
    const all = every.out
    expect(all).toContain(',fixationCount-any,count,')
    expect(all).not.toContain('Fixation count')
    // `all` leaves the time series out, as the app's export does, and says so; by name they come.
    expect(all).not.toContain('Window_Start')
    expect(every.notes).toMatch(/note: all leaves out \d+ windowed instances .*fixationCount-any-windowed.*Name them in --metrics/)
    // No partial window is ever computed, so a recording longer than one (500 ms).
    const long = join(dir, 'long.csv')
    await writeFile(long, GAZE.replace(/^(\d+),/gm, (_, t) => `${Number(t) * 500},`))
    const named = await run(['run', long, '--metrics', 'fixationCount-any-windowed'])
    expect(named.err).toBe('')
    expect(named.out).toContain('Window_Start')
    // A recording the study was made from is never written over.
    expect((await run(['run', rec, '--metrics', 'visitCount', '--out', rec])).err).toContain('a recording this study was made from')
    expect(await readFile(rec, 'utf8')).toBe(GAZE)
    const nowhere = await run(['run', rec, '--metrics', 'visitCount', '--out', join(dir, 'missing', 'x.csv')])
    expect(nowhere.code).toBe(1)
    expect(nowhere.err).toMatch(/x\.csv: cannot write there \(ENOENT\)/)
  })

  it('refuses what it does not know, and says what is near', async () => {
    const { rec, made } = await study()
    const error = async (...argv: string[]) => {
      const { code, err, out } = await call(argv)
      expect(code).toBe(1)
      expect(out).toBe('')
      return err
    }
    expect(await error('run', made, '-x')).toBe('gazeplotter: Unknown option -x. See --help.\n')
    // Every mistake in the options at once.
    expect(
      await error('run', made, '--metrics', 'a', '--metrics', 'b', '--fromat', 'wide', '--out', '', '--lenient', '--lenient')
    ).toBe(
      'gazeplotter: --metrics is given twice. List its values in one, comma-separated.\n' +
        'Unknown option --fromat. Did you mean --format, --prompt?\n' +
        '--out needs a value.\n' +
        '--lenient is given twice. See --help.\n'
    )
    expect(await error('run', made, '--metrics', 'all', '--format', 'csv', '--start', 'soon', '--end', '-5', '--decimal', ';')).toBe(
      'gazeplotter: --format is long or wide, not csv.\n' +
        '--decimal is . or , not ;\n' +
        '--end is ms from time 0 or an event with an offset ("Task start+200"), not -5. See --help.\n'
    )
    // An option and a value are not taken for one another.
    expect(await error('run', made, '--metrics', ',', '--lenient=false', '--out', '--codebook', '--bogus', '--format', 'csv', '--start', '5', '--end', '3')).toBe(
      'gazeplotter: --metrics needs a value.\n' +
        '--lenient takes no value.\n' +
        '--out needs a value.\n' +
        'Unknown option --bogus.\n' +
        '--format is long or wide, not csv.\n' +
        '--end 3 is not after --start 5. See --help.\n'
    )
    expect(await error('set', 'x.gazeplotter', rec, '--prompt', 'x')).toBe('gazeplotter: --prompt is id=value, not x. See --help.\n')
    const seconds = await call(['run', made, '--metrics', 'visitCount', '--end', '8'])
    expect(seconds.code).toBe(0)
    expect(seconds.err).toBe('warning: --end 8 is 8 milliseconds; for 8 seconds write 8000\n')
    // An option left without its value at the end of the line is said once.
    expect(await error('set', 'x.gazeplotter', rec, '--prompt')).toBe('gazeplotter: --prompt needs a value. See --help.\n')
    expect(await error('run', made, '--metrics', 'all', '--format=', '--out', '.csv', '--start')).toBe(
      'gazeplotter: --format needs a value.\n--start needs a value.\n--out is a file name, not .csv. See --help.\n'
    )
    expect(await error('runn', made, '--bogus')).toBe(
      'gazeplotter: Unknown command runn. Did you mean run?\n' +
        '  gazeplotter set     <study> [files...]  Make the study from recordings, or change it: the one command that writes and reads recordings\n' +
        '  gazeplotter inspect <study>             Participants, stimuli, AOIs, events, metrics, and the history of the study (JSON)\n' +
        '  gazeplotter run     <study>             The metrics table (CSV)\n' +
        '  gazeplotter help    [metrics [word]]    This text; the metric library, a line each, or the metrics of a word in full\n' +
        'Unknown option --bogus. See --help.\n'
    )
    for (const member of ['constructor', 'toString', '__proto__'])
      expect(await error(member, made)).toContain(`Unknown command ${member}.`)
    expect(await error('run', made, '--metric', 'all')).toBe(
      'gazeplotter: Unknown option --metric. Did you mean --metrics? See --help.\n'
    )
    const command = await error('runn', made)
    expect(command).toContain('Unknown command runn. Did you mean run?')
    expect(command.split('\n').length).toBeLessThan(9)
    expect(await error('inspect', made, '--metrics', 'all')).toBe(
      'gazeplotter: inspect does not take --metrics. See --help.\n'
    )
    expect(await error('help', '--format', 'wide')).toBe('gazeplotter: help does not take --format. See --help.\n')
    expect(await error('run', made, '--metrics', 'all', '--codebook')).toContain('--codebook needs --out')
    expect(await error('inspect')).toBe('gazeplotter: inspect takes the study first: inspect study.gazeplotter. See --help.\n')
    // Only set reads recordings; the others say so, and how to make a study.
    expect(await error('inspect', rec)).toContain('inspect takes the study first: inspect study.gazeplotter')
    expect(await error('run', rec, '--metrics', 'all')).toContain('run takes the study first')
    expect(await error('inspect', made, rec)).toContain('inspect takes one study file and nothing after it')
    expect(await error('set', 'x.gazeplotter', 'nowhere.csv')).toBe('gazeplotter: nowhere.csv: no such file, or it cannot be read\n')
    expect(await error('set', 'x.gazeplotter', 'nowhere*.csv')).toBe('gazeplotter: nowhere*.csv: no file matches\n')
    // A pattern that matches no file does not hide what else is wrong.
    expect(await error('set', 'x.gazeplotter', 'nowhere*.csv', '--bogus')).toBe('gazeplotter: Unknown option --bogus. See --help.\n')
    expect(await error('help', 'metrics', 'nope1', 'nope2')).toBe('gazeplotter: No base metric like nope1.\nNo base metric like nope2.\n')
    // PowerShell also splits such JSON at a space: the hint comes before the stray "file" is looked for.
    expect(await error('set', 'x.gazeplotter', rec, '--analysis', '{schema:1,renames:{stimuli:[{from:S1,to:T', '1}]}}')).toContain(
      'a shell may have taken its quotes out or split it at a space'
    )
    // Also when the piece left behind holds a `*`, and when the quotes were escaped.
    expect(await error('set', 'x.gazeplotter', rec, '--analysis', '{schema:1,renames:{aois:{*:[{from:Logo', '*,to:Logo}]}}}')).toContain(
      'a shell may have taken its quotes out or split it at a space'
    )
    expect(await error('set', 'x.gazeplotter', rec, '--analysis', '{"schema":1,"renames":{"stimuli":[{"from":"S1","to":"T', '1"}]}}')).toContain(
      'a shell may have taken its quotes out or split it at a space'
    )
    // As PowerShell passes inline JSON: without its quotes.
    expect(await error('set', 'x.gazeplotter', rec, '--analysis', '{schema: 1}')).toMatch(
      /^gazeplotter: --analysis: .*; a shell may have taken its quotes out or split it at a space: pass a file, or write \\" for each "\n$/
    )
    expect(await error('run', made, '--metrics', 'all', '--out', 'sub/')).toContain('--out is a file name, not sub/.')
    expect(await error('set', 'x.gazeplotter', rec, '--analysis', '{"schema": 1,')).toContain('--analysis: ')
  })

  it('computes a base metric by its catalog id, and says why a metric does not fit', async () => {
    const { rec } = await study()

    // The Metric column carries the name that was asked by.
    const base = await run(['run', rec, '--metrics', 'transitionSimilarity,absoluteTime,Recurrence rate,'])
    expect(base.code).toBe(0)
    expect(new Set(base.out.trim().split('\n').slice(1).map(row => row.split(',').at(-3)))).toEqual(
      new Set(['transitionSimilarity', 'absoluteTime', 'Recurrence rate'])
    )
    // Everything wrong with the request at once: metrics, participants, stimuli.
    const wrong = await run([
      'run', rec, '--participants', 'P9', '--format', 'wide',
      '--metrics', 'nope,transitonCount,Visit count,movementCount,eventCount,fixationCount-any-windowed,rqaRec,Recurrence rate',
    ])
    expect(wrong.code).toBe(2)
    expect(wrong.out).toBe('')
    expect(wrong.err).toBe(
      'gazeplotter: could not apply, so nothing was computed:\n' +
        '  no participant P9. Did you mean P1, P2?\n' +
        '  no metric nope. inspect lists the instances; help metrics <word> finds base metrics by a word of their name.\n' +
        '  no metric transitonCount. Did you mean transitionCount?\n' +
        '  metric label Visit count is ambiguous: visitCount, visitCount-any\n' +
        '  metric movementCount gives category-vector, which the table does not hold; help metrics movementCount lists its projections\n' +
        '  metric eventCount needs event data, which these files do not have\n' +
        '  metric fixationCount-any-windowed is cut into time windows, which only --format long holds\n' +
        '  metric Recurrence rate is rqaRec again\n' +
        '--lenient goes on without these.\n'
    )
  })

  it('takes names, selections, and patterns for participants and stimuli', async () => {
    const { rec, file } = await study()
    const rows = async (...argv: string[]) => {
      const { code, out } = await run(['run', rec, '--metrics', 'fixationCount-any', ...argv])
      expect(code).toBe(0)
      return out.trim().split('\n').slice(1).map(row => row.split(',').slice(1, 3).join(' '))
    }
    // P2 has no fixation on Map_B: not recorded there, so no row of zeros.
    expect(await rows()).toEqual(['P1 Map_A', 'P2 Map_A', 'P1 Map_B'])
    expect(await rows('--stimuli', 'Map_*', '--participants', 'P1')).toEqual(['P1 Map_A', 'P1 Map_B'])
    const groups = await file('groups.json', {
      schema: 1,
      selections: { participants: [{ name: 'First', members: ['P1'] }] },
    })
    expect(await rows('--analysis', groups, '--participants', 'First,P2', '--stimuli', '*_A')).toEqual([
      'P1 Map_A',
      'P2 Map_A',
    ])
    // Inline, for a one-off.
    expect(await rows('--analysis', '{"schema": 1, "renames": {"stimuli": [{"from": "Map_A", "to": "A"}]}}', '--stimuli', 'A')).toEqual(['P1 A', 'P2 A'])

    const ghost = await run(['run', rec, '--metrics', 'all', '--participants', 'P1,Ghost,P3'])
    expect(ghost.code).toBe(2)
    expect(ghost.out).toBe('')
    expect(ghost.err).toBe(
      'gazeplotter: could not apply, so nothing was computed:\n' +
        '  no participant Ghost. There is P1, P2.\n  no participant P3. Did you mean P1, P2?\n' +
        '--lenient goes on without these.\n'
    )
    const lenient = await run(['run', rec, '--metrics', 'fixationCount-any', '--participants', 'P1,Ghost', '--lenient'])
    expect(lenient.code).toBe(0)
    expect(lenient.err).toBe('warning: went on without:\n  no participant Ghost. There is P1, P2.\n')
    expect(lenient.out).toContain(',P1,Map_A,')

    const none = await run(['run', rec, '--metrics', 'all', '--participants', 'P2', '--stimuli', 'Map_B'])
    expect(none.code).toBe(2)
    expect(none.err).toMatch(/^warning: left out .*\ngazeplotter: the table has no rows\n$/)
    const empty = await run(['run', rec, '--metrics', 'visitCount', '--participants', 'P2', '--stimuli', 'Map_B', '--lenient'])
    expect(empty.code).toBe(0)
    expect(empty.err).toBe('warning: the table has no rows\n')
    // A selection without members is said to be one, and a missing stimulus brings no false report with it.
    const hollow = await file('hollow.json', {
      schema: 1,
      selections: { participants: [{ name: 'Nobody', members: [] }] },
      metrics: [{ id: 'r1', baseId: 'visitCount', projection: { kind: 'pick-aoi', aoiRef: { by: 'name', name: 'Region_1' } } }],
    })
    expect((await run(['run', rec, '--analysis', hollow, '--participants', 'Nobody', '--stimuli', 'Ghost'])).err).toBe(
      'gazeplotter: could not apply, so nothing was computed:\n' +
        '  selection Nobody has no participants\n  no stimulus Ghost. There is Map_A, Map_B.\n' +
        '--lenient goes on without these.\n'
    )
  })

  it('details metrics by id or by a word with help metrics', async () => {
    const detail = await run(['help', 'metrics', 'transitionProbability', 'fixated'])
    expect(detail.code).toBe(0)
    const [probability, fixated] = JSON.parse(detail.out)
    expect(probability.params.map((p: { id: string }) => p.id)).toEqual(['mode', 'step', 'skip_no_aoi'])
    expect(probability.example.baseId).toBe('transitionProbability')
    // A word that is in no id or label is looked for in parameters, search tags and descriptions.
    const ids = async (word: string) => (JSON.parse((await run(['help', 'metrics', word])).out) as { id: string }[]).map(m => m.id)
    expect(await ids('coverage')).toEqual(['fixatedAoiCount'])
    expect(await ids('skip_no')).toContain('returnCount')
    expect(await ids('skip_no')).toContain('transitionCount')
    expect(fixated.projections.length).toBeGreaterThan(1)
    // One entry for a kind that takes a reducer, with the reducers it takes.
    expect(fixated.projections.filter((p: { reducers?: string[] }) => p.reducers)).toEqual([
      expect.objectContaining({ projection: { kind: 'aggregate-aoi', reducer: 'max' }, reducers: ['max', 'min'] }),
    ])
    // A list of plain values stays on one line, whatever its length.
    expect(detail.out).toContain('"options": ["fixation", "visit"]')

    const dwell = JSON.parse((await run(['help', 'metrics', 'dwell'])).out).map((m: { id: string }) => m.id)
    expect(dwell).toContain('absoluteTime')
    expect(dwell).toContain('relativeTime')

    const unknown = await run(['help', 'metrics', 'fixatedd'])
    expect(unknown.code).toBe(1)
    expect(unknown.err).toContain('No base metric like fixatedd. Did you mean fixated?')
  })

  it('applies a hand-written Analysis at import, and replays a study onto recordings', async () => {
    const { dir, rec, file } = await study()

    const grouped = await file('study.json', {
      schema: 1,
      renames: { aois: { '*': [{ from: 'Region_*', to: 'Region' }] } },
      metrics: [{ id: 'dwell', baseId: 'absoluteTime' }],
    })
    const merged = await run(['run', rec, '--metrics', 'all', '--analysis', grouped])
    expect(merged.code).toBe(0)
    expect(merged.err).toBe('')
    const aois = new Set(merged.out.trim().split('\n').slice(1).map(row => row.split(',')[3]))
    expect([...aois].sort()).toEqual(['Any_Fixation', 'No_AOI', 'Region'])
    expect(merged.out).toContain('0,P1,Map_A,Region,dwell,ms,1')

    // The study logs the Analysis as it was given: the history alone repeats the change.
    const first = join(dir, 'first.gazeplotter')
    expect((await run(['set', first, rec, '--analysis', grouped])).code).toBe(0)
    const history = JSON.parse((await run(['inspect', first])).out).history
    expect(history).toHaveLength(1)
    expect(history[0].analysis.renames).toEqual({ aois: { '*': [{ from: 'Region_*', to: 'Region' }] } })

    // Without `metrics` in the Analysis, the choice is still asked for.
    const renamesOnly = await file('renames.json', { schema: 1, renames: { stimuli: [{ from: 'Map_A', to: 'A' }] } })
    expect((await run(['run', rec, '--analysis', renamesOnly])).err).toContain('Say which metrics')
    expect((await run(['run', rec, '--analysis', renamesOnly, '--metrics', 'visitCount'])).out).toContain(',A,')
    // With `metrics`, the starter instances and the base metrics can still be asked for by id.
    const more = await run(['run', rec, '--analysis', grouped, '--metrics', 'dwell,visitCount-any,rqaRec'])
    expect(more.code).toBe(0)
    expect(more.out).toContain('0,P1,Map_A,,visitCount-any,count,2')
  })

  it('computes nothing over less than was asked for, unless told to', async () => {
    const { dir, rec, file } = await study()
    const flawed = await file('flawed.json', {
      schema: 1,
      selection: {},
      metrics: [
        { id: 'ok', baseId: 'visitCount' },
        { id: 'sum', baseId: 'visitCount', params: { mode: 1 }, projection: { kind: 'aggregate-aoi', reducer: 'sum' } },
        { id: 'types', baseId: 'movementCount' },
        { id: 'gone', baseId: 'visitCount', projection: { kind: 'pick-aoi', aoiRef: { by: 'name', name: 'Region_9' } } },
        { id: 'partly', baseId: 'visitCount', projection: { kind: 'pick-aoi', aoiRef: { by: 'name', name: 'Region_2' } } },
      ],
    })
    const out = join(dir, 'flawed.csv')
    const refused = await run(['run', rec, '--metrics', 'all', '--analysis', flawed, '--out', out])
    expect(refused.code).toBe(2)
    expect(refused.err).toBe(
      'gazeplotter: could not apply, so nothing was computed:\n' +
        '  unknown field selection\n' +
        '  metric sum: no parameter mode (it has none)\n' +
        '  metric sum: Reducer "sum" across AOIs is biased by the AOI segmentation; only the extremes (max/min) are offered; ' +
        'visitCount accepts identity-aoi-vector, pick-aoi, pick-any-fixation, aggregate-aoi (max, min)\n' +
        '--lenient goes on without these.\n'
    )
    await expect(readFile(out, 'utf8')).rejects.toThrow()

    const lenient = await run(['run', rec, '--metrics', 'all', '--analysis', flawed, '--out', out, '--lenient', '--stimuli', 'Map_A'])
    expect(lenient.code).toBe(0)
    expect(lenient.err).toContain('warning: went on without:\n  unknown field selection\n')
    expect(lenient.err).toContain('warning: left out 1 instances this table cannot hold: types')
    expect(lenient.err).toContain('  metric gone: no AOI Region_9. Did you mean Region_1, Region_2?\n')
    const record = JSON.parse(await readFile(join(dir, 'flawed.run.json'), 'utf8'))
    expect(record.metrics).toEqual(['ok', 'partly'])
    expect(record.leftOut).toEqual(['types'])
    expect(record.notApplied).toHaveLength(1)

    // An AOI of another stimulus than the ones chosen is no mistake: the value is empty there.
    const face = '{"schema": 1, "renames": {"aois": {"Map_A": [{"from": "Region_2", "to": "Face"}]}}, "metrics": [{"id": "face", "baseId": "visitCount", "projection": {"kind": "pick-aoi", "aoiRef": {"by": "name", "name": "Face"}}}]}'
    const other = await run(['run', rec, '--metrics', 'all', '--analysis', face, '--stimuli', 'Map_B'])
    expect(other.code).toBe(0)
    expect(other.err).toContain('warning: face names an AOI')
    expect(other.out).toContain('0,P1,Map_B,face,count,\n')
    expect((await run(['run', rec, '--metrics', 'all,visitCount'])).err).toContain('  all stands alone: it is a set of instances, not one of a list')
    expect((await run(['run', rec, '--metrics', 'ALL,'])).code).toBe(0)
    // A missing choice of metrics does not hide a name that matches nothing.
    const ghost = await run(['run', rec, '--participants', 'Ghost'])
    expect(ghost.code).toBe(2)
    expect(ghost.err).toContain('  no participant Ghost.')
    // A rename is written from the name in the file; the name a workspace gives is pointed back to it.
    const demo = join(__dirname, '../static/data/demo.gazeplotter')
    const copyDemo = async (name: string) => {
      const copy = join(dir, name + '.gazeplotter')
      await copyFile(demo, copy)
      return copy
    }
    const renamed = await run(['set', await copyDemo('renamed'), '--analysis', '{"schema": 1, "renames": {"stimuli": [{"from": "Promo video", "to": "Promo"}]}}'])
    expect(renamed.err).toContain('  no stimulus Promo video: that is the new name of Video; rename from Video\n')
    // A group of AOIs is told all its sources, also for a pattern.
    const group = await run(['set', await copyDemo('group'), '--analysis', '{"schema": 1, "renames": {"aois": {"Yarbus Free viewing": [{"from": "Women f*", "to": "W"}]}}}'])
    expect(group.err).toMatch(/no AOI Women f\* in Yarbus Free viewing: that is the new name of Maid-head, .*; rename from each of them\n/)

    // An AOI is found by its name as written.
    const padded = '{"schema": 1, "metrics": [{"id": "p", "baseId": "visitCount", "projection": {"kind": "pick-aoi", "aoiRef": {"by": "name", "name": " Region_1 "}}}]}'
    expect((await run(['run', rec, '--metrics', 'all', '--analysis', padded])).err).toContain('  metric p: no AOI  Region_1 . Did you mean Region_1')
    // Two selections of one name: asked for by that name, neither is taken.
    const twice = '{"schema": 1, "selections": {"participants": [{"name": "A", "members": ["P1"]}, {"name": "A", "members": ["P2"]}]}}'
    const neither1 = await run(['run', rec, '--analysis', twice, '--metrics', 'visitCount', '--participants', 'A', '--lenient'])
    expect(neither1.err).toContain('  2 participant selections are named A: which is meant cannot be told\n')
    // Not asked for by name, they are in nobody's way.
    expect((await run(['run', rec, '--analysis', twice, '--metrics', 'visitCount'])).code).toBe(0)

    // One row per item of --participants: the mean across its participants, with N and SD.
    const groups = '{"schema": 1, "selections": {"participants": [{"name": "Pair", "members": ["P1", "P2"]}]}, "metrics": [{"id": "n", "baseId": "fixationCount", "projection": {"kind": "pick-any-fixation"}}, {"id": "total", "baseId": "fixationCount", "reduction": "sum", "projection": {"kind": "pick-any-fixation"}}]}'
    const each = await run(['run', rec, '--metrics', 'all', '--analysis', groups, '--participants', 'P1,P2'])
    const table = (text: string) => text.trim().split('\n').map(line => line.split(','))
    const perParticipant = table(each.out)
    const value = (name: string, stimulus: string, metric: string) =>
      Number(perParticipant.find(r => r[1] === name && r[2] === stimulus && r[3] === metric)?.at(-1))
    const summary = await run(['run', rec, '--metrics', 'all', '--analysis', groups, '--participants', 'Pair,P1', '--per', 'selection'])
    expect(summary.code).toBe(0)
    const rows = table(summary.out)
    expect(rows[0]).toEqual(['Selection', 'Stimulus', 'Metric', 'Unit', 'Reduction', 'Value', 'N', 'SD'])
    const stimulus = rows[1][1]
    const [a, b] = [value('P1', stimulus, 'n'), value('P2', stimulus, 'n')]
    const row = (selection: string, metric: string) => rows.find(r => r[0] === selection && r[1] === stimulus && r[2] === metric)!
    expect(row('Pair', 'n')[4]).toBe('mean')
    expect(Number(row('Pair', 'n')[5])).toBeCloseTo((a + b) / 2)
    expect(row('Pair', 'n')[6]).toBe('2')
    expect(Number(row('Pair', 'n')[7])).toBeCloseTo(Math.abs(a - b) / Math.SQRT2)
    expect(row('Pair', 'total').slice(4, 6)).toEqual(['sum', String(a + b)])
    expect(row('P1', 'n').slice(4)).toEqual(['mean', String(a), '1', ''])
    // A duration can only be averaged: a sum of it is not given as a mean under another name.
    const summed = '{"schema": 1, "metrics": [{"id": "d", "baseId": "fixationDuration", "reduction": "sum", "projection": {"kind": "pick-any-fixation"}}]}'
    const noSum = await run(['run', rec, '--metrics', 'all', '--analysis', summed, '--per', 'selection'])
    expect(noSum.code).toBe(2)
    expect(noSum.err).toContain('  metric d: reduction sum does not apply to fixationDuration, which can only be averaged\n')
    expect((await run(['run', rec, '--metrics', 'all', '--analysis', summed])).code).toBe(0)
    // An item asked for twice is one item; every instance is asked for, and those between participants are left out, said.
    const twiceAsked = await run(['run', rec, '--metrics', 'all', '--analysis', groups, '--participants', 'Pair,Pair', '--per', 'selection'])
    expect(table(twiceAsked.out).filter(r => r[0] === 'Pair' && r[1] === stimulus && r[2] === 'n').length).toBe(1)
    const every = await run(['run', rec, '--metrics', 'all', '--per', 'selection'])
    expect(every.code).toBe(0)
    expect(every.err).toMatch(/warning: left out \d+ instances this table cannot hold: .*participantPairSimilarity/)
    // It is a long table, and a metric between participants has no value for one selection.
    expect((await run(['run', rec, '--metrics', 'visitCount', '--per', 'selection', '--format', 'wide'])).err).toContain(
      '--per selection needs --format long'
    )
    expect((await run(['run', rec, '--metrics', 'visitCount', '--per', 'group'])).err).toContain(
      '--per is participant or selection, not group.'
    )

    // An AOI that only some stimuli have is a warning: its value is empty there.
    const partly = await run(['run', rec, '--analysis', flawed, '--lenient', '--metrics', 'partly', '--participants', 'P2'])
    expect(partly.code).toBe(0)
    expect(partly.out).toContain(',P2,Map_A,partly,count,0\n')

    const notes = await file('notes.json', { notes: [] })
    const neither = await run(['run', rec, '--analysis', notes])
    expect(neither.code).toBe(1)
    expect(neither.err).toContain('notes.json is not an Analysis (JSON with design, renames, selections, noAoi, metrics)')
    const broken = await file('broken.json', '{"schema": 1,')
    expect((await run(['run', rec, '--analysis', broken])).err).toMatch(/^gazeplotter: broken\.json: .*JSON/)
    // Every value of the wrong type at once, each with its place.
    const shape = await file('shape.json', {
      schema: 1,
      renames: { stimuli: { Map_A: 'A' } },
      selections: { participants: [{ name: 'X', members: 'P1' }] },
      metrics: 'visitCount',
    })
    expect((await run(['inspect', rec, '--analysis', shape])).err).toBe(
      'gazeplotter: Analysis: renames.stimuli must be a list, not {"Map_A":"A"}\n' +
        'Analysis: selections.participants[0].members must be a list, not "P1"\n' +
        'Analysis: metrics must be a list, not "visitCount"\n'
    )
    // A mistyped field is named even when it leaves the run without metrics.
    const typo = await run(['run', rec, '--analysis', '{"schema": 1, "metric": [{"baseId": "visitCount"}]}'])
    expect(typo.code).toBe(2)
    expect(typo.err).toContain('  unknown field metric\n')
    expect((await run(['inspect', rec, '--analysis', '{"schema": 1, "metric": []}'])).code).toBe(2)
    expect((await run(['set', join(dir, 'typo.gazeplotter'), rec, '--analysis', '{"schema": 1, "metric": []}', '--lenient'])).code).toBe(0)
    // An entry with a field the schema lacks is not computed, even leniently.
    const stray = await run(['run', rec, '--metrics', 'all', '--lenient', '--analysis', '{"schema": 1, "metrics": [{"baseId": "visitCount", "param": {}}, {"baseId": "fixationCount"}]}'])
    expect(stray.code).toBe(0)
    expect(stray.out).toContain(',fixationCount,')
    expect(stray.out).not.toContain(',visitCount,')
    // As a shell redirect or an editor writes it: UTF-16 or UTF-8, with or without a byte-order mark.
    const written = '{"schema": 1, "metrics": [{"baseId": "visitCount"}]}'
    for (const [name, text, encoding] of [
      ['utf16-bom.json', `\uFEFF${written}`, 'utf16le'],
      ['utf16.json', written, 'utf16le'],
      ['utf8-bom.json', `\uFEFF${written}`, 'utf8'],
    ] as const) {
      await writeFile(join(dir, name), text, encoding)
      expect((await run(['run', rec, '--metrics', 'all', '--analysis', join(dir, name)])).code).toBe(0)
    }
    const workspace = join(__dirname, '../static/data/demo.gazeplotter')
  })

  it('reads conditions out of stimulus names with the design of an Analysis', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gazeplotter-'))
    const rec = join(dir, 'rec.csv')
    const names = ['Map_easy', 'Map_hard', 'Text_easy', 'Photo_hard']
    const rows = names.flatMap((n, i) => [`${i * 10},P1,${n},A`, `${i * 10 + 1},P1,${n},B`, `${i * 10},P2,${n},A`])
    await writeFile(rec, `Time,Participant,Stimulus,AOI\n${rows.join('\n')}\n`)
    const design = (pattern: string) => ['--analysis', JSON.stringify({ design: { stimulus: pattern } })]
    const by = design('{task}_{difficulty}')
    const metric = ['run', rec, '--metrics', 'visitCount-any']

    const long = await run([...metric, ...by])
    expect(long.code).toBe(0)
    const [header, ...body] = long.out.trim().split('\n')
    expect(header.startsWith('Participant_ID,Participant,Stimulus,task,difficulty,')).toBe(true)
    expect(body.find(r => r.includes(',Photo_hard,'))).toContain(',Photo_hard,Photo,hard,')
    // Said for the person to confirm: the levels, and that the grid is not full.
    expect(long.notes).toContain('task = Map, Photo, Text; difficulty = easy, hard (4 of 6 combinations)')

    // Wide, and a summary per selection: the same columns after Stimulus.
    expect((await run(['run', rec, '--metrics', 'scalar', '--format', 'wide', ...by])).out).toMatch(/^Participant_ID,Participant,Stimulus,task,difficulty,/)
    expect((await run([...metric, '--per', 'selection', ...by])).out).toMatch(/^Selection,Stimulus,task,difficulty,/)

    // Names that do not fit stop the study from being made, each said once; --lenient leaves their cells empty.
    const odd = await run([...metric, ...design('{task}_easy')])
    expect(odd.code).toBe(2)
    expect(odd.err).toContain('design stimulus={task}_easy does not fit 2 of 4 stimuli: Map_hard, Photo_hard')
    const lenient = await run([...metric, ...design('{task}_easy'), '--lenient'])
    expect(lenient.code).toBe(0)
    expect(lenient.out).toContain(',Map_hard,,visitCount-any,')

    // A pattern with a factor named like a column of the table is refused.
    const wrong = await run([...metric, ...design('{stimulus} x')])
    expect(wrong.code).toBe(1)
    expect(wrong.err).toContain('{stimulus} is a column of the table already')

    // The run record keeps the pattern and its levels; the design itself is in the study, not repeated in the rerun.
    await run([...metric, ...by, '--out', join(dir, 'm.csv')])
    const record = JSON.parse(await readFile(join(dir, 'm.run.json'), 'utf8'))
    expect(record.design).toEqual({ stimulus: '{task}_{difficulty}', factors: { task: ['Map', 'Photo', 'Text'], difficulty: ['easy', 'hard'] } })
    expect(record.rerun.join(' ')).not.toContain('design')
  })

  it('makes a study from recordings, and changes it in place, logging every call', async () => {
    const { dir, rec } = await study()
    const out = join(dir, 'study.gazeplotter')
    const made = await run(['set', out, rec])
    expect(made.code).toBe(0)
    expect(made.err).toContain('Wrote ' + out + ': 2 participants, 2 stimuli')
    // A first look comes with it, so no inspect is needed: the names, what is shared, and the trials left out.
    expect(made.notes).toContain('note: participants P1, P2; stimuli Map_A, Map_B')
    expect(made.notes).toContain('note: AOIs Region_1, Region_2, the same on every stimulus')
    expect(made.notes).toContain('note: 1 of 4 trials (participant × stimulus) have no fixation, so tables leave them out')
    expect(JSON.parse((await run(['inspect', out])).out).trials).toEqual({ total: 4, withoutFixation: 1 })
    // Reading the study gives what the recordings give.
    const metric = ['--metrics', 'scalar', '--format', 'wide']
    expect((await run(['run', out, ...metric])).out).toBe((await run(['run', rec, ...metric])).out)
    expect(JSON.parse((await run(['inspect', out])).out).stimuli.length).toBe(2)

    // The study comes first; it is made when it is not there, and there is nothing to set without recordings.
    expect((await run(['set', rec])).err).toContain('set takes the study first')
    expect((await run(['set', join(dir, 'none.gazeplotter')])).err).toContain('is not there: make it from recordings')
    expect((await run(['set', out])).err).toContain('nothing to set')
    expect((await run(['set', out, out])).err).toContain('set takes one study')
    expect((await run(['set', out, 'nowhere.csv'])).err).toContain('nowhere.csv: no such file')

    // A study is changed in place: the design is set after looking at the names, and inspect shows it.
    expect(JSON.parse((await run(['inspect', out])).out).design).toBeUndefined()
    const design = '{"design": {"stimulus": "{map}_{part}"}}'
    const inPlace = await run(['set', out, '--analysis', design])
    expect(inPlace.code).toBe(0)
    expect(inPlace.notes).toContain('map = Map; part = A, B')
    expect(JSON.parse((await run(['inspect', out])).out).design).toEqual({ stimulus: '{map}_{part}' })
    expect((await run(['run', out, '--metrics', 'visitCount-any'])).out.split('\n')[0]).toContain(',map,part,')

    // Every call is logged in the study, as it was given: the history alone repeats the changes.
    const rename = '{"renames": {"aois": {"*": [{"from": "Region_*", "to": "Region"}]}}}'
    expect((await run(['set', out, '--analysis', rename])).code).toBe(0)
    const history = JSON.parse((await run(['inspect', out])).out).history
    expect(history.map((h: { recordings: string[] }) => h.recordings)).toEqual([['rec.csv'], [], []])
    expect(history[0].analysis).toBeUndefined()
    expect(history[1].analysis).toEqual({ design: { stimulus: '{map}_{part}' } })
    expect(history[2].analysis).toEqual({ renames: { aois: { '*': [{ from: 'Region_*', to: 'Region' }] } } })
    expect(new Date(history[2].when).getTime()).toBeGreaterThan(Date.now() - 60000)
    // The recordings it was made from are in the run record, by name, size and hash.
    await run(['run', out, '--metrics', 'visitCount-any', '--out', join(dir, 'r.csv')])
    const record = JSON.parse(await readFile(join(dir, 'r.run.json'), 'utf8'))
    expect(record.inputs[0].name).toBe('rec.csv')
    expect(record.inputs[0].sha256).toHaveLength(64)
    // The study never leaves a half-written file behind.
    expect(existsSync(out + '.writing')).toBe(false)
  })
})
