<script lang="ts" module>
  export type ButtonVariant = 'primary' | 'secondary' | 'danger'
  /** A commit's look: primary, or danger (red) when it deletes. */
  export type CommitVariant = Extract<ButtonVariant, 'primary' | 'danger'>
</script>

<script lang="ts">
  import { untrack } from 'svelte'
  interface Props {
    /** Disabled stays in the focus order (aria-disabled) and ignores clicks; say why in `describedby`. */
    isDisabled?: boolean
    /** Id of the readable reason a disabled button cannot act (or what it does). */
    describedby?: string
    children?: import('svelte').Snippet
    onclick?: (event: MouseEvent) => void
    size?: 'sm' | 'md'
    /** Danger: the commit of a task that deletes (red fill). */
    variant?: ButtonVariant
    /** Squared off: the button is joined to the field beside it. */
    flush?: boolean
    href?: string
    noopener?: boolean
    type?: 'button' | 'submit' | 'link'
    target?: '_self' | '_blank'
  }

  let {
    isDisabled = false,
    describedby,
    children,
    onclick,
    size = 'md',
    variant = 'secondary',
    flush = false,
    href,
    noopener = false,
    type = 'button',
    target = '_blank',
  }: Props = $props()

  const isLink = untrack(() => type === 'link' || href !== undefined)

  function press(event: MouseEvent) {
    if (isDisabled) {
      event.preventDefault()
      return
    }
    onclick?.(event)
  }
</script>

{#if isLink}
  <a
    class={[size, variant, flush && 'flush']}
    {href}
    {target}
    rel={noopener ? 'noopener' : undefined}
    {onclick}
  >
    {@render children?.()}
  </a>
{:else}
  <button
    class={[size, variant, flush && 'flush']}
    aria-disabled={isDisabled ? 'true' : undefined}
    aria-describedby={describedby}
    onclick={press}
    type={type === 'link' ? 'button' : type}
  >
    {@render children?.()}
  </button>
{/if}

<style>
  /* Same heights and corners as the fields: md is the 34px modal control,
     sm the 28px compact one. min-height, so a long label can still wrap.
     Hover and press are the shared state layer; a disabled button differs
     from an enabled one in fill, border and label (design system 2.7, 3.9). */
  button,
  a {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    box-sizing: border-box;
    border: 1px solid transparent;
    border-radius: var(--rounded-md);
    text-align: center;
    text-decoration: none;
    line-height: var(--leading-tight);
    cursor: pointer;
    font-weight: 600;
    isolation: isolate;
  }

  button::after,
  a::after {
    content: '';
    position: absolute;
    inset: -1px;
    border-radius: inherit;
    background: var(--c-black);
    opacity: 0;
    pointer-events: none;
  }

  button:hover::after,
  a:hover::after {
    opacity: var(--state-hover);
  }

  button:active::after,
  a:active::after {
    opacity: var(--state-pressed);
  }

  button:focus-visible,
  a:focus-visible {
    outline: 2px solid var(--c-info);
    outline-offset: 1px;
  }

  /* Primary: the brand fill, white label. */
  .primary {
    background-color: var(--c-brand);
    color: var(--c-white);
  }

  /* Danger: the primary look in red, only for a commit that deletes. */
  .danger {
    background-color: var(--c-error);
    color: var(--c-white);
  }

  /* Secondary: outlined (white fill, a field-edge border, ink label). */
  .secondary {
    border-color: var(--c-midgrey);
    background-color: var(--c-white);
    color: var(--c-black);
  }

  /* Disabled, either kind: a flat quiet fill, no border, a faint label, no state layer. */
  button[aria-disabled='true'] {
    border-color: transparent;
    background-color: var(--c-lightgrey);
    color: var(--c-faint);
    cursor: default;
  }

  button[aria-disabled='true']::after {
    opacity: 0;
  }

  /* Sizes */
  /* A compact button's label stays on one line (it sits in toolbars). */
  .sm {
    white-space: nowrap;
    min-height: 28px;
    padding: 4px 10px;
    border-radius: var(--rounded);
    font-size: var(--text-sm);
    font-family: var(--font-small);
  }
  .md {
    min-height: 34px;
    padding: 6px 14px;
    font-size: var(--text-md);
    font-family: var(--font-sans);
  }

  @media (pointer: coarse) {
    .md {
      min-height: 44px;
    }
  }

  /* After the sizes: the joined edge wins over the size's own corners. */
  .flush {
    border-radius: 0;
  }
</style>
