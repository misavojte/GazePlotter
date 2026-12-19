<script lang="ts">
  import type { Attachment } from 'svelte/attachments'
  import { MediaQuery } from 'svelte/reactivity'
  import ChevronDown from 'lucide-svelte/icons/chevron-down'
  import ArrowLeft from 'lucide-svelte/icons/arrow-left'
  import { fly, scale } from 'svelte/transition'
  import {
    LIBRARY_LABELS,
    type ContextMenuOptions,
    type MenuItem,
    type WorkspaceActions,
  } from '$lib'
  import { GAZEPLOTTER_VERSION } from '$lib/version'

  /**
   * The study's identity: the mark, the study's name and a dot
   * for unsaved work. On a desktop it heads the workspace's panel, which
   * lists the study's parts itself. A phone has no panel: there it is a
   * button whose menu holds Import, Export and the libraries.
   */
  interface Props {
    /** The study's name: the user's file, or "Demo study". */
    name: string
    actions: WorkspaceActions | undefined
    contextMenu: (options: () => ContextMenuOptions) => Attachment<HTMLElement>
    /** The save state in words, under Export. */
    saveLabel: string
    /** The line leads back to the study: an arrow takes the mark's place. */
    back?: boolean
  }

  let { name, actions, contextMenu, saveLabel, back = false }: Props = $props()

  let expanded = $state(false)

  const libraries = $derived(actions?.canPrepare ? actions.libraries : [])

  const narrow = new MediaQuery('max-width: 768px')

  const fileItems = $derived<MenuItem[]>([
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
  ])

  const items = $derived<MenuItem[]>([
    ...fileItems,
    // The study's parts, each with what it holds; a pick opens its library.
    ...(libraries.length ? [{ isDivider: true as const }] : []),
    ...libraries.map(library => ({
      label: LIBRARY_LABELS[library],
      aside: actions?.librarySummary(library) ?? '',
      onAction: () => actions?.openLibrary(library),
    })),
  ])
</script>

{#snippet identity()}
  <span class="mark">
    {#if back}
      <span class="arrow" in:fly={{ x: 6, duration: 160 }}><ArrowLeft size={16} strokeWidth={2} aria-hidden="true" /></span>
    {:else}
      <img src="/logos/gazeplotter.svg" width="22" height="22" alt="" in:scale={{ start: 0.7, duration: 160 }} />
    {/if}
  </span>
  <span class="text">
    <span class="name">{name}</span>
    {#if !back}<span class="version">GazePlotter v{GAZEPLOTTER_VERSION}</span>{/if}
  </span>
  {#if actions?.saveIndicator === 'unsaved'}
    <span class="dot" role="img" aria-label="Unsaved changes" title={saveLabel}></span>
  {/if}
{/snippet}

{#if narrow.current}
  <button
    type="button"
    class="study menu"
    data-study
    aria-haspopup="menu"
    aria-expanded={expanded}
    aria-busy={actions?.isLoading ?? true}
    aria-label="{name}, study menu"
    {@attach contextMenu(() => ({
      items,
      position: 'bottom',
      horizontalAlign: 'start',
      offset: 4,
      width: 280,
      onOpen: () => (expanded = true),
      onClose: () => (expanded = false),
    }))}
  >
    {@render identity()}
    <span class="caret"><ChevronDown size={14} strokeWidth={2} aria-hidden="true" /></span>
  </button>
{:else}
  <span class="study" data-study aria-busy={actions?.isLoading ?? true}>{@render identity()}</span>
{/if}

<style>
  .study {
    display: inline-flex;
    align-items: center;
    gap: 16px;
    min-width: 0;
    height: 32px;
    padding: 0;
    border: none;
    background: none;
    color: var(--c-black);
    font: inherit;
  }

  /* On a desktop the line heads the panel: the mark on its icon column,
     the name on its text column, 16 px apart. A phone's button is tighter. */
  .menu {
    gap: 8px;
    padding: 0 8px 0 6px;
    border-radius: var(--rounded-md);
    cursor: pointer;
  }

  .menu[aria-expanded='true'] {
    background: var(--c-well);
  }

  .menu:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }

  /* One slot for the mark and the way back, so the name never moves. */
  .mark {
    flex: none;
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
  }

  .arrow {
    display: flex;
    color: var(--c-black);
  }

  .text {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .version {
    font-size: var(--text-xs, 11px);
    line-height: 12px;
    margin-top: 1px;
    color: var(--c-darkgrey);
    white-space: nowrap;
  }

  .name {
    min-width: 0;
    line-height: 16px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-md);
    font-weight: 600;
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
