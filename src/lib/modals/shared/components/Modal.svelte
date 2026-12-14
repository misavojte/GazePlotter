<script lang="ts">
  import type { ModalStackEntry } from '$lib/modals/modalState.svelte'
  import { getGazePlotterSession } from '$lib/session'
  import { useContextMenu } from '$lib/context-menu'
  import ModalEntry from './ModalEntry.svelte'
  import { appear } from '$lib/shared/motion'
  import { isTextEntryTarget } from '$lib/workspace/keys'
  import { hasOpenFloating } from '$lib/shared/placement'

  const contextMenuState = useContextMenu()

  const { errorService, modalState } = getGazePlotterSession()

  const modalStack = $derived(modalState.stack)
  const activeModal = $derived(modalState.activeModal)

  // Close, Esc, Back and a press on the dim close the front dialog.
  const handleClose = () => {
    modalState.close()
  }

  function handleKeydown(event: KeyboardEvent) {
    // A dropdown in front owns this Escape (every Select opens through
    // contextMenuAction); closing the whole modal would discard staged work.
    if (contextMenuState.current) return
    if (event.key === 'Escape' && activeModal) {
      // The dialog's own first claim: cancelling what is in progress.
      if (activeModal.escape?.(event.target)) return
      // A focused field is the nearer layer: the first Escape returns focus
      // to the dialog, the next one closes it (and its staged work).
      const dialog = (event.target as HTMLElement | null)?.closest?.('.modal')
      if (isTextEntryTarget(event) && dialog instanceof HTMLElement) {
        dialog.focus({ preventScroll: true })
        return
      }
      handleClose()
    }
  }

  // A press on the dim that dismisses a dropdown or popup dismisses only
  // that, like Escape. Window capture runs before the popup's own document
  // capture listener closes it, so this still sees it open.
  let pressDismissedFloating = false

  function closeOnDim(event: PointerEvent) {
    // Only a press that starts on the dim closes: a drag begun in the
    // dialog and released outside never does.
    if (event.target === event.currentTarget && !pressDismissedFloating) handleClose()
  }

  function getModalComponentName(component: unknown): string | null {
    if (
      typeof component === 'function' &&
      'name' in component &&
      typeof component.name === 'string' &&
      component.name.trim().length > 0
    ) {
      return component.name
    }

    return null
  }

  function reportModalRenderError(
    entry: ModalStackEntry,
    error: unknown
  ): void {
    errorService.report({
      origin: 'modal',
      severity: 'recoverable',
      userMessage: `Could not display the "${entry.definition.title}" dialog.`,
      cause: error,
      context: {
        modalTitle: entry.definition.title,
        modalComponent: getModalComponentName(entry.definition.component),
        hasProps: Object.keys(entry.props).length > 0,
      },
    })
  }

  // While any dialog is open the page behind holds still; after the last one
  // closes, the page scrolls back and what had focus gets it again.
  function holdPage() {
    const returnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null
    const { scrollX, scrollY } = window
    const { style } = document.body
    const held: Record<string, string> = {
      overflow: 'hidden',
      position: 'fixed',
      top: `-${scrollY}px`,
      left: `-${scrollX}px`,
      width: '100%',
      height: '100%',
    }
    const saved = Object.keys(held).map(name => [name, style.getPropertyValue(name)] as const)
    for (const [name, value] of Object.entries(held)) style.setProperty(name, value)

    return () => {
      for (const [name, value] of saved) style.setProperty(name, value)
      window.scrollTo(scrollX, scrollY)
      if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true })
    }
  }

  // A wheel anywhere scrolls the front dialog's body, unless something
  // inside already took it.
  function scrollActiveBody(event: WheelEvent & { currentTarget: HTMLElement }) {
    // An element inside the modal already consumed this wheel (e.g. the media
    // alignment canvas zooming on Ctrl + wheel): don't scroll the body too.
    if (event.defaultPrevented) return
    const body = event.currentTarget.querySelector<HTMLElement>('.modal-stack-entry.is-active .body')
    if (!body) return
    // Nested scrollers scroll themselves, along the wheel's own axis: a
    // sideways trackpad swipe reaches a horizontal scroller (the figure
    // carousel), an up or down one a vertical list.
    const sideways = Math.abs(event.deltaX) > Math.abs(event.deltaY)
    const scrolls = (overflow: string) => overflow === 'auto' || overflow === 'scroll'
    for (const target of event.composedPath()) {
      if (target === body) break
      if (!(target instanceof HTMLElement)) continue
      const style = window.getComputedStyle(target)
      if (sideways ? target.scrollWidth > target.clientWidth && scrolls(style.overflowX) : target.scrollHeight > target.clientHeight && scrolls(style.overflowY)) {
        return
      }
    }

    event.preventDefault()
    event.stopPropagation()
    if (body.scrollHeight > body.clientHeight) body.scrollTop += event.deltaY * 0.5
  }
</script>

<svelte:window
  onkeydown={handleKeydown}
  onpointerdowncapture={() => (pressDismissedFloating = hasOpenFloating())}
/>

{#if modalStack.length > 0}
  <div
    class="modal-overlay"
    role="presentation"
    in:appear
    {@attach holdPage}
    onpointerdown={closeOnDim}
    onwheel={scrollActiveBody}
  >
    {#each modalStack as entry, index (entry.id)}
      <ModalEntry
        {entry}
        stacked={index > 0}
        isActive={entry.id === activeModal?.id}
        onclose={handleClose}
        onerror={error => reportModalRenderError(entry, error)}
      />
    {/each}
  </div>
{/if}

<style>
  .modal-overlay {
    position: fixed;
    top: 0;
    left: 0;
    z-index: 1000;
    width: 100%;
    height: 100%;
    /* A plain dim: a full-screen backdrop blur is redrawn every frame of
       the fade, over the plots behind. */
    background-color: color-mix(in srgb, var(--c-black) 58%, transparent);
  }
</style>
