import { leftOutQualifier, withQualifiers, type Sample } from '$lib/plots/shared/labels'
import { axisRangeQualifierOf, hasEventBound, timeAxisQuantity, type TimelineRangeSettings } from '$lib/plots/shared/timeRange'

// Time is the main axis here, so the binning window trails as a qualifier
// (e.g. "Elapsed time / ms (1000 ms window / 100 ms step)"); no ms range
// qualifier: the axis itself shows the range. An event range is locked on its
// start event ("Time from Task start / ms"), its bounds said, and the N it
// left (`N = 28 of 30`) when it left participants out.
export function getEvolvingMetricsXAxisLabel(
  windowDesc: string,
  range: TimelineRangeSettings,
  sample: Sample
): string {
  return withQualifiers(
    timeAxisQuantity(range),
    windowDesc,
    hasEventBound(range) ? axisRangeQualifierOf(range) : null,
    leftOutQualifier([sample])
  )
}
