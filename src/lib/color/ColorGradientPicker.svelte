<script lang="ts">
  import { ColorPicker, ColorPickerState } from '$lib/color'
  import { interpolateColor } from './interpolation'
  import { PRESET_PALETTES } from '$lib/color/palettes'
  import { fade } from 'svelte/transition'

  let {
    colorMin = $bindable('#f7fbff'),
    colorMiddle = $bindable('#6baed6'),
    colorMax = $bindable('#08306b'),
  }: {
    colorMin: string
    colorMiddle: string
    colorMax: string
  } = $props()

  let middleColorManuallySet = $state(false)

  const minPicker = new ColorPickerState()
  const middlePicker = new ColorPickerState()
  const maxPicker = new ColorPickerState()

  const gradientStyle = $derived.by(() => {
    return `linear-gradient(to right, ${colorMin}, ${colorMiddle}, ${colorMax})`
  })

  function handleMinChange(newColor: string) {
    colorMin = newColor
    if (!middleColorManuallySet) {
      colorMiddle = interpolateColor(newColor, colorMax, 0.5)
    }
  }

  function handleMiddleChange(newColor: string) {
    colorMiddle = newColor
    middleColorManuallySet = true
  }

  function handleMaxChange(newColor: string) {
    colorMax = newColor
    if (!middleColorManuallySet) {
      colorMiddle = interpolateColor(colorMin, newColor, 0.5)
    }
  }

  const presets = Object.values(PRESET_PALETTES)

  function applyPreset(colors: readonly string[]) {
    colorMin = colors[0]
    colorMax = colors[colors.length - 1]
    if (colors.length === 3) {
      colorMiddle = colors[1]
      middleColorManuallySet = true
    } else {
      colorMiddle = interpolateColor(colors[0], colors[1], 0.5)
      middleColorManuallySet = false
    }
  }
</script>

<div class="color-gradient-picker">
  <div class="preview-container">
    <div class="gradient-bar" style:background-image={gradientStyle}>
      {@render dot(minPicker, colorMin, 'Min')}
      {@render dot(middlePicker, colorMiddle, 'Middle')}
      {@render dot(maxPicker, colorMax, 'Max')}
    </div>
  </div>

  <div class="presets">
    {#each presets as preset}
      <button
        type="button"
        class="preset-btn"
        style:background-image={`linear-gradient(to right, ${preset.colors.join(', ')})`}
        onclick={() => applyPreset(preset.colors)}
        title={preset.name}
      ></button>
    {/each}
  </div>
</div>

{#snippet dot(picker: ColorPickerState, color: string, name: string)}
  <button
    type="button"
    class="color-dot {name.toLowerCase()}"
    style:background-color={color}
    onclick={() => picker.toggle()}
    bind:this={picker.triggerElement}
    aria-label="{name} color"
  ></button>
{/snippet}

{#snippet popup(
  picker: ColorPickerState,
  value: string,
  onchange: (color: string) => void,
  isMiddle = false
)}
  {#if picker.isOpen}
    <div
      use:picker.portal
      class="color-popup"
      style:top="{picker.position.top}px"
      style:left="{picker.position.left}px"
      bind:this={picker.popupElement}
      in:fade={{ duration: 100 }}
    >
      <ColorPicker {value} oninput={onchange} />
      {#if isMiddle}
        <button
          type="button"
          class="auto-btn"
          onclick={() => {
            middleColorManuallySet = false
            colorMiddle = interpolateColor(colorMin, colorMax, 0.5)
          }}
        >
          Auto-calculate
        </button>
      {/if}
    </div>
  {/if}
{/snippet}

{@render popup(minPicker, colorMin, handleMinChange)}
{@render popup(middlePicker, colorMiddle, handleMiddleChange, true)}
{@render popup(maxPicker, colorMax, handleMaxChange)}

<style>
  .preview-container {
    height: 16px;
    position: relative;
    margin: 4px 6px;
  }
  /* Gradients span the border box: sized to the padding box they repeat
     under the translucent border, edging each end with the other end's color. */
  .gradient-bar,
  .preset-btn {
    background-origin: border-box;
  }
  .gradient-bar {
    width: 100%;
    height: 100%;
    border-radius: var(--rounded-md);
    border: 1px solid var(--c-border);
    display: flex;
    align-items: center;
    position: relative;
  }
  .color-dot {
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 2px solid white;
    outline: 1px solid color-mix(in srgb, var(--c-black) 30%, transparent);
    position: absolute;
    cursor: pointer;
    padding: 0;
    top: 50%;
    transform: translateY(-50%);
    box-sizing: border-box;

    &.min {
      left: -6px;
    }
    &.middle {
      left: calc(50% - 6px);
    }
    &.max {
      right: -6px;
    }
  }
  .presets {
    display: flex;
    gap: var(--spacing-xs);
    justify-content: flex-start;
    padding: 2px 0;
  }
  .preset-btn {
    width: 18px;
    height: 18px;
    border-radius: var(--rounded);
    border: 1px solid var(--c-border);
    cursor: pointer;
    padding: 0;
    transition: transform var(--transition-fast);

    &:hover {
      transform: scale(1.1);
      border-color: var(--c-darkgrey);
    }
  }
  .color-popup {
    position: fixed;
    padding: 10px;
    background-color: white;
    border-radius: var(--rounded);
    border: 1px solid var(--c-border-overlay);
    z-index: 9999;
    width: 210px;
  }
  .auto-btn {
    width: 100%;
    margin-top: 8px;
    font-size: var(--text-xs);
    font-weight: 500;
    padding: 4px;
    cursor: pointer;
    background: var(--c-lightgrey);
    border: 1px solid var(--c-midgrey);
    border-radius: var(--rounded);
    color: var(--c-black);

    &:hover {
      background: var(--c-grey);
    }
  }
</style>
