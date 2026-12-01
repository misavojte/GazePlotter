<script lang="ts">
  /**
   * A plot's colour scale as one pane row: the palette (a swatch and its name)
   * and the pencil into the Color Palette Library. How a palette is read
   * (its steps) and its direction belong to the palette and are set in the
   * library, so the pane holds only the choice.
   *
   * Picking a palette copies its stops and steps into the plot, so a later
   * library edit never silently changes a figure already made.
   */
  import { Select } from '$lib/shared/components'
  import type { SelectOption } from '$lib/shared/components'
  import {
    BUILTIN_PALETTES,
    cssGradient,
    paletteScale,
    scaleColors,
    scaleFromPalette,
    swatchSvg,
    type ColorScale,
    type Palette,
  } from '$lib/color'
  import { getGazePlotterSession } from '$lib/session'
  import { paletteLibraryModal } from '$lib/modals/definitions'

  interface Props {
    /** The plot's scale; `mixed` when a bulk selection disagrees. */
    scale: ColorScale | undefined
    mixed: boolean
    /** The plot's default palette id (the scale while unset). */
    defaultPalette: string
    onCommit: (scale: ColorScale) => void
  }

  let { scale, mixed, defaultPalette, onCommit }: Props = $props()

  const { engine, modalState } = getGazePlotterSession()

  const NEW = '__new'
  const CUSTOM = '__custom'

  const current = $derived(scale ?? paletteScale(defaultPalette))
  const own = $derived<Palette[]>(engine.metadata?.palettes ?? [])
  const all = $derived<Palette[]>([...BUILTIN_PALETTES, ...own])
  const named = $derived(current.palette ? all.find(p => p.id === current.palette) : undefined)

  const option = (p: Palette, detail?: string): SelectOption => ({
    label: p.name,
    value: p.id,
    detail,
    thumbnail: swatchSvg(scaleColors(p)),
  })

  const paletteOptions = $derived<SelectOption[]>([
    ...BUILTIN_PALETTES.map(p => option(p)),
    ...own.map(p => option(p, p.steps ? `Yours · ${p.steps} steps` : 'Yours')),
    ...(named ? [] : [{ label: 'Custom', value: CUSTOM, thumbnail: swatchSvg(scaleColors(current)) }]),
    { label: 'New palette…', value: NEW },
  ])

  function openLibrary(startNew: boolean) {
    void modalState.open(paletteLibraryModal, {
      initial: current,
      startNew,
      onUse: next => onCommit(next),
    })
  }

  function pickPalette(id: string) {
    if (id === NEW) return openLibrary(true)
    const p = all.find(x => x.id === id)
    if (p) onCommit(scaleFromPalette(p))
  }
</script>

<Select
  label="Color scale"
  compact
  options={paletteOptions}
  value={named ? named.id : CUSTOM}
  {mixed}
  swatch={mixed ? undefined : cssGradient(scaleColors(current))}
  editAction={{ label: 'Edit palettes in the Color Palette Library', onclick: () => openLibrary(false) }}
  onchange={e => pickPalette(e.detail as string)}
/>
