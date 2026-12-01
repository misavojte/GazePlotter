<script lang="ts">
  import { InputNumber } from '$lib/shared/components'

  interface BulkNumber {
    value: number
    mixed: boolean
  }

  /**
   * The min/max value range every scaled plot uses: two pane rows, "Scale min"
   * and "Scale max". A max of 0 means Auto (the data's own maximum), so the
   * max field shows "Auto" while it is 0. Presentational only — the caller
   * owns the settings write (plain field for the `scaleRange` kind,
   * per-stimulus keyed write for the `stimulusColorRange` kind).
   */
  interface Props {
    idPrefix: string
    min: BulkNumber
    max: BulkNumber
    inputMax?: number
    step?: number
    onUpdate: (next: { min?: number; max?: number }) => void
  }

  let {
    idPrefix,
    min,
    max,
    inputMax = undefined,
    step = undefined,
    onUpdate,
  }: Props = $props()
</script>

<InputNumber
  id="{idPrefix}-min"
  label="Scale min"
  value={min.value}
  mixed={min.mixed}
  min={0}
  max={inputMax}
  {step}
  compact
  onValueChange={v => onUpdate({ min: v ?? 0 })}
/>
<InputNumber
  id="{idPrefix}-max"
  label="Scale max"
  value={max.value || undefined}
  mixed={max.mixed}
  placeholder="Auto"
  allowEmpty
  min={0}
  max={inputMax}
  {step}
  compact
  onValueChange={v => onUpdate({ max: v ?? 0 })}
/>
