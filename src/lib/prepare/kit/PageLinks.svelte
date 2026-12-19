<script lang="ts" module>
  import type { MenuItem } from '$lib/context-menu'
  import type { LucideIconComponent } from '$lib/shared/icon'

  /** A page's links as a row's right-click menu: the same items, the same words, the same icons. */
  export function linksAsMenu(links: readonly PageLink[]): MenuItem[] {
    const plain = links.filter(l => !l.danger)
    const danger = links.filter(l => l.danger)
    const item = (l: PageLink): MenuItem => ({ label: l.label, icon: l.icon, disabled: !!l.reason, disabledReason: l.reason ?? undefined, onAction: l.onclick })
    return [...plain.map(item), ...(plain.length > 0 && danger.length > 0 ? [{ isDivider: true as const }] : []), ...danger.map(item)]
  }

  export interface PageLink {
    label: string
    /** What it does, as in the right-click menu. */
    icon: LucideIconComponent
    onclick: () => void
    /** Removes something: last, apart, red. */
    danger?: boolean
    /** Why it cannot apply now; the item is off and the reason shows under it. */
    reason?: string | null
  }
</script>

<script lang="ts">
  import CircleAlert from 'lucide-svelte/icons/circle-alert'
  import PaneSection from '$lib/workspace/pane/PaneSection.svelte'

  /**
   * What else can be done with the open item (slice 3b): the end of its page,
   * a section headed More, as a menu laid open, the same rows as the item's right-click menu (icon,
   * label, state layer), never a ⋯. Joins and splits first; a removal last,
   * in red; a hairline between items, applied at once with a named Undo. An item that
   * cannot apply here is off, with its reason under the label.
   */

  interface Props {
    links: readonly PageLink[]
  }

  let { links }: Props = $props()
  const plain = $derived(links.filter(l => !l.danger))
  const danger = $derived(links.filter(l => l.danger))
</script>

{#snippet row(link: PageLink)}
  {const Icon = $derived(link.icon)}
  <li>
    <button type="button" class={['item', link.danger && 'danger']} disabled={!!link.reason} onclick={link.onclick}>
      <Icon size={16} strokeWidth={1.5} aria-hidden="true" />
      <span class="body">
        <span class="label">{link.label}</span>
        {#if link.reason}<span class="reason"><CircleAlert size={11} strokeWidth={2} aria-hidden="true" />{link.reason}</span>{/if}
      </span>
    </button>
  </li>
{/snippet}

{#if links.length > 0}
  <PaneSection title="More">
    <ul class="links">
      {#each [...plain, ...danger] as link (link.label)}{@render row(link)}{/each}
    </ul>
  </PaneSection>
{/if}

<style>
  /* The menu's rows (MenuList): 16 px icon, ink label, grey state layer. */
  .links {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  /* A hairline between items, none before the first or after the last. */
  .links > li + li {
    border-top: 1px solid var(--c-border);
  }
  .item {
    display: flex;
    align-items: center;
    gap: 8px;
    width: calc(100% + 16px);
    min-height: 32px;
    margin: 0 -8px;
    padding: 6px 8px;
    border: 0;
    border-radius: var(--rounded-md);
    background: none;
    font: inherit;
    font-size: var(--text-md);
    color: var(--c-black);
    text-align: left;
    cursor: pointer;
    transition: background var(--transition-fast) ease;
  }
  .item :global(svg) {
    flex: none;
  }
  .item:hover:not(:disabled) {
    background: var(--c-lightgrey);
  }
  .item:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }
  .item:disabled {
    color: var(--c-darkgrey);
    cursor: default;
  }
  .danger:not(:disabled) {
    color: var(--c-error);
  }
  .body {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .reason {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: var(--text-sm);
    color: var(--c-darkgrey);
  }
  @media (pointer: coarse) {
    .item {
      min-height: var(--hit-coarse);
    }
  }
</style>
