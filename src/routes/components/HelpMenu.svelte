<script lang="ts">
  import type { Attachment } from 'svelte/attachments'
  import type { ContextMenuOptions, MenuItem, TooltipOptions } from '$lib'

  /**
   * The bar's last button: everything about the app itself, off the
   * field. The guide and the keys, how to cite, where to report, and the
   * version with its changes.
   */
  interface Props {
    contextMenu: (options: () => ContextMenuOptions) => Attachment<HTMLElement>
    tooltip: (options: TooltipOptions) => Attachment<HTMLElement>
    /** Where the tooltip and menu open: above the panel's foot, right of
     *  its rail, below a phone's bar. */
    side: 'top' | 'right' | 'bottom'
  }

  let { contextMenu, tooltip, side }: Props = $props()

  const version = __APP_VERSION__
  const visit = (href: string) => () => window.open(href, '_blank', 'noopener')

  const items: MenuItem[] = [
    { label: 'Guide', onAction: visit('/docs') },
    { label: 'Keyboard shortcuts', aside: '?', onAction: visit('/docs/workspace/#keyboard-shortcuts') },
    { isDivider: true },
    { label: 'How to cite', detail: 'Vojtechovska & Popelka (2026)', onAction: visit('/docs/#how-to-cite') },
    { label: 'Report a problem', onAction: visit('/docs/#report-a-problem') },
    { label: 'Source code', detail: 'Free and open source', onAction: visit('https://github.com/misavojte/GazePlotter') },
    { isDivider: true },
    {
      label: `Version ${version}`,
      detail: 'Made at Palacký University Olomouc',
      onAction: visit(`/docs/changelog#${version.replace(/\./g, '')}`),
    },
  ]

  let expanded = $state(false)
</script>

<button
  type="button"
  class="help"
  aria-haspopup="menu"
  aria-expanded={expanded}
  aria-label="Help"
  {@attach tooltip({ content: 'Help', position: side, beside: side === 'right' ? '[data-pane]' : undefined, disabled: expanded })}
  {@attach contextMenu(() => ({
    items,
    position: side,
    horizontalAlign: 'end',
    verticalAlign: 'end',
    offset: 4,
    width: 260,
    onOpen: () => (expanded = true),
    onClose: () => (expanded = false),
  }))}
>
  <span aria-hidden="true">?</span>
</button>

<style>
  /* The panel's last control: its glyph on the content's right edge
     (--icon-trail, set by the panel). */
  .help {
    flex: none;
    margin-right: calc(-1 * var(--icon-trail, 0px));
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border: none;
    border-radius: 999px;
    background: var(--c-well);
    color: var(--c-black);
    font-family: inherit;
    font-size: var(--text-md);
    font-weight: 600;
    line-height: 1;
    cursor: pointer;
    transition: background-color var(--transition-fast) ease;
  }

  /* The Add plot pill's shape, lighter so the one main action stays the
     darkest thing in the foot; the panel's state layer on hover. */
  .help:hover,
  .help[aria-expanded='true'] {
    background: var(--c-grey);
  }

  .help:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 2px;
  }
</style>
