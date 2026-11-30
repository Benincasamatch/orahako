import * as React from "react"

export type UiHapticEffect =
  | "tap"
  | "longPress"
  | "segmentTick"
  | "segmentFrequentTick"
  | "toggleOn"
  | "toggleOff"
  | "gestureThresholdActivate"
  | "gestureThresholdDeactivate"
  | "dragStart"
  | "gestureStart"
  | "gestureEnd"
  | "confirm"
  | "reject"

export type PerformHaptic = (effect: UiHapticEffect) => void

const NOOP_PERFORM: PerformHaptic = () => {}

const HapticsContext = React.createContext<PerformHaptic>(NOOP_PERFORM)

export interface HapticsProviderProps {
  readonly perform?: PerformHaptic
  readonly children: React.ReactNode
}

export function HapticsProvider({ perform, children }: HapticsProviderProps) {
  return (
    <HapticsContext.Provider value={perform ?? NOOP_PERFORM}>{children}</HapticsContext.Provider>
  )
}

export function useHaptics(): PerformHaptic {
  return React.useContext(HapticsContext)
}
