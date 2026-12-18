import { afterAll, describe, expect, it, vi } from 'vitest'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp as makeTempDir, readFile, stat, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { DiskFile } from '../src/cli/diskFile'
import { main } from '../src/cli/gazeplotter'
import { ingest } from '../src/lib/data/ingest/ingest'
import { heapToRaise } from '../src/cli/memory'
import { readStudy, sha256 } from '../src/cli/load'
import { testMobileTsvData } from './TobiiRowParser.test.data'
import { workspaceFile } from './helpers/workspaceFile'
import { makeDataType } from './helpers/dataTypeFixtures'
import { tableOfNames, tableOfRows } from './helpers/libraryTables'
import { mediaTable } from './helpers/media'
import { studyFolder, Untouchable } from './begazeFolder.fixtures'
import { SampleBuffers, readSamples } from '../src/lib/data/evidence/samples'

// Every temporary folder a test makes is removed when the file finishes.
const madeDirs: string[] = []
const mkdtemp = async (prefix: string): Promise<string> => {
  const dir = await makeTempDir(prefix)
  madeDirs.push(dir)
  return dir
}
afterAll(async () => {
  await Promise.all(madeDirs.map(dir => rm(dir, { recursive: true, force: true })))
})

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
 * The command line as it is typed: only `set` reads recordings, so a test that
 * names recordings for another command makes a study of them first (with the
 * options `set` takes) and runs the command on that study.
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
    if (['--do', '--prompt'].includes(name)) {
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
  // What set says about the files (warnings, the design as read) comes first; that it wrote a file is the helper's.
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
    expect(help.out.split('\n').length).toBeLessThanOrEqual(63)
    expect((await run(['--version'])).out).toMatch(/^\S+\n$/)
    // After a command, --help says what that command takes, and nothing else.
    const runHelp = await run(['run', '--help'])
    expect(runHelp.code).toBe(0)
    expect(runHelp.out).toMatch(/^gazeplotter run <study>: /)
    expect(runHelp.out).toContain('  --metrics ')
    expect(runHelp.out).not.toContain('--do')
    expect((await run(['set', 'x.gazeplotter', '--help'])).out).toMatch(/^gazeplotter set <study> \[files\.\.\.\]: [^]*--do [^]*Example:/)
    expect((await run(['help', '--help'])).out).toContain('Usage:')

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

  it('names the per-recording metrics when the study is made, and computes them as one table', async () => {
    const { rec } = await study()
    // The first look has the ids, so no inspect is needed to ask for a table of one number per trial.
    const looked = (await run(['inspect', rec])).notes
    expect(looked).toContain('note: per-recording metrics: ')
    expect(looked).toContain('trialDuration')
    // `scalar`: one number per trial, the starter totals and trial duration among them, with no ids to look up.
    const trials = await run(['run', rec, '--metrics', 'scalar', '--format', 'wide'])
    expect(trials.code).toBe(0)
    const [header, p1a] = trials.out.split('\n')
    expect(header).toContain(',trialDuration,')
    expect(header).toContain(',transitionCount-visit-total,returnCount-visit-total,')
    expect(header).not.toContain('Region_1')
    expect(header).not.toContain('windowed')
    expect(trials.notes).toMatch(/note: scalar: \d+ per-recording instances, \d+ of other shape left out/)
    const column = (name: string) => p1a.split(',')[header.split(',').indexOf(name)]
    // P1 on Map_A: samples at 0-3 ms; visits Region_1, Region_2, then off every AOI: 2 switches, no return.
    expect(column('trialDuration')).toBe('3')
    expect(column('transitionCount-visit-total')).toBe('2')
    expect(column('returnCount-visit-total')).toBe('0')
    // Within a time range, the length of the range the recording covers.
    expect((await run(['run', rec, '--metrics', 'trialDuration', '--start', '1'])).out).toContain('0,P1,Map_A,The file,trialDuration,ms,2\n')
    expect((await run(['run', rec, '--metrics', 'scalar,visitCount'])).err).toContain('scalar stands alone')
  })

  it('starts the time range at an event, per recording, and says which recordings lack it', async () => {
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
    expect(stray.err.match(/participant "P9"/g)).toHaveLength(1)
    expect(stray.err).toContain('Skipped 3 event rows with no loaded participant "P9".')
    const ttff = (...range: string[]) => run(['run', rec, events, '--metrics', 'timeToFirstFixation', ...range])
    const fromEvent = await ttff('--start', 'Task start', '--out', join(dir, 'ev.csv'))
    expect(fromEvent.code).toBe(0)
    const table = await readFile(join(dir, 'ev.csv'), 'utf8')
    // Counted from 25 ms: Region_2 at 30 ms is 5 ms away. P2 has no window, so no rows.
    expect(table).toContain('0,P1,S,The file,Region_2,timeToFirstFixation,ms,5\n')
    expect(table).not.toContain(',P2,')
    // The console says the range in the pane's words, and how many recordings it kept, without the run record.
    expect(fromEvent.notes).toContain('note: 1 of 2 recordings (1st Task start →; 1 left out: no Task start)')
    expect(fromEvent.notes).toContain('ev.run.json lists the rest')
    const record = JSON.parse(await readFile(join(dir, 'ev.run.json'), 'utf8'))
    expect(record.noTimeRange).toEqual([{ participant: 'P2', stimulus: 'S', reason: 'no Task start' }])
    expect(record.timeRange).toBe('t ≥ Task start')
    // A shift moves the start: 5 ms before the event is 20 ms, so Region_2 is 10 ms away.
    expect((await ttff('--start', 'Task start-5')).out).toContain('0,P1,S,The file,Region_2,timeToFirstFixation,ms,10\n')
    // "#2" picks the second occurrence (45–55 ms), ":end" its end; the run record words the window.
    const second = await ttff('--start', 'Task start#2:end-15', '--out', join(dir, 'ev2.csv'))
    expect(second.code).toBe(0)
    expect(JSON.parse(await readFile(join(dir, 'ev2.run.json'), 'utf8')).timeRange).toBe('t ≥ end of 2nd Task start − 15 ms')
    // From 50 ms on, P1's recording has ended: left out with the reason, never a row of zeros or empties.
    const after = await ttff('--start', 'Task start#2:end-5')
    expect(after.out).not.toContain(',P1,')
    expect(after.code).toBe(2)
    expect(after.err).toContain('the table has no rows: 2 left out, recording ended before the range (P1 on S)')
    expect((await ttff('--start', 'Task start#0')).err).toContain('--start is ms from time 0 or an event')
    // Names are checked against the files' event channels.
    const typo = await ttff('--start', 'Task strat')
    expect(typo.code).toBe(2)
    expect(typo.err).toContain('--start: no event Task strat.')
    const noEvents = await run(['run', rec, '--metrics', 'timeToFirstFixation', '--start', 'Task start'])
    expect(noEvents.err).toContain('these files have no event data; add the event files to the same command')
    expect((await run(['run', rec, '--metrics', 'visitCount', '--start', '-5'])).err).toContain('--start is ms from time 0 or an event')
  })

  it('exports event metrics from a study of events alone, and says the events after a recording ended', async () => {
    const { file } = await study()
    const events = await file('events.csv', 'stimulus,participant,eventName,start,duration\nS,P1,Blink,10,20\nS,P2,Blink,5,5\nS,P2,Blink,40,5\n')
    const result = await run(['run', events, '--do', 'metric blinks = eventCount of channel Blink', '--metrics', 'blinks'])
    expect(result.code).toBe(0)
    const rows = result.out.trim().split('\n').slice(1)
    expect(rows.map(row => row.split(',')[1])).toEqual(['P1', 'P2'])
    expect(rows.map(row => row.split(',').at(-1))).toEqual(['1', '2'])

    // Events past the end of a gaze recording count nowhere, and the import says so.
    const rec = await file('trial.csv', 'Time,Participant,Stimulus,AOI\n0,P1,S,Region_1\n10,P1,S,Region_1\n20,P1,S,Region_1\n')
    const late = await file('late.csv', 'stimulus,participant,eventName,start,duration\nS,P1,Blink,5,2\nS,P1,Blink,500,2\n')
    const inspected = await run(['inspect', rec, late])
    expect(JSON.parse(inspected.out).eventsPastEnd).toEqual({ occurrences: 1, recordings: 1 })
  })

  it('ranges over a lasting event with --during, a row per occurrence with --rows, and lists the lasting events', async () => {
    const { file } = await study()
    const rec = await file(
      'trial.csv',
      'Time,Participant,Stimulus,AOI\n0,P1,S,Region_1\n10,P1,S,Region_1\n20,P1,S,Region_1\n30,P1,S,Region_2\n40,P1,S,Region_2\n50,P1,S,Region_2\n' +
        '0,P2,S,Region_2\n10,P2,S,Region_2\n20,P2,S,Region_1\n30,P2,S,Region_1\n'
    )
    // P1 has Task twice (0-15, 30-50), P2 once (5-15).
    const events = await file('events.csv', 'stimulus,participant,eventName,start,duration\nS,P1,Task,0,15\nS,P1,Task,30,20\nS,P2,Task,5,10\n')
    const table = (out: string) => {
      const [header, ...rows] = out.trim().split('\n')
      const names = header.split(',')
      return rows.map(row => Object.fromEntries(row.split(',').map((v, i) => [names[i], v])))
    }
    const during = (...more: string[]) => run(['run', rec, events, '--metrics', 'fixationCount-any', ...more])

    const every = await during('--during', 'Task')
    expect(every.code).toBe(0)
    expect(table(every.out).map(r => `${r.Participant} ${r.Time_Range}`)).toEqual(['P1 During Task', 'P2 During Task'])
    expect(every.notes).toContain('note: 2 of 2 recordings (During every Task)')
    expect(table((await during('--during', 'Task', '--rows', 'recording')).out)).toEqual(table(every.out))

    const rows = table((await during('--during', 'Task', '--rows', 'occurrence')).out)
    expect(rows.map(r => `${r.Participant} ${r.Occurrence} ${r.Occurrence_Start} ${r.Occurrence_End}`)).toEqual(['P1 1 0 15', 'P1 2 30 50', 'P2 1 5 15'])

    // The 2nd occurrence: P2 has none, and the note says so.
    const second = await during('--during', 'Task#2')
    expect(table(second.out).map(r => r.Participant)).toEqual(['P1'])
    expect(second.notes).toContain('note: 1 of 2 recordings (During 2nd Task; 1 left out: no 2nd Task (P2 on S))')
    // #every on --start is the same window as --during.
    const start = await during('--start', 'Task#every', '--end', 'Task:end')
    expect(table(start.out).map(r => r.Value)).toEqual(table(every.out).map(r => r.Value))
    expect(start.notes).toContain('(During every Task)')
    // A start before the recording is kept from time 0, unreported: P1's Task at 0 ms, 3 ms before it; P2's at 5 ms.
    const cut = await during('--start', 'Task-3')
    expect(cut.notes).toContain('note: 2 of 2 recordings (1st Task −3 ms →)')
    // Two ranges: each its own rows.
    const two = await during('--during', 'Task', '--during', 'Task#last')
    expect(table(two.out).map(r => r.Time_Range)).toEqual(['During Task', 'During last Task', 'During Task', 'During last Task'])

    // A metric comparing one stretch of gaze has no value over every occurrence, and says why.
    const similar = await run(['run', rec, events, '--metrics', 'fixationCount-any,scanpathLevenshteinSimilarity', '--during', 'Task'])
    expect(similar.err).toContain('scanpathLevenshteinSimilarity on S: not computed, Scanpath similarity compares one stretch of gaze per participant. Choose one occurrence.')
    expect(similar.out).not.toContain('scanpathLevenshteinSimilarity')
    // A range past one recording's end leaves that recording out; the other is compared over its own part.
    const late = await run(['run', rec, '--metrics', 'fixationCount-any,scanpathLevenshteinSimilarity', '--start', '45', '--end', '1000'])
    expect(late.code).toBe(0)
    expect(table(late.out).map(r => r.Participant)).toEqual(['P1'])
    expect(late.notes).toContain('note: 1 of 2 recordings (45–1000 ms; 1 left out: recording ended before the range (P2 on S))')

    const problems = await during('--during', 'Task', '--start', '5', '--end', 'Task#every', '--rows', 'each')
    expect(problems.code).toBe(1)
    expect(problems.err).toContain('--rows is recording or occurrence, not each.')
    expect(problems.err).toContain('--during sets the time range; leave out --start and --end.')
    expect(problems.err).toContain('--end: #every is for --start.')
    expect((await during('--during', 'Task', '--end', '9')).err).toContain('--during sets the time range; leave out --end.')
    expect((await during('--during', 'Task#0')).err).toContain('--during is an event with an optional #n')
    const typo = await during('--during', 'Tsk')
    expect(typo.code).toBe(2)
    expect(typo.err).toContain('--during: no lasting event Tsk.')

    const seen = JSON.parse((await run(['inspect', rec, events])).out)
    expect(seen.stimuli[0].lastingEvents).toEqual(['Task'])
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
    expect(wrote.err).toMatch(/^warning: not table-shaped, left out: .*\nWrote \d+ rows/)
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
    expect(record.notRecorded).toEqual([{ participant: 'P2', stimulus: 'Map_B' }])
    expect(wrote.notes).toContain('note: 3 of 4 recordings (1 recording with no fixation)')
    expect(wrote.notes).toContain('metrics.run.json lists the rest')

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
    expect(again.out).toContain('0;P1;Map_A;The file;100;0;0\n')
    // A decimal comma is Excel's CSV: a BOM and `;` between columns.
    expect(again.out.startsWith('﻿Participant_ID;Participant;Stimulus;')).toBe(true)
    // With `all`, a metric is named by its instance id, never by a label that others share.
    const every = await run(['run', rec, '--metrics', 'all'])
    const all = every.out
    expect(all).toContain(',fixationCount-any,count,')
    expect(all).not.toContain('Fixation count')
    // `all` leaves the time series out, as the app's export does, and says so; by name they come.
    expect(all).not.toContain('Window_Start')
    expect(every.notes).toMatch(/note: windowed left out \(name to include\): .*fixationCount-any-windowed/)
    // No partial window is ever computed, so a recording longer than one (500 ms).
    const long = join(dir, 'long.csv')
    await writeFile(long, GAZE.replace(/^(\d+),/gm, (_, t) => `${Number(t) * 500},`))
    const named = await run(['run', long, '--metrics', 'fixationCount-any-windowed'])
    expect(named.err).toBe('')
    expect(named.out).toContain('Window_Start')
    // A recording the study was made from is never written over.
    expect((await run(['run', rec, '--metrics', 'visitCount', '--out', rec])).err).toContain('a recording this study was made from')
    expect(await readFile(rec, 'utf8')).toBe(GAZE)
    // A folder that cannot be made (a file is in its place) fails before anything is computed.
    const nowhere = await run(['run', rec, '--metrics', 'visitCount', '--out', join(rec, 'x.csv')])
    expect(nowhere.code).toBe(1)
    expect(nowhere.err).toMatch(/x\.csv: cannot make its folder \(E[A-Z]+\)/)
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
        '--end is ms from time 0 or an event with a shift ("Task start+200"), not -5. See --help.\n'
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
    expect(await error('set', 'x.gazeplotter', rec, '--prompt', 'x')).toBe('gazeplotter: --prompt is id=answer, not x. See --help.\n')
    const seconds = await call(['run', made, '--metrics', 'visitCount', '--end', '8'])
    expect(seconds.code).toBe(0)
    expect(seconds.err).toBe('warning: --end 8 is 8 ms (8 s = 8000)\n')
    // An option left without its value at the end of the line is said once.
    expect(await error('set', 'x.gazeplotter', rec, '--prompt')).toBe('gazeplotter: --prompt needs a value. See --help.\n')
    expect(await error('run', made, '--metrics', 'all', '--format=', '--out', '.csv', '--start')).toBe(
      'gazeplotter: --format needs a value.\n--start needs a value.\n--out is a file name, not .csv. See --help.\n'
    )
    expect(await error('runn', made, '--bogus')).toBe(
      'gazeplotter: Unknown command runn. Did you mean run?\n' +
        '  gazeplotter set     <study> [files...]  Make the study from recordings, or change it: the one command that writes and reads recordings\n' +
        '  gazeplotter plan    <study>             What set --do would do, written nowhere, and the fixations each AOI gains and loses (JSON)\n' +
        '  gazeplotter inspect <study>             Participants, stimuli, AOIs, events, metrics, and the history of the study (JSON)\n' +
        '  gazeplotter run     <study>             The metrics table (CSV)\n' +
        '  gazeplotter plot    <study>             One plot as a figure, from a plot line: SVG (marks and text stay editable) or PNG\n' +
        '  gazeplotter help    [topic]             The commands and their options; help metrics [word]: the metrics; help operations [verb]: what --do takes\n' +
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
      'gazeplotter: inspect does not take --metrics (it takes --classification). See --help.\n'
    )
    expect(await error('inspect', made, '--classification', 'nslr')).toContain('--classification: the eye movements come from file, ivt or i2mc')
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
    // A word alone is a file that is not there, not an operation.
    expect(await error('set', 'x.gazeplotter', rec, '--do', 'ops.txt')).toContain('--do ops.txt: no such file, or it cannot be read, and is not an operation')
    // A line that cannot be done is listed with its reason; the lines after it are still tried.
    const bad = await call(['set', 'x.gazeplotter', rec, '--do', 'frobnicate x', '--do', 'rename aois "Region_1 Region', '--do', 'rename colours a b'])
    expect(bad.code).toBe(2)
    expect(bad.err).toContain('  frobnicate x: no operation frobnicate.')
    expect(bad.err).toContain('a " is not closed')
    expect(bad.err).toContain('  rename colours a b: no axis colours.')
    expect((await call(['set', 'x.gazeplotter', rec, '--do', 'selct participants X P1'])).err).toContain('no operation selct. Did you mean selection?')
    expect(existsSync('x.gazeplotter')).toBe(false)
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
        '  metric eventCount needs events, which these files do not have\n' +
        '  metric fixationCount-any-windowed is cut into time windows, which only --format long holds\n' +
        '  metric Recurrence rate is rqaRec again\n' +
        '--lenient goes on without these; it does not correct them.\n'
    )
  })

  it('takes names, selections, and patterns for participants and stimuli', async () => {
    const { rec } = await study()
    const rows = async (...argv: string[]) => {
      const { code, out } = await run(['run', rec, '--metrics', 'fixationCount-any', ...argv])
      expect(code).toBe(0)
      return out.trim().split('\n').slice(1).map(row => row.split(',').slice(1, 3).join(' '))
    }
    // P2 has no fixation on Map_B: not recorded there, so no row of zeros.
    expect(await rows()).toEqual(['P1 Map_A', 'P2 Map_A', 'P1 Map_B'])
    expect(await rows('--stimuli', 'Map_*', '--participants', 'P1')).toEqual(['P1 Map_A', 'P1 Map_B'])
    expect(await rows('--do', 'selection participants First = P1', '--participants', 'First,P2', '--stimuli', '*_A')).toEqual([
      'P1 Map_A',
      'P2 Map_A',
    ])
    // A selection of a name again replaces that selection; remove removes it.
    expect(await rows('--do', 'selection participants Who = P1', '--do', 'selection participants Who = P2', '--participants', 'Who')).toEqual(['P2 Map_A'])
    expect(await rows('--do', 'selection participants Who = P1', '--do', 'remove selection participants Who', '--participants', 'P1')).toEqual(['P1 Map_A', 'P1 Map_B'])
    // A selection named like a participant: which is meant cannot be told, so it is refused, never guessed.
    const both = await run(['run', rec, '--metrics', 'fixationCount-any', '--do', 'selection participants P1 = P2', '--participants', 'P1'])
    expect(both.code).toBe(2)
    expect(both.err).toContain('P1 is both a participant selection and a participant: which is meant cannot be told; rename one')
    // A one-off rename, in place.
    expect(await rows('--do', 'rename stimuli Map_A A', '--stimuli', 'A')).toEqual(['P1 A', 'P2 A'])

    const ghost = await run(['run', rec, '--metrics', 'all', '--participants', 'P1,Ghost,P3'])
    expect(ghost.code).toBe(2)
    expect(ghost.out).toBe('')
    expect(ghost.err).toBe(
      'gazeplotter: could not apply, so nothing was computed:\n' +
        '  no participant Ghost. There is P1, P2.\n  no participant P3. Did you mean P1, P2?\n' +
        '--lenient goes on without these; it does not correct them.\n'
    )
    const lenient = await run(['run', rec, '--metrics', 'fixationCount-any', '--participants', 'P1,Ghost', '--lenient'])
    expect(lenient.code).toBe(0)
    expect(lenient.err).toBe('warning: went on without:\n  no participant Ghost. There is P1, P2.\n')
    expect(lenient.out).toContain(',P1,Map_A,')

    const none = await run(['run', rec, '--metrics', 'all', '--participants', 'P2', '--stimuli', 'Map_B'])
    expect(none.code).toBe(2)
    expect(none.err).toMatch(/^warning: not table-shaped, left out: .*\ngazeplotter: the table has no rows\n$/)
    // An empty table is never done, --lenient or not: an agent reads exit 0 as a result.
    const empty = await run(['run', rec, '--metrics', 'visitCount', '--participants', 'P2', '--stimuli', 'Map_B', '--lenient'])
    expect(empty.code).toBe(2)
    expect(empty.err).toBe('gazeplotter: the table has no rows\n')
    // A selection without members is said to be one, and a missing stimulus brings no false report with it.
    const hollow = ['--do', 'selection participants Nobody =', '--do', 'metric r1 = visitCount of aoi Region_1 across mean']
    expect((await run(['run', rec, ...hollow, '--participants', 'Nobody', '--stimuli', 'Ghost'])).err).toBe(
      'selection participants Nobody =: made, 0 participants\n' +
        'metric r1 = visitCount of aoi Region_1 across mean: added\n' +
        'gazeplotter: could not apply, so nothing was computed:\n' +
        '  selection Nobody has no participants\n  no stimulus Ghost. There is Map_A, Map_B.\n' +
        '--lenient goes on without these; it does not correct them.\n'
    )
  })

  it('details metrics by id or by a word with help metrics', async () => {
    const detail = await run(['help', 'metrics', 'transitionProbability', 'fixated'])
    expect(detail.code).toBe(0)
    const [probability, fixated] = JSON.parse(detail.out)
    expect(probability.params.map((p: { id: string }) => p.id)).toEqual(['mode', 'step', 'no_aoi'])
    // The example is a line to paste, with everything written out.
    expect(probability.example).toMatch(/^metric my-transitionProbability = transitionProbability mode=fixation step=1 no_aoi=keep of /)
    // A word that is in no id or label is looked for in parameters, search tags and descriptions.
    const ids = async (word: string) => (JSON.parse((await run(['help', 'metrics', word])).out) as { id: string }[]).map(m => m.id)
    expect(await ids('coverage')).toEqual(['fixatedAoiCount'])
    expect(await ids('no_aoi')).toContain('returnCount')
    expect(await ids('no_aoi')).toContain('transitionCount')
    // What follows `of`, in words; one entry for a kind that takes more than one form (highest and lowest).
    expect(fixated.scopes.map((s: { of: string }) => s.of)).toEqual(['aoi <aoi>', 'highest aoi | lowest aoi'])
    // A list of plain values stays on one line, whatever its length.
    expect(detail.out).toContain('"needs": ["partition"]')
    // Options carry their label and help; a fact an option depends on is named in words.
    const noAoi = probability.params.find((p: { id: string }) => p.id === 'no_aoi')
    expect(noAoi.default).toBe('keep')
    expect(noAoi.options.map((o: { value: string }) => o.value)).toEqual(['keep', 'skip_outside', 'skip'])
    expect(noAoi.options[1]).toEqual({
      value: 'skip_outside',
      label: 'Skip Outside the stimulus',
      help: 'Outside the stimulus is taken out of the sequence; the rest stay as steps of their own.',
      helpWithout: { 'known stimulus size': 'Here no stimulus has a picture or video of known size, so this works as Keep.' },
      onlyWith: 'known stimulus size',
      worksAs: 'keep',
    })
    expect(probability.params[0].options[0]).toMatchObject({ value: 'fixation', label: 'Fixation pairs' })

    const dwell = JSON.parse((await run(['help', 'metrics', 'dwell'])).out).map((m: { id: string }) => m.id)
    expect(dwell).toContain('absoluteTime')
    expect(dwell).toContain('relativeTime')

    const unknown = await run(['help', 'metrics', 'fixatedd'])
    expect(unknown.code).toBe(1)
    expect(unknown.err).toContain('No base metric like fixatedd. Did you mean fixated?')
  })

  it('says which renames a replayed study could not give', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gp-apart-'))
    const study = makeDataType([[[[0, 100, 0, 0]], []], [[], [[0, 200, 0, 0]]]], { stimuli: tableOfRows([['map.png', 'Pre'], ['map.png', 'Post']]) })
    const path = join(dir, 'apart.gazeplotter')
    await writeFile(path, Buffer.from(await (await workspaceFile(study)).arrayBuffer()))
    const { code, notes } = await call(['plan', path, '--do', path])
    expect(code).toBe(0)
    expect(notes).toContain(`note: --do ${path}: map.png is shown as Pre and Post: a rename line cannot tell them apart, so none is written.\n`)
  })

  it('applies operations at set, and replays them onto recordings', async () => {
    const { dir, rec, file } = await study()

    const lines = ['rename aois "Region_*" Region', 'metric dwell = absoluteTime across mean']
    const grouped = await file('study.txt', `# the analysis\n${lines.join('\n')}\n`)
    const merged = await run(['run', rec, '--metrics', 'dwell', '--do', grouped])
    expect(merged.code).toBe(0)
    // What each operation did comes first.
    expect(merged.err).toContain('rename aois "Region_*" Region: 4 AOIs in 2 stimuli, joined into Region\nmetric dwell = absoluteTime across mean: added\n')
    const aois = new Set(merged.out.trim().split('\n').slice(1).map(row => row.split(',')[4]).filter(Boolean))
    expect([...aois].sort()).toEqual(['Any_Fixation', 'No_AOI', 'Region'])
    expect(merged.out).toContain('0,P1,Map_A,The file,Region,dwell,ms,1')

    // Each operation says what it did; the study logs them in full, and what was typed: the history alone repeats the change.
    const first = join(dir, 'first.gazeplotter')
    const made = await run(['set', first, rec, '--do', grouped])
    expect(made.code).toBe(0)
    expect(made.err).toContain('rename aois "Region_*" Region: 4 AOIs in 2 stimuli, joined into Region\n')
    expect(made.err).toContain('metric dwell = absoluteTime across mean: added\n')
    const history = JSON.parse((await run(['inspect', first])).out).history
    expect(history).toHaveLength(1)
    expect(history[0].do).toEqual(['rename aois Region_* Region', 'metric dwell = absoluteTime across mean'])
    expect(history[0].typed).toEqual(lines)

    // Without a metric operation, the choice is still asked for.
    expect((await run(['run', rec, '--do', 'rename stimuli Map_A A'])).err).toContain('Say which metrics')
    expect((await run(['run', rec, '--do', 'rename stimuli Map_A A', '--metrics', 'visitCount'])).out).toContain(',A,')
    // With one, the starter instances and the base metrics can still be asked for by id.
    const more = await run(['run', rec, '--do', grouped, '--metrics', 'dwell,visitCount-any,rqaRec'])
    expect(more.code).toBe(0)
    expect(more.out).toContain('0,P1,Map_A,The file,,visitCount-any,count,2')
  })

  it('computes nothing over less than was asked for, unless told to', async () => {
    const { dir, rec, file } = await study()
    const ops = (...lines: string[]) => lines.flatMap(line => ['--do', line])
    const flawed = ops(
      'selct participants X P1',
      'metric ok = visitCount across mean',
      'metric sum = visitCount mode=1 of highest aoi across mean',
      'metric types = movementCount across mean',
      'metric gone = visitCount of aoi Region_9 across mean',
      'metric partly = visitCount of aoi Region_2 across mean'
    )
    const out = join(dir, 'flawed.csv')
    const refused = await run(['run', rec, '--metrics', 'all', ...flawed, '--out', out])
    expect(refused.code).toBe(2)
    expect(refused.err).toContain('gazeplotter: could not apply, so nothing was written:\n  selct participants X P1: no operation selct. Did you mean selection?')
    expect(refused.err).toContain('metric sum = visitCount mode=1 of highest aoi across mean: no parameter mode (it has none) (help operations metric)\n')
    expect(refused.err).toContain('--lenient goes on without these; it does not correct them.\n')
    await expect(readFile(out, 'utf8')).rejects.toThrow()

    const lenient = await run(['run', rec, '--metrics', 'all', ...flawed, '--out', out, '--lenient', '--stimuli', 'Map_A'])
    expect(lenient.code).toBe(0)
    expect(lenient.err).toContain('warning: went on without:\n  selct participants X P1: no operation selct.')
    expect(lenient.err).toMatch(/warning: not table-shaped, left out: .*types/)
    // An AOI no stimulus has is refused where the metric is written, with what is near.
    expect(lenient.err).toContain('  metric gone = visitCount of aoi Region_9 across mean: no AOI Region_9. Did you mean Region_1, Region_2?\n')
    const record = JSON.parse(await readFile(join(dir, 'flawed.run.json'), 'utf8'))
    // The library still holds the starter instances: the new ones are among them.
    // Each metric as its full line, so the record defines the numbers without the study.
    expect(record.metrics.map((line: string) => line.split(' ')[1])).toEqual(expect.arrayContaining(['ok', 'partly']))
    expect(record.metrics.some((line: string) => line.startsWith('metric gone '))).toBe(false)
    expect(record.metrics.find((line: string) => line.startsWith('metric ok = '))).toMatch(/^metric ok = \w+\b.* across (mean|sum)$/)
    expect(record.leftOut).toContain('types')
    expect(record.notApplied).toEqual([])

    // An AOI of another stimulus than the ones chosen is no mistake: the value is empty there.
    const face = ops(
      'rename aois Region_2 Face in Map_A',
      'metric face = visitCount of aoi Face across mean'
    )
    const other = await run(['run', rec, '--metrics', 'face', ...face, '--stimuli', 'Map_B'])
    expect(other.code).toBe(0)
    expect(other.err).toContain('warning: face: AOI, type or channel missing')
    expect(other.out).toContain('0,P1,Map_B,The file,face,count,\n')
    expect((await run(['run', rec, '--metrics', 'all,visitCount'])).err).toContain('  all stands alone: it is a set of instances, not one of a list')
    expect((await run(['run', rec, '--metrics', 'ALL,'])).code).toBe(0)
    // A missing choice of metrics does not hide a name that matches nothing.
    const ghost = await run(['run', rec, '--participants', 'Ghost'])
    expect(ghost.code).toBe(2)
    expect(ghost.err).toContain('  no participant Ghost.')
    // A rename takes the name shown, as inspect lists it, in a workspace the app named too.
    const demo = join(__dirname, '../static/data/demo.gazeplotter')
    const copyDemo = async (name: string) => {
      const copy = join(dir, name + '.gazeplotter')
      await copyFile(demo, copy)
      return copy
    }
    const renamed = await run(['set', await copyDemo('renamed'), '--do', 'rename stimuli "Promo video" Promo'])
    expect(renamed.code).toBe(0)
    expect(renamed.err).toContain('rename stimuli "Promo video" Promo: 1 stimulus\n')
    expect(JSON.parse((await run(['inspect', join(dir, 'renamed.gazeplotter')])).out).stimuli.map((s: { name: string }) => s.name)).toContain('Promo')
    // A group of AOIs is told all its sources, also for a pattern.
    const group = await run(['set', await copyDemo('group'), '--do', 'rename aois "Women f*" W in "Yarbus Free viewing"'])
    expect(group.code).toBe(0)
    // The four in the file were one AOI already: renamed, not merged.
    expect(group.err).toContain('rename aois "Women f*" W in "Yarbus Free viewing": 4 AOIs in 1 stimulus\n')

    // An AOI is found by its name as written.
    const padded = ops('metric p = visitCount of aoi " Region_1 " across mean')
    expect((await run(['run', rec, '--metrics', 'all', ...padded])).err).toContain('no AOI  Region_1 . Did you mean Region_1')

    // A duration can only be averaged across participants: a sum of it is refused where it is written, with the way out.
    const summed = ops('metric d = fixationDuration of any fixation across sum')
    const noSum = await run(['run', rec, '--metrics', 'd', ...summed])
    expect(noSum.code).toBe(2)
    expect(noSum.err).toContain('across sum does not apply to fixationDuration, which can only be averaged across participants: write across mean (help operations metric)\n')
    // No table across participants (yet): --per is not an option.
    expect((await run(['run', rec, '--metrics', 'visitCount', '--per', 'selection'])).err).toContain('Unknown option --per.')

    // An AOI that only some stimuli have is a warning: its value is empty there.
    const partly = await run(['run', rec, ...flawed, '--lenient', '--metrics', 'partly', '--participants', 'P2'])
    expect(partly.code).toBe(0)
    expect(partly.out).toContain(',P2,Map_A,The file,partly,count,0\n')

    // A metric is words: JSON is told so, and a base that is not one is said with what is near.
    expect((await run(['run', rec, ...ops('metric {"id": "x", "baseId": "visitCount"}'), '--metrics', 'visitCount'])).err).toContain('a metric is words now, not JSON: usage: metric <id> = <base>')
    expect((await run(['run', rec, ...ops('metric m = visitCont'), '--metrics', 'visitCount'])).err).toContain('no metric visitCont. Did you mean visitCount?')
    expect((await run(['run', rec, ...ops('metric m = visitCount of all'), '--metrics', 'visitCount'])).err).toContain('no scope "all" for visitCount.')
    expect((await run(['inspect', rec, ...ops('selct x')])).code).toBe(2)
    expect((await run(['set', join(dir, 'typo.gazeplotter'), rec, ...ops('selct x'), '--lenient'])).code).toBe(0)
    // A parameter the metric lacks is not added, even leniently; the metric after it is.
    const stray = await run(['run', rec, '--metrics', 'all', '--lenient', ...ops('metric mine = visitCount param=1', 'metric other = fixationCount across mean')])
    expect(stray.code).toBe(0)
    expect(stray.err).toContain('no parameter param (it has none)')
    expect(stray.out).toContain(',other,')
    expect(stray.out).not.toContain(',mine,')
    // As a shell redirect or an editor writes it: UTF-16 or UTF-8, with or without a byte-order mark.
    const written = 'rename stimuli Map_A A\r\n'
    for (const [name, text, encoding] of [
      ['utf16-bom.txt', `\uFEFF${written}`, 'utf16le'],
      ['utf16.txt', written, 'utf16le'],
      ['utf8-bom.txt', `\uFEFF${written}`, 'utf8'],
    ] as const) {
      await writeFile(join(dir, name), text, encoding)
      const read = await run(['run', rec, '--metrics', 'visitCount', '--do', join(dir, name)])
      expect(read.code).toBe(0)
      expect(read.out).toContain(',A,')
    }
  })

  it('reads conditions out of stimulus names with a design operation', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gazeplotter-'))
    const rec = join(dir, 'rec.csv')
    const names = ['Map_easy', 'Map_hard', 'Text_easy', 'Photo_hard']
    const rows = names.flatMap((n, i) => [`${i * 10},P1,${n},A`, `${i * 10 + 1},P1,${n},B`, `${i * 10},P2,${n},A`])
    await writeFile(rec, `Time,Participant,Stimulus,AOI\n${rows.join('\n')}\n`)
    const design = (pattern: string) => ['--do', `design stimuli = ${pattern}`]
    const by = design('{task}_{difficulty}')
    const metric = ['run', rec, '--metrics', 'visitCount-any']

    const long = await run([...metric, ...by])
    expect(long.code).toBe(0)
    const [header, ...body] = long.out.trim().split('\n')
    expect(header.startsWith('Participant_ID,Participant,Stimulus,task,difficulty,')).toBe(true)
    expect(body.find(r => r.includes(',Photo_hard,'))).toContain(',Photo_hard,Photo,hard,')
    // Said for the person to confirm: the levels, and that the grid is not full.
    expect(long.notes).toContain('task: Map, Photo, Text; difficulty: easy, hard; 4/6 combinations')


    // Names that do not fit stop the study from being made, each said once; --lenient leaves their cells empty.
    const odd = await run([...metric, ...design('{task}_easy')])
    expect(odd.code).toBe(2)
    expect(odd.err).toContain('design stimuli = {task}_easy: 2/4 stimuli do not fit: Map_hard, Photo_hard')
    const lenient = await run([...metric, ...design('{task}_easy'), '--lenient'])
    expect(lenient.code).toBe(0)
    expect(lenient.out).toContain(',Map_hard,,The file,visitCount-any,')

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
    expect(made.notes).toContain('note: 2 participants: P1, P2; 2 stimuli: Map_A, Map_B')
    expect(made.notes).toContain('note: AOIs: Region_1, Region_2 (every stimulus)')
    expect(made.notes).toContain('note: 1/4 recordings without fixation')
    expect(made.notes).toContain('note: per-recording metrics: ')
    // One recording per trial in a CSV; the one participant not recorded on a stimulus has no trial there.
    expect(JSON.parse((await run(['inspect', out])).out).capabilities.of).toEqual({ participants: 2, stimuli: 2, recordings: 3, trials: 3, notRecorded: 1, withoutFixation: 0 })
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
    const design = 'design stimuli = {map}_{part}'
    const inPlace = await run(['set', out, '--do', design])
    expect(inPlace.code).toBe(0)
    expect(inPlace.notes).toContain('map: Map; part: A, B')
    // The first look is said when the study is made, not again at each change.
    expect(inPlace.notes).not.toContain('participants:')
    expect(inPlace.notes).not.toContain('per-recording metrics')
    expect(JSON.parse((await run(['inspect', out])).out).design).toEqual({ stimulus: '{map}_{part}' })
    expect((await run(['run', out, '--metrics', 'visitCount-any'])).out.split('\n')[0]).toContain(',map,part,')

    // Every call is logged in the study, as it was given: the history alone repeats the changes.
    const rename = 'rename aois "Region_*" Region'
    expect((await run(['set', out, '--do', rename])).code).toBe(0)
    const history = JSON.parse((await run(['inspect', out])).out).history
    expect(history.map((h: { recordings: string[] }) => h.recordings)).toEqual([['rec.csv'], [], []])
    expect(history[0].do).toBeUndefined()
    expect(history[1].do).toEqual([design])
    expect(history[1].typed).toBeUndefined()
    // Quoting is normalised: what was typed is kept beside it.
    expect(history[2].do).toEqual(['rename aois Region_* Region'])
    expect(history[2].typed).toEqual([rename])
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

describe('plan', () => {
  it('says what each line would do and which fixations move, and writes nothing', async () => {
    const { dir, rec } = await study()
    const made = join(dir, 'plan.gazeplotter')
    expect((await run(['set', made, rec])).code).toBe(0)
    const hash = await sha256(made)
    const { code, out, err } = await call([
      'plan',
      made,
      '--do',
      'rename aois Region_1 Face',
      '--do',
      'rename aois Face Region_2',
      '--do',
      'noaoi = Elsewhere',
    ])
    expect(code, err).toBe(0)
    const { lines } = JSON.parse(out)
    // A rename moves no fixation; a join is the gains of the AOI that stays and the losses of the one joined into it.
    expect(lines[0]).toMatchObject({ line: 'rename aois Region_1 Face', said: '2 AOIs in 2 stimuli', stimuli: [], fixations: {} })
    expect(lines[1]).toMatchObject({ stimuli: ['Map_A', 'Map_B'], fixations: { Region_2: { gained: 3, lost: 0 }, Face: { gained: 0, lost: 3 } } })
    expect(lines[2]).toMatchObject({ said: 'set', normal: "noaoi = Elsewhere", fixations: {} })
    expect(await sha256(made)).toBe(hash)
  })

  it('lists a line it cannot do, and exits 2', async () => {
    const { dir, rec } = await study()
    const made = join(dir, 'plan.gazeplotter')
    expect((await run(['set', made, rec])).code).toBe(0)
    const { code, out, err } = await call(['plan', made, '--do', 'rename aois Nope X'])
    expect(code).toBe(2)
    expect(JSON.parse(out).lines[0].notApplied).toEqual(['no AOI Nope in any stimulus'])
    expect(err).toContain('rename aois Nope X: no AOI Nope in any stimulus')
    expect((await call(['plan', made])).err).toContain('give a --do')
  })
})

describe('AOI selections', () => {
  it('are made with select and narrow a table with --aois, as in a plot', async () => {
    const { dir, rec } = await study()
    const made = join(dir, 'aois.gazeplotter')
    expect((await run(['set', made, rec, '--do', 'selection aois First = Region_1'])).code).toBe(0)
    const table = async (...argv: string[]) => {
      const { code, out, err } = await run(['run', made, '--metrics', 'fixationCount', '--participants', 'P1', '--stimuli', 'Map_A', ...argv])
      expect(code, err).toBe(0)
      return out.trim().split('\n').slice(1).map(row => row.split(',').slice(4, 6).join(' ') + ' ' + row.split(',').at(-1))
    }
    expect(await table()).toEqual(['Region_1 fixationCount 1', 'Region_2 fixationCount 1', 'No_AOI fixationCount 1', 'Any_Fixation fixationCount 3'])
    // The AOIs outside the selection count as No_AOI: nothing is dropped, so Any_Fixation stays 3.
    expect(await table('--aois', 'First')).toEqual(['Region_1 fixationCount 1', 'No_AOI fixationCount 2', 'Any_Fixation fixationCount 3'])
    // An AOI by name or by pattern is as good as a selection; several make one.
    // Hiding No_AOI drops its rows and nothing else: the other values stay.
    expect(await table('--hide-no-aoi')).toEqual(['Region_1 fixationCount 1', 'Region_2 fixationCount 1', 'Any_Fixation fixationCount 3'])
    expect(await table('--aois', 'Region_1')).toEqual(await table('--aois', 'First'))
    expect(await table('--aois', 'Region_*')).toEqual(await table())
    expect(await table('--aois', 'First,Region_2')).toEqual(await table())

    const bad = await run(['run', made, '--metrics', 'fixationCount', '--aois', 'Nope'])
    expect(bad.code).toBe(2)
    expect(bad.err).toContain('  no AOI or AOI selection Nope. There is Region_1, Region_2, First.')
    expect((await run(['run', made, '--metrics', 'fixationCount', '--aois', 'Nope', '--lenient'])).code).toBe(0)
    // A selection made empty is said to be, and so is one that was asked for twice by name.
    expect((await run(['set', made, '--do', 'selection aois Nothing ='])).code).toBe(0)
    expect((await run(['run', made, '--metrics', 'fixationCount', '--aois', 'Nothing'])).err).toContain('selection Nothing has no AOIs')
    expect((await run(['run', made, '--metrics', 'fixationCount', '--aois', 'First', '--aois', 'Nothing'])).err).toContain('--aois is given twice')

    // The run record keeps the AOIs, and the command that repeats the run.
    const out = join(dir, 'narrow.csv')
    await run(['run', made, '--metrics', 'fixationCount', '--aois', 'First', '--out', out])
    const record = JSON.parse(await readFile(join(dir, 'narrow.run.json'), 'utf8'))
    expect(record.aois).toEqual(['Region_1'])
    expect(record.rerun).toContain('--aois=First')
  })
})

describe('the record of what was read', () => {
  /** The study as the app would open it: the one record of a read its workspace file carries. */
  const recordOf = async (path: string) => {
    const opened = await ingest([new File([await readFile(path)], 'study.gazeplotter')])
    expect(opened.kind).toBe('workspace')
    expect(opened.reads).toHaveLength(1)
    return opened.reads?.[0]
  }

  it('is the app\'s own record, filled, and counts the bytes the parser took in', async () => {
    const { dir, rec } = await study()
    const made = join(dir, 'trust.gazeplotter')
    expect((await run(['set', made, rec])).code).toBe(0)
    const size = (await stat(rec)).size

    // What the app's Source Metadata view reads: names, sizes, date, duration, version and the parse settings.
    const record = await recordOf(made)
    expect(record).toMatchObject({
      status: 'success',
      fileNames: ['rec.csv'],
      fileSizes: [size],
      bytesRead: size,
      parseSettings: { type: expect.any(String), encoding: 'utf-8', columnDelimiter: ',' },
      gazePlotterVersion: expect.any(String),
      clientUserAgent: expect.stringMatching(/^gazeplotter-cli\/\S+ node\/\S+ /),
    })
    expect(record).toHaveProperty('parseDuration')
    expect(new Date((record as { parseDate: string }).parseDate).getTime()).toBeGreaterThan(Date.now() - 60000)

    // inspect prints it, a few lines, right after the version: the files, whether all was read, what was left out.
    const seen = JSON.parse((await run(['inspect', made])).out)
    expect(Object.keys(seen).slice(0, 2)).toEqual(['gazeplotter', 'source'])
    expect(seen.source).toMatchObject({
      reads: [
        {
          files: [`rec.csv: ${size} bytes`],
          sha256: [expect.stringMatching(/^[0-9a-f]{64}$/)],
          read: { bytes: size, of: size, complete: true, format: expect.any(String), encoding: 'utf-8' },
          parsed: { at: expect.any(String), by: expect.stringMatching(/^gazeplotter-cli\//) },
        },
      ],
      excluded: { trialsWithoutFixation: 1 },
    })
    // A few lines, as printed.
    const printed = (await run(['inspect', made])).out.split('\n')
    expect(printed.findIndex(line => line.startsWith('  "capabilities"')) - printed.findIndex(line => line.startsWith('  "source"'))).toBeLessThanOrEqual(12)

    // A later set that reads no recording keeps the record, as it was.
    expect((await run(['set', made, '--do', 'rename stimuli Map_A A'])).code).toBe(0)
    expect(await recordOf(made)).toEqual(record)
  })

  it('takes a folder no format reads whole as its files, each with its hash', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gazeplotter-'))
    const folder = join(dir, 'Exports')
    await mkdir(join(folder, 'day 1'), { recursive: true })
    await writeFile(join(folder, 'day 1', 'rec.csv'), GAZE)
    const made = join(dir, 'study.gazeplotter')
    expect((await run(['set', made, folder])).code).toBe(0)
    const size = (await stat(join(folder, 'day 1', 'rec.csv'))).size
    expect(await recordOf(made)).toMatchObject({ fileNames: ['rec.csv'], fileSizes: [size], bytesRead: size })
    expect(JSON.parse((await run(['inspect', made])).out).source.reads[0]).toMatchObject({ files: [`rec.csv: ${size} bytes`], sha256: [await sha256(join(folder, 'day 1', 'rec.csv'))] })
  })

  /** The BeGaze test folder on disk: events files, frame tables and AOI lists, with pictures, videos, a webcam and an unused file beside them. */
  const beGazeFolder = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gazeplotter-'))
    const folder = join(dir, 'Study')
    for (const f of studyFolder().files) {
      await mkdir(dirname(join(folder, f.path)), { recursive: true })
      await writeFile(join(folder, f.path), f.file instanceof Untouchable ? f.path : Buffer.from(await f.file.arrayBuffer()))
    }
    return { dir, folder }
  }
  const UNREAD = /^Study\/(pic|vid1|vid2|webcam|sub\/unused):/

  it('lists the files a folder read: set writes it whole, without --lenient, and inspect calls the read complete', async () => {
    const { dir, folder } = await beGazeFolder()
    const made = join(dir, 'study.gazeplotter')
    expect((await run(['set', made, folder, '--prompt', 'begaze-eye=right'])).code).toBe(0)
    const read = JSON.parse((await run(['inspect', made])).out).source.reads[0]
    const ev1 = (await stat(join(folder, 'ev1'))).size
    expect(read.files).toContain(`Study/ev1: ${ev1} bytes`)
    expect(read.files).toContain(`Study/experiment.sql: ${(await stat(join(folder, 'experiment.sql'))).size} bytes`)
    expect(read.files.filter((line: string) => UNREAD.test(line))).toEqual([])
    expect(read.read).toMatchObject({ complete: true })
    expect(read.read.bytes).toBe(read.read.of)
    // Each file read is hashed on its own; the videos beside them are not.
    expect(read.sha256).toHaveLength(read.files.length)
    expect(read.sha256[read.files.indexOf(`Study/ev1: ${ev1} bytes`)]).toBe(await sha256(join(folder, 'ev1')))
  })

  it('refuses a folder whose events file was read short', async () => {
    const { dir, folder } = await beGazeFolder()
    const real = DiskFile.open
    // The events file reports 1000 bytes more than it holds: the format takes in what there is.
    const spy = vi.spyOn(DiskFile, 'open').mockImplementation(async (path, name) => {
      const file = await real.call(DiskFile, path, name)
      return name !== 'ev1' ? file : new Proxy(file, { get: (target, key) => (key === 'size' ? target.size + 1000 : Reflect.get(target, key)) })
    })
    try {
      const made = join(dir, 'short.gazeplotter')
      const refused = await call(['set', made, folder, '--prompt', 'begaze-eye=right'])
      expect(refused.code).toBe(2)
      expect(refused.err).toMatch(/read \d+(\.\d+)? (Bytes|KiB|MiB) of \d+(\.\d+)? (Bytes|KiB|MiB) in Study: the files were not read to their end/)
      expect(existsSync(made)).toBe(false)
    } finally {
      spy.mockRestore()
    }
  })

  it('shows a read that stopped short of the size of its file, and refuses to call it done', async () => {
    const { dir, rec } = await study()
    const real = DiskFile.open
    // A reader that reports the file 1000 bytes longer than it is: the parser takes in what there is, and the sizes disagree.
    const spy = vi.spyOn(DiskFile, 'open').mockImplementation(async (path, name) => {
      const file = await real.call(DiskFile, path, name)
      return new Proxy(file, { get: (target, key) => (key === 'size' ? target.size + 1000 : Reflect.get(target, key)) })
    })
    try {
      const made = join(dir, 'short.gazeplotter')
      const size = (await stat(rec)).size
      const refused = await call(['set', made, rec])
      expect(refused.code).toBe(2)
      expect(refused.err).toMatch(/read \d+(\.\d+)? (Bytes|KiB|MiB) of \d+(\.\d+)? (Bytes|KiB|MiB) in rec\.csv: the files were not read to their end/)
      expect(existsSync(made)).toBe(false)

      // Going on anyway writes the study, and says so wherever it is read.
      expect((await call(['set', made, rec, '--lenient'])).code).toBe(0)
      const seen = JSON.parse((await call(['inspect', made])).out)
      expect(seen.source.reads).toMatchObject([{ read: { bytes: size, of: size + 1000, complete: false }, files: [`rec.csv: ${size + 1000} bytes`] }])
    } finally {
      spy.mockRestore()
    }
  })

  it('keeps what was dropped while reading', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gazeplotter-'))
    const rec = join(dir, 'rec.csv')
    const events = join(dir, 'events.csv')
    await writeFile(rec, GAZE)
    // Event rows of a participant with no gaze rows belong to nobody: left out, said when read, and kept in the record.
    await writeFile(events, 'stimulus,participant,eventName,start,duration\nMap_A,P9,Task start,1,0\nMap_A,P9,Task start,2,0\n')
    const made = join(dir, 'dropped.gazeplotter')
    const first = await call(['set', made, rec, events])
    expect(first.code).toBe(0)
    expect(first.err).toMatch(/warning: .*P9/)
    const seen = JSON.parse((await call(['inspect', made])).out)
    expect(seen.source.excluded.trialsWithoutFixation).toBe(1)
    expect(seen.source.reads[0].warnings).toEqual([expect.stringMatching(/P9/)])
    expect((await recordOf(made)) as { warnings?: string[] }).toMatchObject({ warnings: [expect.stringMatching(/P9/)] })
  })
})

describe('a design pattern with literal text', () => {
  const names = ['Map_10pt', 'Map_12pt', 'Text_10pt', 'Text_12pt']
  const make = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gazeplotter-'))
    const rec = join(dir, 'rec.csv')
    const rows = names.flatMap((n, i) => [`${i * 10},P1,${n},A`, `${i * 10 + 1},P1,${n},B`])
    await writeFile(rec, `Time,Participant,Stimulus,AOI\n${rows.join('\n')}\n`)
    return { dir, rec }
  }

  it('says that text around a number belongs in the pattern, and what the pattern is', async () => {
    const { rec } = await make()
    const bare = await run(['inspect', rec, '--do', 'design stimuli = {task}_{step}'])
    expect(bare.code).toBe(0)
    expect(bare.notes).toContain('step: 10pt, 12pt')
    expect(bare.notes).toContain('hint: every step value ends in "pt"; with that text in the pattern the values are numbers: design stimuli = {task}_{step}pt')
    // With the text in the pattern the values are numbers, and nothing more is said.
    const literal = await run(['inspect', rec, '--do', 'design stimuli = {task}_{step}pt'])
    expect(literal.notes).toContain('step: 10, 12')
    expect(literal.notes).not.toContain('hint:')
    // Words that are not numbers around nothing numeric get no hint.
    const words = await run(['inspect', rec, '--do', 'design stimuli = {task}_{step}'])
    expect(words.notes.match(/hint:/g)).toHaveLength(1)
  })
})

describe('what the reviewers found, in the command', () => {
  it('does not refuse a later change because the study was written with a short read', async () => {
    const { dir, rec } = await study()
    const real = DiskFile.open
    const spy = vi.spyOn(DiskFile, 'open').mockImplementation(async (path, name) => {
      const file = await real.call(DiskFile, path, name)
      return new Proxy(file, { get: (target, key) => (key === 'size' ? target.size + 1000 : Reflect.get(target, key)) })
    })
    try {
      const made = join(dir, 'stale.gazeplotter')
      expect((await call(['set', made, rec, '--lenient'])).code).toBe(0)
      // The record says complete: false; a later change that reads nothing is not judged by it again.
      const later = await call(['set', made, '--do', 'rename stimuli Map_A A'])
      expect(later.code).toBe(0)
      expect(JSON.parse((await call(['inspect', made])).out).source.reads[0].read.complete).toBe(false)
    } finally {
      spy.mockRestore()
    }
  })

  it('replays only what was done whole, and keeps what was typed beside it', async () => {
    const { dir, rec } = await study()
    const made = join(dir, 'partial.gazeplotter')
    const done = await call(['set', made, rec, '--lenient', '--do', 'rename aois Nope X', '--do', 'rename stimuli Map_A A'])
    expect(done.code).toBe(0)
    const [entry] = JSON.parse((await call(['inspect', made])).out).history
    // The rename that matched nothing is not a change to repeat.
    expect(entry.do).toEqual(['rename stimuli Map_A A'])
    expect(entry.typed).toEqual(['rename aois Nope X', 'rename stimuli Map_A A'])
  })

  it('refuses an AOI a metric names that no stimulus has, when it is written', async () => {
    const { dir, rec } = await study()
    const refused = await call(['set', join(dir, 'ref.gazeplotter'), rec, '--do', 'metric m = visitCount of aoi Region_9 across mean'])
    expect(refused.code).toBe(2)
    expect(refused.err).toContain('no AOI Region_9. Did you mean Region_1, Region_2?')
    expect(existsSync(join(dir, 'ref.gazeplotter'))).toBe(false)
  })

  it('says why the table is empty when the AOIs refuse every metric asked for', async () => {
    // etvis Task5: Legend and Visualization share 6 fixations, so recurrence is refused there.
    const etvis = new File([await readFile(join(__dirname, '../static/data/etvis.json'))], 'etvis.json')
    const { engine } = await ingest([etvis], { prompts: { 'begaze-eye': 'right', 'tobii-stimuli': 'media' } })
    const data = engine.toDataType()
    if (!data) throw new Error('no study')
    const made = join(await mkdtemp(join(tmpdir(), 'gazeplotter-')), 'etvis.gazeplotter')
    await writeFile(made, Buffer.from(await (await workspaceFile(data)).arrayBuffer()))
    const empty = await call(['run', made, '--metrics', 'rqaRec', '--stimuli', 'Task5'])
    expect(empty.code).toBe(2)
    expect(empty.err).toMatch(
      /^warning: rqaRec on Task5: not computed, (Legend and Visualization|Visualization and Legend) share 6 fixations\.\ngazeplotter: the table has no rows\n$/
    )
  }, 60_000)
})

describe('Outside the stimulus', () => {
  it('has rows only on a stimulus that tells it apart, inspect says which, and --hide-no-aoi drops them with No_AOI', async () => {
    // A video of known size on Map_A; Map_B has no medium.
    const { engine } = await ingest([new File([GAZE], 'rec.csv')])
    const data = engine.toDataType()
    if (!data) throw new Error('no study')
    const made = join(await mkdtemp(join(tmpdir(), 'gazeplotter-')), 'video.gazeplotter')
    const media = mediaTable([{ stimulus: 0, kind: 'video', width: 1920, height: 1080 }])
    await writeFile(made, Buffer.from(await (await workspaceFile({ ...data, media })).arrayBuffer()))

    const stimuli = JSON.parse((await call(['inspect', made])).out).stimuli as { name: string; outside?: true }[]
    expect(stimuli.map(s => [s.name, s.outside])).toEqual([['Map_A', true], ['Map_B', undefined]])

    const aoisOf = async (...argv: string[]) => {
      const { code, out, err } = await call(['run', made, '--metrics', 'fixationCount', '--participants', 'P1', ...argv])
      expect(code, err).toBe(0)
      const rows = out.trim().split('\n').slice(1).map(row => row.split(','))
      return (stimulus: string) => rows.filter(row => row[2] === stimulus).map(row => row[4])
    }
    const all = await aoisOf()
    expect(all('Map_A')).toEqual(['Region_1', 'Region_2', 'No_AOI', 'Outside_Stimulus', 'Any_Fixation'])
    expect(all('Map_B')).toEqual(['Region_1', 'Region_2', 'No_AOI', 'Any_Fixation'])
    expect((await aoisOf('--hide-no-aoi'))('Map_A')).toEqual(['Region_1', 'Region_2', 'Any_Fixation'])
  })
})

describe('--out', () => {
  it('makes its folder, before anything is computed', async () => {
    const { dir, made } = await study()
    const out = join(dir, 'reports', 'wave 2', 'trials.csv')
    const done = await call(['run', made, '--metrics', 'scalar', '--out', out, '--codebook'])
    expect(done.code).toBe(0)
    expect(existsSync(out) && existsSync(join(dir, 'reports', 'wave 2', 'trials.run.json'))).toBe(true)
  })
})

describe('a format question, answered in words', () => {
  it('Tobii: takes media or web, and says so for anything else', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gazeplotter-tobii-'))
    const tsv = join(dir, 'tobii.tsv')
    await writeFile(tsv, testMobileTsvData)
    const asked = await call(['set', join(dir, 'a.gazeplotter'), tsv])
    expect(asked.code).toBe(1)
    expect(asked.err).toContain('The answer is media or web: pass --prompt tobii-stimuli=<answer>')
    const media = await call(['set', join(dir, 'b.gazeplotter'), tsv, '--prompt', 'tobii-stimuli=media'])
    expect(media.code).toBe(0)
    expect(JSON.parse((await call(['inspect', join(dir, 'b.gazeplotter')])).out).source.reads[0].read.prompt).toBe('tobii-stimuli=media')
    // A 1.x choice is refused by name; other text as written.
    for (const [answer, word] of [['intervals', 'intervals'], ['markers IntervalStart;IntervalEnd', 'markers']])
      expect((await call(['set', join(dir, 'd.gazeplotter'), tsv, '--prompt', `tobii-stimuli=${answer}`])).err).toContain(
        `--prompt tobii-stimuli= takes media or web; ${word} was a 1.x choice.`
      )
    expect((await call(['set', join(dir, 'd.gazeplotter'), tsv, '--prompt', 'tobii-stimuli={stimulusWeb:true}'])).err).toContain(
      '--prompt tobii-stimuli= takes media or web, not {stimulusWeb:true}.'
    )
  })

  it('BeGaze: takes left or right', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gazeplotter-begaze-'))
    const txt = join(dir, 'begaze.txt')
    await writeFile(
      txt,
      [
        'Stimulus\tParticipant\tCategory\tEye L/R\tEvent Start Trial Time [ms]\tEvent End Trial Time [ms]\tAOI Name',
        'Map_A\tP1\tFixation\tRight\t0\t100\tRegion_1',
        'Map_A\tP1\tFixation\tLeft\t0\t100\tRegion_1',
      ].join('\n')
    )
    const asked = await call(['set', join(dir, 'a.gazeplotter'), txt])
    expect(asked.code).toBe(1)
    expect(asked.err).toContain('The answer is left or right: pass --prompt begaze-eye=<answer>')
    const right = await call(['set', join(dir, 'b.gazeplotter'), txt, '--prompt', 'begaze-eye=right'])
    expect(right.code).toBe(0)
    expect(right.err).toContain('right eye used')
    expect(JSON.parse((await call(['inspect', join(dir, 'b.gazeplotter')])).out).source.reads[0].read.prompt).toBe('begaze-eye=right')
    expect((await call(['set', join(dir, 'c.gazeplotter'), txt, '--prompt', 'begaze-eye=both'])).err).toContain(
      '--prompt begaze-eye= takes left or right, not both.'
    )
  })

  it('names the questions for an id no format asks', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gazeplotter-question-'))
    const csv = join(dir, 'rec.csv')
    await writeFile(csv, 'Time,Participant,Stimulus,AOI\n0,P1,S,A\n')
    expect((await call(['set', join(dir, 'a.gazeplotter'), csv, '--prompt', 'tobii-parsing-input=media'])).err).toContain(
      '--prompt: no format asks tobii-parsing-input; the questions are tobii-stimuli, begaze-eye.'
    )
  })
})

describe('where operations come from', () => {
  const piped = async (argv: string[], input: string | null) => {
    const err: string[] = []
    const code = await main(argv, { stdout: () => {}, stderr: s => err.push(s), stdin: async () => (input === null ? null : new TextEncoder().encode(input)) })
    return { code, err: err.join('') }
  }

  it('reads them piped in with --do -, as a file is read', async () => {
    const { dir, rec, file } = await study()
    const made = join(dir, 'piped.gazeplotter')
    const done = await piped(['set', made, rec, '--do', '-'], "﻿rename aois Region_1 Face\r\nselection participants Two = P1 P2 # both\r\n")
    expect(done.code).toBe(0)
    expect(done.err).toContain('rename aois Region_1 Face: 2 AOIs in 2 stimuli\n')
    expect(JSON.parse((await call(['inspect', made])).out).history[0].do).toEqual(['rename aois Region_1 Face', 'selection participants Two = P1 P2'])
    // A pipe of no operation is not a change.
    expect((await piped(['set', made, '--do', '-'], '# nothing\n\n')).err).toContain('--do - holds no operation')
    // Nor is a file of none: it would write an empty change.
    const hash = await sha256(made)
    const empty = await call(['set', made, '--do', await file('empty.txt', '# only a comment\n')])
    expect(empty.err).toContain('holds no operation')
    expect(await sha256(made)).toBe(hash)
    // A terminal pipes nothing in: said, not waited on.
    expect((await piped(['set', join(dir, 'none.gazeplotter'), rec, '--do', '-'], null)).err).toContain('--do - reads operations piped in, and nothing is')
  })

  it('says a newer version wrote the lines, when one fails', async () => {
    const { dir, made, file } = await study()
    const ops = await file('ops.txt', '# GazePlotter 9.0.0: gazeplotter set <study> <recordings> --do <this file>\nshade aois Region_1 red\n')
    const failed = await call(['set', made, '--do', ops])
    expect(failed.code).toBe(2)
    expect(failed.err).toContain('these were written by GazePlotter 9.0.0, newer than this')
    // Lines that all apply say nothing of it.
    const fine = await file('fine.txt', '# GazePlotter 9.0.0\nrename aois Region_1 Face\n')
    expect((await call(['set', made, '--do', fine])).err).not.toContain('newer')
    expect(dir).toBeTruthy()
  })

  it('replays the analysis of another study onto new recordings, and says where it came from', async () => {
    const { dir, rec, file } = await study()
    const first = join(dir, 'first.gazeplotter')
    expect((await call(['set', first, rec, '--do', 'rename aois Region_1 Face', '--do', 'selection participants Two = P1 P2'])).code).toBe(0)
    const again = join(dir, 'again.gazeplotter')
    const replayed = await call(['set', again, rec, '--do', first])
    expect(replayed.code).toBe(0)
    expect(replayed.notes).toMatch(/note: --do .*first\.gazeplotter: \d+ operations of its analysis; its plots and media stay in it\n/)
    const seen = JSON.parse((await call(['inspect', again])).out)
    expect(seen.aois).toContain('Face')
    expect(seen.selections.participants).toEqual([{ name: 'Two', members: ['P1', 'P2'] }])
    expect(seen.history[0].from).toEqual([{ name: 'first.gazeplotter', sha256: await sha256(first) }])
    expect((await call(['set', again, first])).err).toContain(`To use the analysis of ${first}: --do ${first}`)
  })

  it('says when files of one call hold the same participant on a stimulus, and whether they look like two sessions', async () => {
    const { dir, rec, file } = await study()
    // The same rows again (a split or re-export): joined, identical rows kept once, said.
    const again = await file('again.csv', GAZE)
    const split = await call(['set', join(dir, 'split.gazeplotter'), rec, again])
    expect(split.code).toBe(0)
    expect(split.err).toMatch(/warning: 3 participant–stimulus cells held by rec\.csv and again\.csv joined \(P1 on Map_A, P2 on Map_A, P1 on Map_B\): \d+ identical rows kept once\n/)
    expect(split.err).not.toContain('two sessions')
    expect(JSON.parse((await call(['inspect', join(dir, 'split.gazeplotter')])).out).source.reads[0].warnings[0]).toContain('joined')
    // Rows of their own over the same span (a second session's trial starts at 0 too, with fixations of
    // other lengths): said as two sessions.
    const second = await file('second.csv', 'Time,Participant,Stimulus,AOI\n0,P1,Map_A,Region_2\n0.7,P1,Map_A,Region_2\n2.2,P1,Map_A,Region_1\n')
    const sessions = await call(['set', join(dir, 'sessions.gazeplotter'), rec, second])
    expect(sessions.err).toContain('held by rec.csv and second.csv joined (P1 on Map_A)')
    expect(sessions.err).toContain('rows that overlap in time but differ in P1 on Map_A: two sessions of one participant? Check them')
  })

  it('adds recordings to a study in place: its analysis holds for them', async () => {
    const { dir, rec, file } = await study()
    const first = join(dir, 'first.gazeplotter')
    expect((await call(['set', first, rec, '--do', 'rename aois Region_1 Face', '--do', 'selection participants Two = P1 P2'])).code).toBe(0)
    const had = await sha256(first)
    const wave2 = await file('wave2.csv', 'Time,Participant,Stimulus,AOI\n0,P3,Map_A,Region_1\n1,P3,Map_A,Region_3\n')
    const added = await call(['set', first, wave2])
    expect(added.code).toBe(0)
    expect(added.err).toContain('added wave2.csv: participants P3\n')
    expect(added.err).toContain(`Wrote ${first}: 3 participants (+1), 2 stimuli\n`)
    expect(added.notes).toContain('note: new AOI names, which no rename of the study covers: Region_3 on Map_A\n')
    expect(added.notes).toContain('note: the new participants are in no participant selection')
    const seen = JSON.parse((await call(['inspect', first])).out)
    expect(seen.participants).toEqual(['P1', 'P2', 'P3'])
    // The study's rename holds for the new recording: P3's Region_1 is Face too.
    expect(seen.stimuli.find((s: { name: string }) => s.name === 'Map_A').aois).toEqual(['Face', 'Region_2', 'Region_3'])
    expect(seen.history.at(-1)).toMatchObject({ recordings: ['wave2.csv'], before: had })
    // The added recording is a read of its own, after the study's, which stays as it was.
    expect(seen.source.reads.map((read: { files: string[] }) => read.files)).toEqual([['rec.csv: 182 bytes'], [`wave2.csv: ${(await stat(wave2)).size} bytes`]])
    expect(seen.source.reads.map((read: { read: { complete: boolean } }) => read.read.complete)).toEqual([true, true])
    expect(seen.source.reads[1].parsed.by).toMatch(/^gazeplotter-cli\//)
    // A recording of a participant already there on that stimulus is refused, and nothing is written.
    const twice = await call(['set', first, rec])
    expect(twice.code).toBe(1)
    expect(twice.err).toContain('both hold P1 on Map_A')
    // Another format puts time 0 elsewhere: refused.
    const tsv = await file('tobii.tsv', testMobileTsvData)
    const kept = await sha256(first)
    const other = await call(['set', first, tsv, '--prompt', 'tobii-stimuli=media'])
    expect(other.code).toBe(1)
    expect(other.err).toContain('formats put time 0 in different places')
    // It guards what is written: --lenient does not get past it.
    expect((await call(['set', first, tsv, '--prompt', 'tobii-stimuli=media', '--lenient'])).code).toBe(1)
    expect(await sha256(first)).toBe(kept)
    // The same rule when the formats come in one call: no study is made.
    const mixed = join(dir, 'mixed.gazeplotter')
    const both = await call(['set', mixed, rec, tsv, '--prompt', 'tobii-stimuli=media'])
    expect(both.code).toBe(1)
    expect(both.err).toContain('formats put time 0 in different places')
    expect(existsSync(mixed)).toBe(false)
  })
})

describe('a study made in the app', () => {
  it('keeps its plots and media through a change', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'gazeplotter-app-'))
    const made = join(dir, 'app.gazeplotter')
    await copyFile(join(__dirname, '../static/data/demo.gazeplotter'), made)
    const open = async () => ingest([(await DiskFile.open(made, 'app.gazeplotter')) as unknown as File])
    const before = await open()
    const sizes = (blobs: Record<number, Blob> = {}) => Object.fromEntries(Object.entries(blobs).map(([id, b]) => [id, b.size]))
    expect(before.gridItems?.length).toBeGreaterThan(0)
    expect(Object.keys(before.mediaBlobs ?? {}).length).toBeGreaterThan(0)
    // Read now: the blobs are slices of the file that the change replaces.
    const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer())
    const first = await bytes(before.mediaBlobs![0])
    expect((await call(['set', made, '--do', 'selection participants Pair = Astrid Luca'])).code).toBe(0)
    const after = await open()
    expect(after.gridItems).toEqual(before.gridItems)
    expect(sizes(after.mediaBlobs)).toEqual(sizes(before.mediaBlobs))
    expect(await bytes(after.mediaBlobs![0])).toEqual(first)
  })

  it('keeps its gaze samples through a change', async () => {
    // Stored entries open as slices of the study on disk, which the change writes over.
    const buffers = new SampleBuffers()
    buffers.begin(500, 'left', false, false)
    for (let i = 0; i < 500; i++) {
      buffers.timeUs[i] = i * 3333
      buffers.lx[i] = 100 + i
      buffers.ly[i] = 200 - i
    }
    const packed = await buffers.pack(300, null)
    const data = makeDataType([[[[0, 100, 0]], [[0, 80, 0]]]], { participants: tableOfNames(['P1', 'P2']) })
    const withSamples = { ...data, evidence: { ...data.evidence, samples: [{ recording: 0, importRecord: null, ...packed }] } }
    const dir = await mkdtemp(join(tmpdir(), 'gazeplotter-samples-'))
    const made = join(dir, 'samples.gazeplotter')
    await writeFile(made, Buffer.from(await (await workspaceFile(withSamples)).arrayBuffer()))
    const samplesOf = async () => {
      const [record] = (await readStudy(made)).evidence.samples
      const { timeUs, columns } = await readSamples(record, ['lx', 'ly'])
      return [Array.from(timeUs), ...columns.map(c => Array.from(c))]
    }
    const before = await samplesOf()
    expect((await call(['set', made, '--do', 'rename participants P1 P9'])).code).toBe(0)
    expect(await samplesOf()).toEqual(before)
    expect((await call(['inspect', made])).code).toBe(0)
  })

  it('prints the source block with the same keys when there is nothing to list', async () => {
    // A study with no record of a read (saved before 1.7.0) and no AOIs that share a fixation.
    const dir = await mkdtemp(join(tmpdir(), 'gazeplotter-'))
    const { engine } = await ingest([new File([GAZE], 'rec.csv')])
    const data = engine.toDataType()
    if (!data) throw new Error('no study')
    const made = join(dir, 'bare.gazeplotter')
    await writeFile(made, Buffer.from(await (await workspaceFile(data)).arrayBuffer()))
    const seen = JSON.parse((await call(['inspect', made])).out)
    expect(Object.keys(seen).slice(0, 2)).toEqual(['gazeplotter', 'source'])
    expect(seen.source).toEqual({ reads: [], excluded: { trialsWithoutFixation: 1, malformedTrials: 0 }, overlaps: [] })
  })

  it('says which names in the file a name shown stands for', async () => {
    const seen = JSON.parse((await call(['inspect', join(__dirname, '../static/data/demo.gazeplotter')])).out)
    expect(seen.renamed.aois['Women faces']).toEqual(['Maid-head', 'Mother-head', 'Wife-head', 'Cook'])
    expect(seen.renamed.stimuli['Promo video']).toEqual(['Video'])
    // The lists of names stay lists of names.
    expect(seen.participants.every((p: unknown) => typeof p === 'string')).toBe(true)
    expect(seen.renamed.participants).toBeUndefined()
  })
})

describe('heap for large input', () => {
  const base = { limitMB: 4096, totalMB: 16000, inputBytes: 0 }
  it('stays put for small input', () => expect(heapToRaise(base)).toBeNull())
  it('rises to most of the machine for big input', () =>
    expect(heapToRaise({ ...base, inputBytes: 8 * 2 ** 30 })).toBe(13600))
  it('does not shrink or restart for nothing', () =>
    expect(heapToRaise({ ...base, limitMB: 16000, inputBytes: 8 * 2 ** 30 })).toBeNull())
  it('yields to the user\'s own flag', () =>
    expect(heapToRaise({ ...base, inputBytes: 8 * 2 ** 30, nodeOptions: '--max-old-space-size=2048' })).toBeNull())
  it('takes an explicit size', () => expect(heapToRaise({ ...base, override: '9000' })).toBe(9000))
})
