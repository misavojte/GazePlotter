import { CsvFile, type CsvFormatOptions } from '../encoders/csv'

/** Where a mapper writes its rows: each recording announced, then its rows. */
export interface RowSink {
  recording(stimulus: string, participant: string): void
  row(cells: unknown[]): void
}

/** A mapper's rows, written into whatever sink it is given, one recording at a time. */
export type RowSource = (sink: RowSink) => void

/** A table to export: the columns of a recording's rows, and the rows. */
export type ExportTable = { header: string[]; rows: RowSource }

/** One CSV of every row, the recording's stimulus and participant in front. */
export function unifiedCsv({ header, rows }: ExportTable, options?: CsvFormatOptions): Blob {
  const file = new CsvFile(['stimulus', 'participant', ...header], options)
  let names: [string, string] = ['', '']
  rows({
    recording: (stimulus, participant) => (names = [stimulus, participant]),
    row: cells => file.add([...names, ...cells]),
  })
  return file.blob()
}

/** One `<stimulus>_<participant>` CSV per recording with rows. */
export function batchCsvs({ header, rows }: ExportTable, options?: CsvFormatOptions): { fileName: string; content: Blob }[] {
  const files: { fileName: string; file: CsvFile }[] = []
  let next = ''
  let file: CsvFile | null = null
  rows({
    recording: (stimulus, participant) => {
      next = `${stimulus}_${participant}`
      file = null
    },
    row: cells => {
      if (!file) files.push({ fileName: next, file: (file = new CsvFile(header, options)) })
      file.add(cells)
    },
  })
  return files.map(({ fileName, file }) => ({ fileName, content: file.blob() }))
}
