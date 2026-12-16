<script lang="ts">
  import InputNumber from '$lib/shared/components/InputNumber.svelte'

  /**
   * One length, or a width by a height: numbers that mean something only
   * together. They are given on as one change when the last field is left
   * (Enter leaves it), never digit by digit, and only when all are filled
   * in or all are empty; a half-typed pair waits where it was typed.
   */
  interface Props {
    /** Each field's name for a screen reader. */
    labels: readonly string[]
    unit: string
    /** NaN where nothing is typed. */
    values: readonly number[]
    onchange: (values: number[]) => void
  }

  let { labels, unit, values, onchange }: Props = $props()
  const key = $derived(values.join(' '))
  /** What the fields show: the values, until typed over. */
  let draft = $derived(key.split(' ').map(Number))

  function commit() {
    const all = draft.every(v => Number.isFinite(v) && v > 0)
    const none = draft.every(v => Number.isNaN(v))
    if ((all || none) && draft.join(' ') !== key) onchange([...draft])
  }
</script>

<span
  class="fields"
  role="group"
  onfocusout={e => {
    if (!(e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget))) commit()
  }}
  onkeydown={e => {
    if (e.key === 'Enter' && e.target instanceof HTMLElement) e.target.blur()
  }}
>
  {#each labels as label, i (label)}
    {#if i > 0}<span aria-hidden="true">×</span>{/if}
    <span class="field">
      <InputNumber compact showLabel={false} {label} step="any" allowEmpty value={Number.isFinite(draft[i]) ? draft[i] : undefined} onValueChange={v => (draft = draft.map((d, k) => (k === i ? (v ?? Number.NaN) : d)))} />
    </span>
  {/each}
  <span class="unit" aria-hidden="true">{unit}</span>
</span>

<style>
  .fields {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
  }
  .field {
    flex: 0 1 72px;
    min-width: 0;
  }
  .unit {
    font-size: var(--text-md);
  }
</style>
