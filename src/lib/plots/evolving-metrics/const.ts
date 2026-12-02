import { withQualifiers } from '$lib/plots/shared/labels'
import { axisRangeQualifierOf, hasEventBound, timeAxisQuantity, type TimelineRangeSettings } from '$lib/plots/shared/timeRange'

// Time is the main axis here, so the binning window trails as a mid-dot
// qualifier (e.g. "Elapsed time / ms · 1000 ms window / 100 ms step"); no ms
// range qualifier — the axis itself shows the range. An event range is locked
// on its start event ("Time from Task start / ms"), its bounds and who it left
// out said.
export function getEvolvingMetricsXAxisLabel(
  windowDesc: string,
  range: TimelineRangeSettings = {}
): string {
  return withQualifiers(
    timeAxisQuantity(range),
    windowDesc,
    hasEventBound(range) ? axisRangeQualifierOf(range) : null
  )
}
