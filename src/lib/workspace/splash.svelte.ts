import { sessionScoped } from '$lib/session/context'

/** Whether the splash (`IndicatorLoading`) is on screen, its leaving included: what follows a load, such as a toast, waits until it is gone. */
class SplashState {
  up = $state(false)
}

export const useSplash = sessionScoped(() => new SplashState())
