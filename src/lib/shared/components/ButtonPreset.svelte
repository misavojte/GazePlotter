<script lang="ts">
  interface Props {
    label: string
    isActive?: boolean
    onclick?: (event: MouseEvent) => void
  }

  let { label, isActive = false, onclick = () => {} }: Props = $props()
</script>

<button class={['preset-btn', isActive && 'active']} {onclick}>
  {label}
</button>

<style>
  .preset-btn {
    background: none;
    border: 1px solid var(--c-midgrey);
    border-radius: var(--rounded);
    padding: 4px 8px;
    font-size: var(--text-md);
    cursor: pointer;
    transition: all var(--transition-normal) ease;
    color: var(--c-black);
  }

  .preset-btn:hover {
    border-color: var(--c-brand);
    color: var(--c-brand);
  }

  .preset-btn.active {
    background-color: var(--c-brand);
    color: var(--c-white);
    border-color: var(--c-brand);
  }
</style>
