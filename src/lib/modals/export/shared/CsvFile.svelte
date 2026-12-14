<script module lang="ts">
  import type { DecimalSeparator } from '$lib/data/export/encoders/csv'
  import type { ExportNaming } from '$lib/data/export/types'
  import type { Step } from '$lib/shared/components/steps/step'
  import { readExportMemory, rememberExport } from './exportMemory'
  import { csvConventionsSummary } from './helpers'

  /** The file choices of a CSV data export. The conventions start from the
   *  last export's and are remembered when the next one starts. */
  export class CsvFileChoices {
    exportType = $state<'csv' | 'individual-csv'>('csv')
    naming = $state<ExportNaming>('displayed')
    private remembered = readExportMemory()
    delimiter = $state(this.remembered.delimiter)
    decimalSeparator = $state<DecimalSeparator>(this.remembered.decimalSeparator)

    /** Remembers the conventions; returns the export's file options. */
    commit() {
      const { exportType, naming, delimiter, decimalSeparator } = this
      rememberExport({ delimiter, decimalSeparator })
      return { exportType, naming, csvOptions: { delimiter, decimalSeparator } }
    }
  }

  /** The file step of every CSV export: a good default, so passed over until changed. */
  export function csvFileStep(file: CsvFileChoices): Step {
    return {
      id: 'file',
      title: 'File',
      answer: [
        file.exportType === 'csv' ? 'One CSV file' : 'One CSV file each, zipped',
        file.naming === 'displayed' ? 'displayed names' : 'imported names',
        ...csvConventionsSummary(file.delimiter, file.decimalSeparator),
      ].join(', '),
      missing: null,
      skip: true,
    }
  }
</script>

<script lang="ts">
  import type { Snippet } from 'svelte'
  import { Select } from '$lib/shared/components'
  import { FieldGrid } from '$lib/modals'
  import { CSV_DECIMAL_SEPARATOR_OPTIONS, CSV_DELIMITER_OPTIONS } from './helpers'

  const EXPORT_TYPE_OPTIONS = [
    { value: 'csv', label: 'One CSV file' },
    { value: 'individual-csv', label: 'One CSV file each, zipped' },
  ]
  const NAMING_OPTIONS = [
    { value: 'displayed', label: 'Displayed (joined, renamed)' },
    { value: 'raw', label: 'Imported (as in the file)' },
  ]

  /** The file step's work: layout, CSV conventions and names, then the export's own notes on its columns. */
  interface Props {
    file: CsvFileChoices
    /** Notes on the columns and the naming modes. */
    children: Snippet
  }

  let { file, children }: Props = $props()
</script>

<FieldGrid>
  <Select label="Files" options={EXPORT_TYPE_OPTIONS} bind:value={file.exportType} />
  <Select label="Delimiter" options={CSV_DELIMITER_OPTIONS} bind:value={file.delimiter} />
  <Select label="Decimal separator" options={CSV_DECIMAL_SEPARATOR_OPTIONS} bind:value={file.decimalSeparator} />
  <Select label="Names" options={NAMING_OPTIONS} bind:value={file.naming} />
</FieldGrid>
{@render children()}
