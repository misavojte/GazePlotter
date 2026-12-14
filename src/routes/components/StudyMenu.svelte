<script lang="ts">
  import type { Action } from 'svelte/action'
  import ChevronDown from 'lucide-svelte/icons/chevron-down'
  import {
    LIBRARY_LABELS,
    type ContextMenuOptions,
    type MenuItem,
    type WorkspaceActions,
  } from '$lib'

  /**
   * The app's one island at the field's top left, as Figma opens a file
   * from its name: the mark, the study's name and size, and the menu of
   * everything done to the study as a whole (import, export, the
   * libraries, the guide). Its dot says there is unsaved work.
   */
  interface Props {
    /** The study's name: the user's file, or "Demo study". */
    name: string
    /** How many participants it holds, or null before data. */
    participants: number | null
    actions: WorkspaceActions | undefined
    contextMenu: Action<HTMLElement, ContextMenuOptions>
    /** The save state in words, under Export. */
    saveLabel: string
  }

  let { name, participants, actions, contextMenu, saveLabel }: Props = $props()

  let expanded = $state(false)

  const libraries = $derived(actions?.canPrepare ? actions.libraries : [])

  const items = $derived<MenuItem[]>([
    {
      label: 'Import',
      detail: 'Your eye-tracking files or a saved workspace',
      disabled: !actions?.canImport,
      onAction: () => actions?.openImport(),
    },
    {
      label: 'Export',
      detail: actions?.saveIndicator ? saveLabel : 'Figures, data and the workspace file',
      disabled: !actions?.canExport,
      onAction: () => actions?.openExport(),
    },
    // The study's parts, each with what it holds; a pick opens its library.
    ...(libraries.length ? [{ isDivider: true as const }] : []),
    ...libraries.map(library => ({
      label: LIBRARY_LABELS[library],
      aside: actions?.librarySummary(library) ?? '',
      onAction: () => actions?.openLibrary(library),
    })),
    { isDivider: true as const },
    {
      label: 'Guide',
      detail: 'Press ? for keyboard shortcuts',
      onAction: () => window.open('/docs', '_blank', 'noopener'),
    },
  ])

  const count = $derived(
    participants === null ? '' : `${participants} participant${participants === 1 ? '' : 's'}`
  )
</script>

<button
  type="button"
  class="study"
  aria-haspopup="menu"
  aria-expanded={expanded}
  aria-busy={actions?.isLoading ?? true}
  aria-label="{name}, study menu"
  use:contextMenu={{
    items,
    position: 'bottom',
    horizontalAlign: 'start',
    offset: 8,
    width: 280,
    onOpen: () => (expanded = true),
    onClose: () => (expanded = false),
  }}
>
  <img src="/logos/gazeplotter.svg" width="24" height="24" alt="" />
  <span class="name">{name}</span>
  {#if count}<span class="count">{count}</span>{/if}
  {#if actions?.saveIndicator === 'unsaved'}
    <span class="dot" aria-hidden="true"></span>
  {/if}
  <span class="caret"><ChevronDown size={16} strokeWidth={2} aria-hidden="true" /></span>
</button>

<style>
  .study {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    height: 44px;
    max-width: 420px;
    padding: 0 12px 0 10px;
    border: none;
    border-radius: 12px;
    background: var(--c-white);
    box-shadow:
      0 0 0 1px color-mix(in srgb, var(--c-black) 6%, transparent),
      0 2px 8px color-mix(in srgb, var(--c-black) 8%, transparent);
    color: var(--c-black);
    font: inherit;
    cursor: pointer;
    pointer-events: auto;
    transition: background-color var(--transition-fast) ease;
  }

  .study:hover,
  .study[aria-expanded='true'] {
    background: color-mix(in srgb, var(--c-black) 3%, var(--c-white));
  }

  .study:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 2px;
  }

  img {
    flex: none;
  }

  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-md);
    font-weight: 600;
  }

  .count {
    flex: none;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
    white-space: nowrap;
  }

  .dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--c-darkgrey);
  }

  .caret {
    display: flex;
    flex: none;
    color: var(--c-darkgrey);
  }
</style>
