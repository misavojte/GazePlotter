import { spawnSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { totalmem } from 'node:os'
import { getHeapStatistics } from 'node:v8'

/** Input this large may need more heap than Node's default, so a run is worth restarting for. */
const BIG_INPUT_BYTES = 256 * 1024 * 1024
/** Share of the machine's memory V8 may use; the rest is for Node's buffers and the OS. */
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
 * The heap size (MB) to restart with, or null to run as is. Node caps V8's
 * heap at about 4 GB by default however much memory the machine has, so a
 * multi-gigabyte recording dies (or is cut off) at that cap. The cap is a
 * start-up flag and cannot be raised from inside a running process.
 */
export function heapToRaise(f: HeapFacts): number | null {
  if (/max[-_]old[-_]space[-_]size/.test(f.nodeOptions ?? '')) return null // the user chose
  const wanted = Number(f.override) || (f.inputBytes >= BIG_INPUT_BYTES ? Math.floor(f.totalMB * HEAP_SHARE) : 0)
  return wanted > f.limitMB * 1.1 ? wanted : null
}

/** Total bytes of the paths that are files; anything else counts nothing. */
export function inputBytes(paths: string[]): number {
  let sum = 0
  for (const path of paths) {
    try {
      const s = statSync(path)
      if (s.isFile()) sum += s.size
    } catch {
      // not a file: the command reports it
    }
  }
  return sum
}

/** Exit codes of a process that V8 aborted: out of memory ends this way (3 on Windows, 134 elsewhere). */
const ABORTED = [3, 134]

/**
 * Restarts this script with a larger heap when its input calls for one; returns
 * the exit code, or null when the run should go on in this process (no restart
 * wanted, or none possible: said, and the run goes on with the default heap).
 */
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
        `heap ${mb} MB of ${totalMB} MB in this machine. Parsed recordings are held in memory: ` +
        `close other programs, or give less (split the file, or one part of the study).
`
    )
  return status
}
