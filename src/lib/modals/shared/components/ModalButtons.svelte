<script lang="ts">
  import Button from '$lib/shared/components/Button.svelte'
  import { getGazePlotterSession } from '$lib/session'

  interface ModalButton {
    label: string
    onclick: () => void
    isDisabled?: boolean
    /** Id of the reason a disabled button cannot act. */
    describedby?: string
    variant?: 'primary' | 'secondary'
  }

  interface Props {
    /** Omitted: the standard Apply + Cancel pair. */
    buttons?: ModalButton[]
    onApply?: () => void
    applyLabel?: string
    applyDisabled?: boolean
    /** Why Apply is off, said beside it while it is. */
    applyReason?: string
  }

  let { buttons, onApply = () => {}, applyLabel = 'Apply', applyDisabled = false, applyReason }: Props = $props()
  const { modalState } = getGazePlotterSession()
  const reasonId = $props.id()
  const reason = $derived(applyDisabled && applyReason ? applyReason : null)
  const shown = $derived<ModalButton[]>(
    buttons ?? [
      { label: applyLabel, onclick: onApply, variant: 'primary', isDisabled: applyDisabled, describedby: reason ? reasonId : undefined },
      { label: 'Cancel', onclick: () => modalState.close() },
    ]
  )
</script>

<div class="modal-buttons">
  {#each shown as button}
    <Button
      onclick={button.onclick}
      isDisabled={button.isDisabled ?? false}
      describedby={button.describedby}
      variant={button.variant ?? 'secondary'}
    >
      {button.label}
    </Button>
  {/each}
  {#if reason}<span class="reason" id={reasonId}>{reason}</span>{/if}
</div>

<style>
  .modal-buttons {
    display: flex;
    gap: 4px;
    align-items: center;
    margin-top: 32px;
  }

  .reason {
    margin-left: 8px;
    color: var(--c-darkgrey);
    font-size: var(--text-md);
  }
</style>
