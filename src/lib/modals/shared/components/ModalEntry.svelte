<script lang="ts">
  import ArrowLeft from 'lucide-svelte/icons/arrow-left'
  import X from 'lucide-svelte/icons/x'
  import Button from '$lib/shared/components/Button.svelte'
  import type { ModalStackEntry } from '$lib/modals/modalState.svelte'
  import { getDebugMessage } from '$lib/errors'
  import { useTooltipAction } from '$lib/tooltip'

  /**
   * One dialog of the stack: a header (back when stacked, the title, close)
   * over the content.
   */
  interface Props {
    entry: ModalStackEntry
    /** Stacked over another dialog: the header leads with Back. */
    stacked: boolean
    isActive: boolean
    onclose: () => void
    onerror: (error: unknown) => void
  }

  let { entry, stacked, isActive, onclose, onerror }: Props = $props()

  const tooltipAction = useTooltipAction()

  /* More content below the fold: a hairline over the bottom inset says so. */
  let more = $state(false)

  function watchOverflow(body: HTMLElement) {
    const measure = () => {
      more = body.scrollTop + body.clientHeight < body.scrollHeight - 1
    }
    const resize = new ResizeObserver(measure)
    const observeChildren = () => {
      for (const child of body.children) resize.observe(child)
    }
    resize.observe(body)
    observeChildren()
    const mutation = new MutationObserver(() => {
      observeChildren()
      measure()
    })
    mutation.observe(body, { childList: true })
    body.addEventListener('scroll', measure, { passive: true })
    measure()
    return {
      destroy() {
        resize.disconnect()
        mutation.disconnect()
        body.removeEventListener('scroll', measure)
      },
    }
  }

  // The front dialog takes focus, unless something inside already has it.
  function takeFocus(dialog: HTMLElement) {
    if (!dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true })
  }

  const TABBABLE =
    'a[href], button:not(:disabled), input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled), summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]'

  // Tab goes round inside the dialog: the page behind is out of reach while
  // it is open, as aria-modal tells assistive technology.
  function keepTab(event: KeyboardEvent & { currentTarget: HTMLElement }) {
    if (event.key !== 'Tab' || !isActive) return
    const dialog = event.currentTarget
    const stops = Array.from(dialog.querySelectorAll<HTMLElement>(TABBABLE)).filter(
      node => node.getClientRects().length > 0 && !node.closest('[inert]')
    )
    const first = stops[0]
    const last = stops[stops.length - 1]
    if (!first || !last) return
    const at = document.activeElement
    if (event.shiftKey && (at === first || at === dialog)) {
      event.preventDefault()
      last.focus()
    } else if (!event.shiftKey && at === last) {
      event.preventDefault()
      first.focus()
    }
  }
</script>

<div class:is-active={isActive} class="modal-stack-entry">
  <div
    class="modal"
    role="dialog"
    tabindex="-1"
    aria-modal={isActive}
    aria-hidden={!isActive}
    aria-labelledby={`modal-title-${entry.id}`}
    {@attach isActive && takeFocus}
    onkeydown={keepTab}
  >
    <header class="modal-header">
      {#if stacked}
        <button
          type="button"
          class="icon-btn"
          onclick={onclose}
          aria-label="Go back"
          use:tooltipAction={{ content: 'Back (Esc)', position: 'bottom' }}
        >
          <ArrowLeft size={18} />
        </button>
      {/if}
      <h2 id={`modal-title-${entry.id}`}>{entry.definition.title}</h2>
      <span class="spacer"></span>
      <button
        type="button"
        class="icon-btn"
        onclick={onclose}
        aria-label="Close dialog"
        use:tooltipAction={{ content: 'Close (Esc)', position: 'bottom' }}
      >
        <X size={18} />
      </button>
    </header>
    <div class="body" class:more use:watchOverflow>
      <svelte:boundary {onerror}>
        <entry.definition.component {...entry.props} />

        {#snippet failed(error, reset)}
          <div class="modal-error-state">
            <p class="modal-error-copy">
              This dialog could not be displayed. You can retry it or close the window.
            </p>
            <p class="modal-error-detail">{getDebugMessage(error, 'Unknown dialog error')}</p>
            <Button onclick={() => reset()} size="sm" variant="secondary">Retry dialog</Button>
          </div>
        {/snippet}
      </svelte:boundary>
    </div>
  </div>
</div>

<style>
  .modal-stack-entry {
    display: none;
    &.is-active {
      display: block;
    }
  }

  /* Focus lands on the dialog itself only as a starting point for Tab. */
  .modal:focus {
    outline: none;
  }

  /* Centred by layout, not by a half-size translate: a fractional width
     would leave the text off the pixel grid, soft. */
  .modal {
    position: fixed;
    inset: 0;
    width: fit-content;
    height: fit-content;
    margin: auto;
    z-index: 1001;
    display: flex;
    flex-direction: column;
    min-width: 420px;
    max-width: calc(100vw - 32px);
    max-height: calc(100vh - 32px);
    overflow: hidden;
    background-color: var(--c-white);
    border-radius: var(--rounded-lg);
    /* The menus' sheet, lifted further: it is the one thing to look at. */
    box-shadow:
      0 0 0 1px var(--c-border-overlay),
      0 2px 4px color-mix(in srgb, var(--c-black) 6%, transparent),
      0 24px 64px -16px color-mix(in srgb, var(--c-black) 32%, transparent);
    font-size: var(--text-lg);
    /* The scroll area stops above the rounded corners, so they never clip
       its scrollbar; the inset is the bottom margin of the content. */
    padding-bottom: var(--rounded-lg);
  }

  @media (min-width: 768px) {
    .modal {
      max-width: calc(100vw - 64px);
      max-height: calc(100vh - 64px);
    }
  }

  @media (min-width: 1024px) {
    .modal {
      max-width: calc(100vw - 96px);
      max-height: calc(100vh - 96px);
    }
  }

  /* Phones: the 420px floor overflows and the card wastes the little room. */
  @media (max-width: 599px) {
    .modal {
      inset: 0;
      width: 100%;
      height: 100dvh;
      margin: 0;
      min-width: 0;
      max-width: none;
      max-height: none;
      border-radius: 0;
      box-shadow: none;
    }

    .modal {
      padding-bottom: 0;
    }

    .modal .body {
      padding: 16px;
    }
  }

  /* ── Header: one quiet row, the title leading ─────────────────────────── */
  .modal-header {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 52px;
    padding: 0 10px 0 20px;
    border-bottom: 1px solid var(--c-border);
    flex-shrink: 0;
  }

  .modal-header:has(> .icon-btn:first-child) {
    padding-left: 10px;
  }

  h2 {
    flex: 0 1 auto;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: var(--c-black);
    font-size: var(--text-lg);
    font-weight: 600;
    letter-spacing: -0.01em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .spacer {
    flex: 1;
  }

  .icon-btn {
    display: grid;
    place-items: center;
    flex: none;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: var(--rounded-md);
    background: transparent;
    color: var(--c-darkgrey);
    cursor: pointer;
    transition:
      background-color var(--transition-fast) ease,
      color var(--transition-fast) ease;
  }

  .icon-btn:hover {
    background: color-mix(in srgb, var(--c-black) calc(var(--state-hover) * 100%), transparent);
    color: var(--c-black);
  }

  .icon-btn:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: -2px;
  }

  @media (pointer: coarse) {
    .icon-btn {
      width: 44px;
      height: 44px;
    }
  }

  /* ── Body ─────────────────────────────────────────────────────────────── */
  .modal .body {
    flex: 1;
    min-height: 0;
    padding: 20px 20px 0;
    border-bottom: 1px solid transparent;
    overflow-x: hidden;
    overflow-y: auto;
    /* Reserve gutter always so a scrollbar appearing can't reflow the
       content-sized modal (width/height jump mid-animation). */
    scrollbar-gutter: stable;
    transition: border-color var(--transition-fast) ease;
  }

  .modal .body.more {
    border-bottom-color: var(--c-border);
  }

  .modal-error-state {
    min-height: 220px;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: flex-start;
    gap: 12px;
  }

  .modal-error-copy,
  .modal-error-detail {
    margin: 0;
    color: var(--c-black);
    line-height: var(--leading-normal);
    font-size: var(--text-xl);
    letter-spacing: -0.01em;
  }

  .modal-error-detail {
    color: var(--c-darkgrey);
    overflow-wrap: anywhere;
  }
</style>
