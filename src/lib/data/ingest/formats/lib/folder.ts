import type { ArchiveFormatInput } from '../../kernel/format'
import type { IngestContext } from '../../kernel/context'
import type { ReadFile } from '../../kernel/result'
import type { DatasetSink } from '../../kernel/sink'

/** The folder a path is in, at the top of the upload; null for a file dropped on its own. */
const rootOf = (path: string): string | null => {
  const at = path.indexOf('/')
  return at < 0 ? null : path.slice(0, at)
}

/**
 * The files of every folder at the top of the upload whose index file
 * `index` (a path inside the folder) `accepts`: given the index and whether
 * the folder holds a path.
 */
export async function claimFolders(files: readonly ArchiveFormatInput[], index: string, accepts: (index: Blob, has: (path: string) => boolean) => Promise<boolean>): Promise<ArchiveFormatInput[]> {
  const paths = new Set(files.map(f => f.path))
  const roots: string[] = []
  for (const f of files) {
    const root = rootOf(f.path)
    if (root !== null && f.path === `${root}/${index}` && (await accepts(f.file, path => paths.has(`${root}/${path}`)))) roots.push(root)
  }
  return files.filter(f => roots.includes(rootOf(f.path) ?? ''))
}

/**
 * The one folder of `inputs` (refused when they span several, naming `what`
 * is read at a time): its root, its files by path inside it, `count` to report
 * a file as read once, after reading it, with the bytes it gave (its size
 * unless the format measured them, so a file cut short shows); `reads` to name, as soon as
 * the format knows and before it counts any file, every file it will read, so
 * all the others leave the progress total at once; and `skipRest` at the end
 * for files it did not read after all, which returns the files read by their
 * paths in the upload, each with its size on disk. Progress then moves only
 * with what is read, and its total is the sum of the files read. `note` warns
 * `text` under the folder's name when `n` is above 0.
 */
export function claimedFolder(inputs: readonly ArchiveFormatInput[], what: string, ctx: IngestContext, sink: DatasetSink) {
  const roots = [...new Set(inputs.map(input => rootOf(input.path) ?? ''))]
  if (roots.length !== 1) throw new Error(`${roots.join(', ')}: ${what} is read at a time; load them one by one.`)
  const root = roots[0]
  const files = new Map<string, Blob>(inputs.map(input => [input.path.slice(root.length + 1), input.file]))
  const done = new Set<string>()
  const read: ReadFile[] = []
  const settle = (path: string, taken: boolean, gave?: number) => {
    const blob = files.get(path)
    if (!blob || done.has(path)) return
    done.add(path)
    if (!taken) return ctx.skipBytes(blob.size)
    read.push({ name: `${root}/${path}`, bytes: blob.size })
    ctx.reportBytes(gave ?? blob.size)
  }
  return {
    root,
    files,
    note: (n: number, text: string) => {
      if (n > 0) sink.addWarning(`${root}: ${text}`)
    },
    count: (path: string, gave?: number) => settle(path, true, gave),
    reads: (paths: Iterable<string>) => {
      const kept = new Set(paths)
      files.forEach((_, path) => {
        if (!kept.has(path)) settle(path, false)
      })
    },
    skipRest: (): ReadFile[] => {
      files.forEach((_, path) => settle(path, false))
      return read
    },
  }
}
