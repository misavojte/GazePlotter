import type { DataEngine } from '$lib/data/engine'
import { classificationSources, classifiedBy } from '$lib/data/eyeMovements/provenance'
import type { Library } from './panelState.svelte'

/**
 * What a library holds, beside its name: a bare count where the name says
 * what is counted ("Stimuli 12"), and for eye movements who classified
 * them ("From files", "GazePlotter I-VT"). Empty without data. Reactive.
 */
export function librarySummary(engine: DataEngine, library: Library): string {
  const meta = engine.metadata
  if (!meta) return ''
  if (library === 'stimuli') return String(meta.stimuli.order.length)
  if (library === 'aois') return String(meta.aois.parts.order.length)
  if (library === 'participants') return String(meta.participants.order.length)
  if (library === 'events') return String(meta.channels.order.length)
  // Rows that land and a new setting install the evidence anew.
  void engine.mediaVersion
  void engine.capabilityVersion
  const evidence = engine.evidence
  if (!evidence) return ''
  return classifiedBy(classificationSources(evidence, engine.gazeSources, meta.classification, engine.recordingCapabilities), engine.classifyProgress !== null)
}
