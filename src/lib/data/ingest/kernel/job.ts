import type {
  ArchiveFormatDefinition,
  ArchiveFormatInput,
  AskQuestion,
  StreamFormatDefinition,
  WorkspaceFormatDefinition,
} from './format'
import { buildParseSettings } from './format'
import type { IngestContext } from './context'
import type { IngestResult, ReadFile, ScreenRead } from './result'
import { SegmentWriter } from './segmentWriter'
import type { IngestSource, SourceProbe } from './source'
import { openSource, probeFromBytes, sourceBlob } from './source'
import type { ParseSettings } from '../types'
import { answerText, readAnswer, refusal, type Answer, type IngestQuestion } from './question'

/**
 * The formats a job dispatches over. Injected (the kernel never imports
 * concrete formats) — production passes `FORMAT_REGISTRY` from
 * `../formats/registry`, tests pass whatever they need.
 */
export interface FormatRegistry {
  readonly stream: readonly StreamFormatDefinition[]
  readonly archive: readonly ArchiveFormatDefinition[]
  readonly workspace: readonly WorkspaceFormatDefinition[]
}

/**
 * First stream format (in registry order) whose `detect` resolves the
 * probe. Registry order IS the specificity contract — see
 * `formats/registry.ts`.
 */
export function detectStreamFormat(
  formats: readonly StreamFormatDefinition[],
  probe: SourceProbe
): { def: StreamFormatDefinition; typeId: string } | null {
  for (const def of formats) {
    const typeId = def.detect(probe)
    if (typeId !== null) return { def, typeId }
  }
  return null
}

/**
 * One upload = one job. Sources are added as they arrive (in `fileNames`
 * order); when the last one is in, the job runs and produces the result.
 *
 * Routing rules (all characterized in tests):
 *  1. WORKSPACES: workspace files (by name or content, anywhere in the
 *     upload) are the study; several combine into one (see
 *     `workspace/combine.ts`). Recordings uploaded with a study are added
 *     to it as a later collection, matched by name: the study's name map
 *     (its parts, renames and joins) applies first, so the recordings
 *     decide no AOI, participant or stimulus.
 *  2. Archive formats claim their files (a Pupil Cloud .zip by name, a
 *     BeGaze experiment folder by its index) and read them first, each its
 *     own group, taking every file by reference. A file in a folder (its
 *     path has one) is read with its folder: the upload kept the folder
 *     together because a format claims it, so it is never a workspace.
 *  3. Remaining sources are content-detected and read sequentially in
 *     upload order into the shared sink. Order matters, because the
 *     writer's dictionaries assign stimulus/participant ids first-seen.
 */
export class IngestJob {
  private readonly pending: IngestSource[] = []

  constructor(
    private readonly fileNames: string[],
    private readonly formats: FormatRegistry,
    private readonly ctx: IngestContext
  ) {}

  get isComplete(): boolean {
    return this.pending.length >= this.fileNames.length
  }

  /**
   * Add the next source. Returns the result once all expected sources
   * (one per entry in `fileNames`) have been added, null before that.
   */
  async add(source: IngestSource): Promise<IngestResult | null> {
    this.pending.push(source)
    if (!this.isComplete) return null
    return await this.run()
  }

  private async run(): Promise<IngestResult> {
    // 1. Workspaces: the study, read first; the other sources are recordings.
    const studies: { name: string; workspace: IngestResult }[] = []
    const recordings: IngestSource[] = []
    for (const source of this.pending) {
      const def = source.name.includes('/') ? undefined : await this.workspaceFormatOf(source)
      if (def) studies.push({ name: source.name, workspace: await def.read(await sourceBlob(source), this.ctx) })
      else recordings.push(source)
    }
    if (studies.length === 0) return await this.readRecordings(recordings, this.ctx)
    if (studies.length === 1 && recordings.length === 0) return studies[0].workspace
    // Lazy like the workspace reads: only a combining upload needs it.
    const { combineWorkspaces } = await import('../workspace/combine')
    const study = studies.length > 1 ? await combineWorkspaces(studies) : studies[0].workspace
    if (recordings.length === 0) return study

    const added = await this.readRecordings(recordings, this.ctx)
    if (added.kind !== 'dataset' || study.kind !== 'workspace') throw new Error('No files to ingest')
    // Counted before the join, which writes into the study.
    const participantsBefore = study.data.participants.order.length
    // The study is the base: its ids, layout and library stay. The recordings bring no library of
    // their own, so a starter metric the study replaced does not come back beside it.
    const combined = await combineWorkspaces(
      [
        { name: studies.map(s => s.name).join(', '), workspace: study },
        {
          name: recordings.map(s => s.name).join(', '),
          workspace: { kind: 'workspace', version: study.version, data: { ...added.data, metricInstances: [] }, reads: [], gridItems: [] },
        },
      ],
      { base: 'first', reimport: true }
    )
    // A study's screens are its own: pictures, videos and AOIs a folder brings are not put on them here.
    const screensLeft = added.screens.length > 0 ? [`${added.screens.length} screens of ${recordings[0].name.split('/')[0]} not added to the study: load the folder on its own to see them.`] : []
    const warnings = [...(combined.warnings ?? []), ...(added.warnings ?? []), ...screensLeft]
    return {
      ...combined,
      ...(warnings.length > 0 ? { warnings } : {}),
      appended: {
        files: added.files,
        settings: added.settings,
        formats: added.formats ?? [added.settings.type],
        bytesRead: added.bytesRead,
        participants: combined.data.participants.order.length - participantsBefore,
        report: added.report ?? [],
      },
    }
  }

  /** Recordings into one fresh dataset: archives first, then streams in upload order. */
  private async readRecordings(sources: readonly IngestSource[], host: IngestContext): Promise<Extract<IngestResult, { kind: 'dataset' }>> {
    // The bytes the parsers take in, counted as they read: a read that stops short shows against the files' sizes.
    let bytesRead = 0
    const ctx: IngestContext = {
      prompt: (id, payload) => host.prompt(id, payload),
      reportBytes: (n, force) => {
        bytesRead += n
        host.reportBytes(n, force)
      },
      skipBytes: n => host.skipBytes(n),
    }
    const files: ReadFile[] = []
    const sink = new SegmentWriter()
    let lastSettings: ParseSettings | null = null
    const formats: string[] = []
    const screens: ScreenRead[] = []

    // One question is asked once per upload, whichever format asks it.
    const answers = new Map<string, Answer>()
    const ask = async (question: IngestQuestion, file: string): Promise<Answer> => {
      const known = answers.get(question.id)
      if (known) return known
      const text = await ctx.prompt(question.id)
      const read = readAnswer(question, text)
      if (!read) throw new Error(`${file}: ${question.id} is ${refusal(question, text)}`)
      answers.set(question.id, read)
      return read
    }

    // 2. Archive groups, claimed by their formats, each read by reference.
    let left: IngestSource[] = [...sources]
    for (const def of this.formats.archive) {
      const offered: ArchiveFormatInput[] = left.flatMap(source => (source.blob ? [{ path: source.name, file: source.blob }] : []))
      const claimed = await def.claim(offered)
      if (claimed.length === 0) continue
      const taken = new Set(claimed.map(input => input.path))
      left = left.filter(source => !taken.has(source.name))
      let answered = ''
      const askFor: AskQuestion = async question => {
        const answer = await ask(question, claimed[0].path.split('/')[0])
        answered = `${question.id}=${answerText(answer)}`
        return answer
      }
      sink.madeBy(def.software ?? '', def.frame)
      const read = await def.read(claimed, sink, ctx, askFor)
      lastSettings = { type: def.id, rowDelimiter: '\n', columnDelimiter: def.columnDelimiter, encoding: 'utf-8', userInputSetting: answered, headerRowId: 0 }
      formats.push(def.id)
      screens.push(...read.screens)
      files.push(...read.files)
    }

    // 3. Stream sources, sequentially, in upload order.
    for (const source of left) {
      const before = bytesRead
      const opened = await openSource(source)
      const probe = probeFromBytes(source.name, opened.firstChunk)
      const match = detectStreamFormat(this.formats.stream, probe)
      if (!match) throw new Error('Unknown file type')

      const question = match.def.ask?.when(match.typeId, probe) ? match.def.ask.question : null
      let answer: Answer | null = null
      let answered = ''
      if (question) {
        answer = await ask(question, source.name)
        answered = `${question.id}=${answerText(answer)}`
      }
      const settings = buildParseSettings(match.def, match.typeId, probe, answered)
      sink.beginFile(settings, source.name, match.def.software ?? '', match.def.frame, match.def.intervalMarkers)
      await match.def.read(
        { opened, typeId: match.typeId, probe, settings, answer },
        sink,
        ctx
      )
      lastSettings = settings
      formats.push(settings.type)
      // Its size on disk; a stream without a file behind it, what was read of it.
      files.push({ name: source.name, bytes: source.blob?.size ?? bytesRead - before })
    }

    if (lastSettings === null) throw new Error('Unknown file type')
    await sink.samplesPacked()
    const data = sink.buildFinalData()
    return {
      kind: 'dataset',
      data,
      settings: lastSettings,
      formats,
      ...(sink.warnings.length > 0 ? { warnings: [...sink.warnings] } : {}),
      ...(sink.report.length > 0 ? { report: [...sink.report] } : {}),
      screens,
      files,
      bytesRead,
    }
  }

  /** The workspace format claiming a source: by file name, else by content. */
  private async workspaceFormatOf(source: IngestSource): Promise<WorkspaceFormatDefinition | undefined> {
    const byName = this.formats.workspace.find(f => f.matchesFileName(source.name))
    if (byName || !source.blob) return byName
    for (const f of this.formats.workspace) {
      if (await f.matchesContent?.(source.blob)) return f
    }
    return undefined
  }
}
