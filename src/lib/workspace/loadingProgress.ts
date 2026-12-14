import type { ClassifyProgress } from '$lib/data/engine/dataEngine.svelte'
import type { LoadOrigin } from '$lib/session/ingestService.svelte'
import type { LoadProgress } from '$lib/data/ingest/types'
import { count } from '$lib/data/library/format'
import { formatSizeProgress } from '$lib/shared/format'

/** What the workspace waits for before its plots can draw: the app, a download, a read, or the eye movements being classified. */
export type LoadingPhase = 'start' | 'download' | 'read' | 'classify'

/**
 * One description of the loading card (`IndicatorLoading`): its title, what
 * is read or counted, how far it is, and the download's own notes. Pure: the
 * card reads only this.
 */
export interface LoadingProgress {
  phase: LoadingPhase
  title: string
  /** What is read, as the card names it ("data.csv from osf.io"); null when the amount says it all. */
  source: string | null
  /** What is counted so far, and of how much; null before anything is read. */
  amount: { loaded: number; total: number | null; unit: 'bytes' | 'recordings'; sizePending: boolean } | null
  /** 0 to 1 for the ring; null while a spinner stands in for it (no total yet). */
  fraction: number | null
  /** Between download attempts. */
  waiting: LoadProgress['waiting']
  /** A download of the host's data, which the user's own files may replace. */
  skippable: boolean
}

const TITLES: Record<LoadingPhase, string> = {
  // The splash names the app right above: the line says only what happens.
  start: 'Starting',
  download: 'Downloading data',
  read: 'Reading data',
  classify: 'Classifying eye movements',
}

/** What the workspace is waiting for: the ingest first (a download, then its read), else the setting's classification, else the app itself. */
export function loadingProgress(
  ingest: { download: LoadProgress | null; reading: LoadProgress | null; downloadOrigin: LoadOrigin | null },
  classify: ClassifyProgress | null
): LoadingProgress {
  // A download and the parse after it read the same way, so the file line stays put.
  const bytes = ingest.download ?? ingest.reading
  if (bytes) {
    return {
      phase: ingest.download ? 'download' : 'read',
      title: TITLES[ingest.download ? 'download' : 'read'],
      source: bytes.source ?? null,
      amount: { loaded: bytes.loaded, total: bytes.total, unit: 'bytes', sizePending: bytes.sizePending ?? false },
      // Null until bytes flow, and while a read has no total yet.
      fraction: bytes.total && bytes.loaded > 0 ? bytes.loaded / bytes.total : null,
      waiting: ingest.download?.waiting ?? null,
      skippable: ingest.download !== null && ingest.downloadOrigin !== 'link',
    }
  }
  if (classify) {
    return {
      phase: 'classify',
      title: TITLES.classify,
      source: null,
      amount: { loaded: classify.done, total: classify.total, unit: 'recordings', sizePending: false },
      fraction: classify.total > 0 ? classify.done / classify.total : null,
      waiting: null,
      skippable: false,
    }
  }
  return { phase: 'start', title: TITLES.start, source: null, amount: null, fraction: null, waiting: null, skippable: false }
}

/** The amount as the card says it, `shown` being the count as it glides toward `amount.loaded`; empty while a read has no total yet. */
export function amountLine(progress: LoadingProgress, shown: number): string {
  const amount = progress.amount
  if (!amount) return ''
  if (amount.unit === 'recordings') return `${count(Math.round(shown))} of ${count(amount.total ?? 0)} recordings`
  // A read has no total until its formats have named what they read: only the title shows.
  if (amount.total === null && progress.phase === 'read') return ''
  // No byte and no size yet: the server has not answered, and "0 Bytes" would say it had.
  if (amount.total === null && amount.loaded === 0) return 'Waiting for the server'
  if (amount.total === null) return `${formatSizeProgress(shown, null)} downloaded${amount.sizePending ? '' : ', total size unknown'}`
  // Before the first byte the total is just the size: "4.0 MiB".
  if (progress.fraction === null) return formatSizeProgress(amount.total, null)
  return formatSizeProgress(shown, amount.total)
}
