<script lang="ts">
  import { onDestroy } from 'svelte'
  import InputColor from '$lib/shared/components/InputColor.svelte'
  import { colorName } from '$lib/data/library/words'
  import { confirm } from '$lib/shared/motion'

  /**
   * An item's colour, the row under its name on its page: the plot settings'
   * colour field. A click opens the colour picker: any
   * colour, with the library's colours as presets under it. Every pick
   * previews live (on the picture, in the rows); closing keeps it, one
   * change, one Undo. No toast.
   */
  interface Props {
    color: string
    /** The library's colours in palette order: the presets. */
    swatches: readonly { color: string }[]
    oncommit: (color: string) => void
    /** The colour being picked, live, before it commits; null when the pick ends. */
    onpreview?: (color: string | null) => void
    stamp?: number | null
  }

  let { color, swatches, oncommit, onpreview, stamp = null }: Props = $props()
  let preview = $state<string | null>(null)

  function input(next: string) {
    preview = next
    onpreview?.(next)
  }

  function close() {
    const next = preview
    preview = null
    onpreview?.(null)
    if (next && next.toLowerCase() !== color.toLowerCase()) oncommit(next)
  }

  /** Esc puts the colour back: the tried one is dropped before the picker closes. */
  function discard() {
    preview = null
    onpreview?.(null)
  }

  onDestroy(() => {
    if (preview !== null) onpreview?.(null)
  })
</script>

<!-- The plot settings' colour row: its label on the left, the swatch as the field. -->
<div class="field" use:confirm={stamp}>
  <InputColor
    value={preview ?? color}
    label="Colour"
    compact
    width={40}
    ariaLabel="Colour, {colorName(preview ?? color)}. Change"
    placement="bottom"
    palette={swatches.map(s => s.color)}
    oninput={event => input(event.detail)}
    onescape={discard}
    onclose={close}
  />
</div>

<style>
  .field {
    border-radius: var(--rounded-md);
  }
</style>
