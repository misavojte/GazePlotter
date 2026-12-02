<script lang="ts">
  import type { DatasetExclusionNotice } from '$lib/data/types'
  import { describePairingError } from '$lib/data/intervalPairing'
  import { Card } from '$lib/shared/components'
  import { formatSecondsAt } from '$lib/shared/format'
  import { naturalCompare } from '$lib/shared/naturalCompare'
  import MetadataSection from './MetadataSection.svelte'
  import InfoRow from './InfoRow.svelte'

  interface Props {
    exclusions: DatasetExclusionNotice[]
  }

  const { exclusions }: Props = $props()

  // Group by stimulus so the report reads like the source: one interval, the
  // participants it was dropped for, and what was wrong.
  const byStimulus = $derived.by(() => {
    const map = new Map<string, DatasetExclusionNotice[]>()
    for (const notice of exclusions) {
      const list = map.get(notice.stimulus)
      if (list) list.push(notice)
      else map.set(notice.stimulus, [notice])
    }
    return [...map.entries()].sort((a, b) => naturalCompare(a[0], b[0]))
  })
</script>

{#if exclusions.length > 0}
  <MetadataSection title="Excluded data (malformed interval markers)">
    <Card padding="sm" gap="8px">
      <p class="summary">
        {exclusions.length} participant-stimulus group{exclusions.length > 1
          ? 's were'
          : ' was'} excluded because their interval markers did not pair. Their
        gaze data is not part of the dataset.
      </p>
    </Card>

    {#each byStimulus as [stimulus, notices] (stimulus)}
      <Card padding="sm" gap="8px">
        <InfoRow label={stimulus} value={`${notices.length} excluded`} variant="exclusion" />
        {#each notices as notice (notice.participant)}
          <div class="exclusion">
            <div class="participant">{notice.participant}</div>
            <ul class="issues">
              {#each notice.issues as issue (issue.kind + issue.timeSeconds)}
                <li>
                  {describePairingError(issue.kind)}
                  <span class="time">{formatSecondsAt(issue.timeSeconds)}</span>
                </li>
              {/each}
            </ul>
          </div>
        {/each}
      </Card>
    {/each}
  </MetadataSection>
{/if}

<style>
  .summary {
    margin: 0;
    color: var(--c-warning);
  }

  .exclusion {
    border-top: 1px solid var(--c-border);
    padding-top: 6px;
  }

  .participant {
    font-weight: 500;
    color: var(--c-black);
  }

  .issues {
    margin: 4px 0 0;
    padding-left: 18px;
    color: var(--c-error);
    font-size: var(--text-lg);
  }

  .time {
    color: var(--c-darkgrey);
  }
</style>
