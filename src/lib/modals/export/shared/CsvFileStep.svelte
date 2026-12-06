<script module lang="ts">
  import type { DecimalSeparator, ExportNaming } from '$lib/data/export'
  import { readExportMemory, rememberExport } from './exportMemory'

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
</script>

<script lang="ts">
  import type { Snippet } from 'svelte'
  import { Select } from '$lib/shared/components'
  import { Step, FieldGrid } from '$lib/modals'
  import {
    CSV_DECIMAL_SEPARATOR_OPTIONS,
    CSV_DELIMITER_OPTIONS,
    csvConventionsSummary,
  } from './helpers'

  const EXPORT_TYPE_OPTIONS = [
    { value: 'csv', label: 'Single CSV File' },
    { value: 'individual-csv', label: 'Individual CSV Files (Zipped)' },
  ]
  const NAMING_OPTIONS = [
    { value: 'displayed', label: 'Displayed (grouped, renamed)' },
    { value: 'raw', label: 'Raw (original imported)' },
  ]

  interface Props {
    n: number
    file: CsvFileChoices
    /** Help text on the columns and the naming modes. */
    children: Snippet
  }

  let { n, file, children }: Props = $props()

  const summary = $derived(
    [
      file.exportType === 'csv' ? 'Single CSV' : 'Individual CSVs',
      file.naming === 'displayed' ? 'displayed names' : 'raw names',
      ...csvConventionsSummary(file.delimiter, file.decimalSeparator),
    ].join(' · ')
  )
</script>

<Step
  {n}
  title="Configure the file"
  description="The file layout and CSV conventions."
  {summary}
  done={true}
  last
>
  <FieldGrid>
    <Select label="Export Type" options={EXPORT_TYPE_OPTIONS} bind:value={file.exportType} />
    <Select label="Delimiter" options={CSV_DELIMITER_OPTIONS} bind:value={file.delimiter} />
    <Select
      label="Decimal Separator"
      options={CSV_DECIMAL_SEPARATOR_OPTIONS}
      bind:value={file.decimalSeparator}
    />
    <Select label="Naming" options={NAMING_OPTIONS} bind:value={file.naming} />
  </FieldGrid>
  {@render children()}
</Step>
