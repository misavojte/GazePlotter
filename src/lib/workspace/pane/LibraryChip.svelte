<script lang="ts">
  import Image from 'lucide-svelte/icons/image'
  import Shapes from 'lucide-svelte/icons/shapes'
  import Users from 'lucide-svelte/icons/users'
  import Flag from 'lucide-svelte/icons/flag'
  import Eye from 'lucide-svelte/icons/eye'
  import type { Library } from '$lib/prepare/panelState.svelte'
  import type { LucideIconComponent } from '$lib/shared/icon'

  /** A data library's mark: its icon on its own hue, the same in the study's list and over a library's page. */
  interface Props {
    library: Library
  }

  const { library }: Props = $props()

  const ICONS: Record<Library, LucideIconComponent> = {
    stimuli: Image,
    aois: Shapes,
    participants: Users,
    events: Flag,
    eyeMovements: Eye,
  }
  const Icon = $derived(ICONS[library])
</script>

<span class="chip" aria-hidden="true" style:--hue="var(--c-{library === 'eyeMovements' ? 'eye-movements' : library})"><Icon size={16} strokeWidth={2} aria-hidden="true" /></span>

<style>
  .chip {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 9px;
    color: var(--hue);
    background: color-mix(in srgb, var(--hue) 14%, transparent);
  }
</style>
