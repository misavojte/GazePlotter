import { createContext } from 'svelte'
import type { GazePlotterSession } from './session'

// Deliberately light: leaf state modules import this, never ./session's graph.

const [getSession, setSession, hasSession] = createContext<GazePlotterSession>()

export const setGazePlotterSessionContext = setSession

export function getGazePlotterSession(): GazePlotterSession {
  try {
    if (hasSession()) return getSession()
  } catch {
    // Context access is only available during component initialization.
  }

  throw new Error(
    'GazePlotter session is not available. Access it from within a GazePlotter tree or pass dependencies explicitly.'
  )
}

/** One instance per session: `const useX = sessionScoped(() => new X())`,
 *  resolved at component init, or from an explicit session outside the tree.
 *  Module-level `$state` is pinned away.
 *  State that services are constructed with stays a session field. */
export function sessionScoped<T>(
  create: (session: GazePlotterSession) => T
): (session?: GazePlotterSession) => T {
  const bySession = new WeakMap<GazePlotterSession, T>()
  return (session = getGazePlotterSession()) => {
    let value = bySession.get(session)
    if (value === undefined) {
      value = create(session)
      bySession.set(session, value)
    }
    return value
  }
}
