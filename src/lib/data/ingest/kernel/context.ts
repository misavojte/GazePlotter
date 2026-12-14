/**
 * Context the job hands to formats — the only two capabilities a format may
 * use besides the sink. Injected (never imported) so the kernel runs
 * identically inside the Web Worker, in tests, and in any future host.
 */
export interface IngestContext {
  /**
   * Ask the user for input via a registered prompt (see
   * `src/lib/session/ingestPrompts.ts` for the main-thread prompt registry).
   * Resolves with the user's value, or the prompt's cancel fallback.
   *
   * INVARIANT: the job processes sources sequentially, so at most one
   * prompt is ever pending — implementations may assume no concurrency.
   */
  prompt(promptId: string, payload?: unknown): Promise<string>

  /**
   * Report input bytes read, for progress. `force` bypasses the host's
   * throttling (used after coarse-grained units like a whole zip). The host
   * shows a total from the first bytes reported on: a format skips what it
   * will not read before it reports any.
   */
  reportBytes(byteLength: number, force?: boolean): void

  /**
   * Report input bytes the import will never read (a folder's videos, a
   * recording's webcam stream, a workspace's media kept as slices): they
   * leave the progress total, so progress measures only what is read.
   */
  skipBytes(byteLength: number): void
}
