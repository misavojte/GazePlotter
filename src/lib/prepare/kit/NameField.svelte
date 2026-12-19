<script lang="ts">
  import InputText from '$lib/shared/components/InputText.svelte'
  import { confirm } from '$lib/shared/motion'
  import { writtenName } from '$lib/data/parts/table'

  /**
   * The one name pattern (3.3), on pages and in tasks, as a pane row (the
   * pane's compact text field). On a page Enter commits and leaves the
   * field, so the next Cmd+Z reaches the history (a focused field keeps it
   * for its typing); leaving the field commits too; Esc restores the saved
   * name and leaves. A taken name is refused by the caller (a warning
   * toast): on Enter the typed text stays, selected and marked invalid, and
   * the field keeps focus; on leaving it reverts. In a task the value is held until
   * Next, and Enter presses Next (the task screen's key). The commit confirm
   * plays on the field box. On a page the name is
   * also the panel's title; this row is where it changes.
   */
  interface Props {
    value: string
    label: string
    /** page: commits on Enter and blur; task: holds the typed name (`oninput`). */
    mode?: 'page' | 'task'
    /** Page: whether the typed name was taken up; false with `keep` leaves the typed text (a refused name on Enter). */
    oncommit?: (name: string, via: 'enter' | 'blur') => 'done' | 'keep' | 'revert'
    oninput?: (name: string) => void
    /** The confirm stamp of this field (ui.confirmFor). */
    stamp?: number | null
    /** The name cannot change here (Fixation); the field shows it, greyed. */
    disabled?: boolean
    /** Page: an emptied field commits '' (a value taken away); else it reverts. */
    clearable?: boolean
    placeholder?: string
    suggestions?: readonly string[]
    /** On the label's hover. */
    definition?: string
    /** In a task the step's title names the field, so its label is for screen readers only; elsewhere too where what stands beside it does. */
    showLabel?: boolean
  }

  let { value, label, mode = 'page', oncommit, oninput, stamp = null, disabled = false, clearable = false, placeholder, suggestions = [], definition, showLabel = mode !== 'task' }: Props = $props()
  // Both start over whenever the value changes from outside.
  let text = $derived(value)
  let invalid = $derived.by(() => {
    void value
    return false
  })
  let root = $state<HTMLDivElement | null>(null)

  /** Enter or Esc leaves the field after its own commit or revert: the blur that follows commits nothing more. */
  let leaving = false

  function leave() {
    leaving = true
    root?.querySelector('input')?.blur()
    leaving = false
  }

  function blurred() {
    if (!leaving) commit('blur')
  }

  function commit(via: 'enter' | 'blur') {
    if (mode === 'task') return
    const name = writtenName(text)
    if ((!name && !clearable) || name === value) {
      text = value
      invalid = false
      return
    }
    const result = oncommit?.(name, via) ?? 'revert'
    if (result === 'keep' && via === 'enter') {
      invalid = true
      root?.querySelector('input')?.select()
      return
    }
    invalid = false
    if (result !== 'done') text = value
  }

  function key(event: KeyboardEvent) {
    if (event.key === 'Enter') {
      event.preventDefault()
      commit('enter')
      if (mode === 'page' && !invalid) leave()
    } else if (event.key === 'Escape' && mode === 'page') {
      event.stopPropagation()
      event.preventDefault()
      text = value
      invalid = false
      leave()
    }
  }
</script>

<div bind:this={root} class="name" role="presentation" onkeydown={key} onfocusout={blurred}>
  <div class="box" {@attach confirm(stamp)}>
    <InputText bind:value={text} {label} {showLabel} {placeholder} {suggestions} {definition} compact {disabled} {invalid} oninput={event => mode === 'task' && oninput?.(String(event.detail))} />
  </div>
</div>

<style>
  .name {
    min-width: 0;
  }
  .box {
    border-radius: var(--rounded);
  }
  .name :global(input) {
    width: 100%;
    min-width: 0;
    text-overflow: ellipsis;
  }
</style>
