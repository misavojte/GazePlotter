import type {
  ArchiveFormatDefinition,
  ArchiveFormatInput,
  StreamFormatDefinition,
  WorkspaceFormatDefinition,
} from './format'
import { buildParseSettings } from './format'
import type { IngestContext } from './context'
import type { IngestResult } from './result'
import { DatasetBuilder } from './sink'
import type { IngestSource, SourceProbe } from './source'
import { drainSource, openSource, probeFromBytes, sourceBlob } from './source'
import type { ParseSettings } from '../types'
import { answerText, answerWords, readAnswer, type Answer } from './question'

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
 *  1. WORKSPACE PRECEDENCE — if the FIRST source is a workspace file, every
 *     source must be one: they combine into one result (see
 *     `workspace/combine.ts`), and anything else in the upload is an error.
 *  2. Archive sources (matched by file name) are read first, as one group,
 *     by their format.
 *  3. Remaining sources are content-detected and read sequentially in
 *     upload order into the shared sink — order matters, because the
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
    const sources = this.pending

    // 1. Workspace precedence (the first source decides).
    if (await this.workspaceFormatOf(sources[0])) {
      const defs = []
      for (const source of sources) {
        const def = await this.workspaceFormatOf(source)
        if (!def) throw new Error(`${source.name} is not a GazePlotter workspace. Workspaces combine only with other workspaces.`)
        defs.push(def)
      }
      const read = []
      for (const [i, source] of sources.entries()) {
        read.push({ name: source.name, workspace: await defs[i].read(await sourceBlob(source), this.ctx) })
      }
      if (read.length === 1) return read[0].workspace
      // Lazy like the workspace reads: only a multi-workspace upload needs it.
      const { combineWorkspaces } = await import('../workspace/combine')
      return combineWorkspaces(read)
    }

    const sink = new DatasetBuilder()
    let lastSettings: ParseSettings | null = null

    // 2. Archive group (claimed by file name, read together).
    let archiveDef: ArchiveFormatDefinition | null = null
    const archiveInputs: ArchiveFormatInput[] = []
    const streamSources: IngestSource[] = []
    for (const source of sources) {
      const def = this.formats.archive.find(f => f.matchesFileName(source.name))
      if (def && (archiveDef === null || archiveDef === def)) {
        archiveDef = def
        archiveInputs.push({
          name: source.name,
          bytes: await drainSource(source),
        })
      } else {
        streamSources.push(source)
      }
    }
    const formats: string[] = []
    if (archiveDef) {
      const { settings } = await archiveDef.read(archiveInputs, sink, this.ctx)
      lastSettings = settings
      formats.push(settings.type)
    }

    // 3. Stream sources, sequentially, in upload order; a question is asked once per upload.
    const answers = new Map<string, Answer>()
    for (const source of streamSources) {
      const opened = await openSource(source)
      const probe = probeFromBytes(source.name, opened.firstChunk)
      const match = detectStreamFormat(this.formats.stream, probe)
      if (!match) throw new Error('Unknown file type')

      const ask = match.def.ask?.when(match.typeId, probe) ? match.def.ask.question : null
      let answer: Answer | null = null
      let answered = ''
      if (ask) {
        if (!answers.has(ask.id)) {
          const text = await this.ctx.prompt(ask.id)
          const read = readAnswer(ask, text)
          if (!read) throw new Error(`${source.name}: ${ask.id} is ${answerWords(ask)}, not ${text || 'nothing'}`)
          answers.set(ask.id, read)
        }
        answer = answers.get(ask.id)!
        answered = `${ask.id}=${answerText(answer)}`
      }
      const settings = buildParseSettings(match.def, match.typeId, probe, answered)
      sink.beginFile(settings, match.def.emptyDatasetError?.(answer) ?? null, source.name)
      await match.def.read(
        { opened, typeId: match.typeId, probe, settings, answer },
        sink,
        this.ctx
      )
      lastSettings = settings
      formats.push(settings.type)
    }

    if (lastSettings === null) throw new Error('Unknown file type')
    const data = sink.buildFinalData()
    return {
      kind: 'dataset',
      data,
      settings: lastSettings,
      formats,
      ...(sink.warnings.length > 0 ? { warnings: [...sink.warnings] } : {}),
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
