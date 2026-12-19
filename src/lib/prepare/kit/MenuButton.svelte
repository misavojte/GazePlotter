<script lang="ts">
  import ChevronDown from 'lucide-svelte/icons/chevron-down'
  import { useContextMenuAttachment, type MenuItem } from '$lib/context-menu'

  /**
   * A labelled button that opens a menu, never a bare ⋯: the list header's
   * Actions (what works on the whole list: Join several…, Rename several…,
   * the sorts and a library's own; one item's actions are on its page), and
   * the one choice a line above the tiles asks for.
   */
  interface Props {
    label: string
    items: MenuItem[]
  }

  const { label, items }: Props = $props()
  const contextMenu = useContextMenuAttachment()
  let open = $state(false)
</script>

<span class="actions" {@attach contextMenu(() => ({ items, position: 'bottom', horizontalAlign: 'end', onOpen: () => (open = true), onClose: () => (open = false) }))}>
  <button type="button" class={['button', open && 'open']} aria-haspopup="menu">{label}<ChevronDown size={14} aria-hidden="true" /></button>
</span>

<style>
  .actions {
    display: flex;
  }
  .button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 30px;
    padding: 0 6px 0 10px;
    border: 1px solid var(--c-border-overlay);
    border-radius: var(--rounded-md);
    background: var(--c-white);
    color: var(--c-black);
    font: inherit;
    font-size: var(--text-md);
    font-weight: 500;
    cursor: pointer;
  }
  .button :global(svg) {
    color: var(--c-darkgrey);
  }
  .button:hover {
    background: var(--c-lightgrey);
  }
  .button.open {
    background: var(--c-grey);
  }
  .button:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }
</style>
