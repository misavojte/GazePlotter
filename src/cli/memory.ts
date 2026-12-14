import { spawnSync } from 'node:child_process'
import { readdirSync, statSync } from 'node:fs'
import { totalmem } from 'node:os'
import { join } from 'node:path'
import { getHeapStatistics } from 'node:v8'

/** Input this large may need more than Node's default heap. */
const BIG_INPUT_BYTES = 256 * 1024 * 1024
/** Share of machine memory V8 may use; the rest is for buffers and the OS. */
const HEAP_SHARE = 0.85
const MB = 1024 * 1024

export interface HeapFacts {
  limitMB: number
  totalMB: number
  inputBytes: number
  /** NODE_OPTIONS and GAZEPLOTTER_MAX_MEMORY (MB) as they stand. */
  nodeOptions?: string
  override?: string
}

/**
 * Heap size (MB) to restart with, or null to run as is. V8's default ~4 GB cap
 * is a start-up flag, so it cannot be raised inside a running process.
 */
export function heapToRaise(f: HeapFacts): number | null {
  if (/max[-_]old[-_]space[-_]size/.test(f.nodeOptions ?? '')) return null // the user chose
  const wanted = Number(f.override) || (f.inputBytes >= BIG_INPUT_BYTES ? Math.floor(f.totalMB * HEAP_SHARE) : 0)
  return wanted > f.limitMB * 1.1 ? wanted : null
}

/** Total bytes of the paths that are files, and of every file in the paths that are folders. */
export function inputBytes(paths: string[]): number {
  let sum = 0
  for (const path of paths) {
    try {
      const s = statSync(path)
      if (s.isFile()) sum += s.size
      else if (s.isDirectory()) sum += inputBytes(readdirSync(path).map(name => join(path, name)))
    } catch {
      // not a file: the command reports it
    }
  }
  return sum
}

/** Exit codes of a V8 abort, i.e. out of memory (3 on Windows, 134 elsewhere). */
const ABORTED = [3, 134]

/** Restarts with a larger heap when the input calls for it; returns the exit code, or null to go on in this process. */
export function runWithLargerHeap(paths: string[], script: string, args: string[]): number | null {
  const totalMB = Math.floor(totalmem() / MB)
  const mb = heapToRaise({
    limitMB: getHeapStatistics().heap_size_limit / MB,
    totalMB,
    inputBytes: inputBytes(paths),
    nodeOptions: process.env.NODE_OPTIONS,
    override: process.env.GAZEPLOTTER_MAX_MEMORY,
  })
  if (mb === null) return null
  const child = spawnSync(process.execPath, [`--max-old-space-size=${mb}`, ...process.execArgv, script, ...args], {
    stdio: 'inherit',
  })
  if (child.error) {
    process.stderr.write(`warning: cannot restart with a larger heap (${child.error.message}); going on with the default
`)
    return null
  }
  const status = child.status ?? 1
  if (child.signal || ABORTED.includes(status))
    process.stderr.write(
      `gazeplotter: stopped by the system (${child.signal ?? `exit ${status}`}), most likely out of memory: ` +
        `heap ${mb} MiB of ${totalMB} MiB in this machine. Parsed recordings are held in memory: ` +
        `close other programs, or give less (split the file, or one part of the study).
`
    )
  return status
}
