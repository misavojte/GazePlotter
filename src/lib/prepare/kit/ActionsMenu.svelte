<script lang="ts">
  import ChevronDown from 'lucide-svelte/icons/chevron-down'
  import { useContextMenuAction, type MenuItem } from '$lib/context-menu'

  /**
   * Actions, the list's one menu (slice 3b): a labelled button in the list
   * header, never a bare ⋯, holding what works on the whole list (Join
   * several…, Rename several…, Sort A to Z, Sort Z to A, and a library's
   * own). One item's actions are on its page.
   */
  interface Props {
    items: MenuItem[]
  }

  const { items }: Props = $props()
  const menuAction = useContextMenuAction()
  let open = $state(false)
</script>

<span class="actions" use:menuAction={{ items, position: 'bottom', horizontalAlign: 'end', onOpen: () => (open = true), onClose: () => (open = false) }}>
  <button type="button" class="button" class:open aria-haspopup="menu">Actions<ChevronDown size={14} aria-hidden="true" /></button>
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
