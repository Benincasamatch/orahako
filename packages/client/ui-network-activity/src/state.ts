import { defineStore } from "@orahako/sdk"

export type ActivityDensity = "compact" | "detailed" | "debug"

export interface ActivitySettingsState {
  readonly density: ActivityDensity
  readonly showRequestLabel: boolean
  readonly showTiming: boolean
  readonly showCompletionCheck: boolean
  readonly showDebugHost: boolean
  readonly showMascots: boolean
  readonly longMascots: boolean
}

export function isActivityDensity(value: unknown): value is ActivityDensity {
  return value === "compact" || value === "detailed" || value === "debug"
}

export const DEFAULT_ACTIVITY_SETTINGS: ActivitySettingsState = {
  density: "compact",
  showRequestLabel: true,
  showTiming: false,
  showCompletionCheck: true,
  showDebugHost: false,
  showMascots: true,
  longMascots: false,
}

export const activitySettingsStore = defineStore({
  init: (): ActivitySettingsState => ({ ...DEFAULT_ACTIVITY_SETTINGS }),
  persist: {
    key: "settings",
    mode: "local",
    version: 1,
  },
  actions: {
    setDensity(ctx, density: ActivityDensity) {
      if (!isActivityDensity(density)) return
      ctx.set((prev) => (prev.density === density ? prev : { ...prev, density }))
    },
    setShowRequestLabel(ctx, showRequestLabel: boolean) {
      ctx.set((prev) =>
        prev.showRequestLabel === showRequestLabel ? prev : { ...prev, showRequestLabel }
      )
    },
    setShowTiming(ctx, showTiming: boolean) {
      ctx.set((prev) => (prev.showTiming === showTiming ? prev : { ...prev, showTiming }))
    },
    setShowCompletionCheck(ctx, showCompletionCheck: boolean) {
      ctx.set((prev) =>
        prev.showCompletionCheck === showCompletionCheck ? prev : { ...prev, showCompletionCheck }
      )
    },
    setShowDebugHost(ctx, showDebugHost: boolean) {
      ctx.set((prev) => (prev.showDebugHost === showDebugHost ? prev : { ...prev, showDebugHost }))
    },
    setShowMascots(ctx, showMascots: boolean) {
      ctx.set((prev) => (prev.showMascots === showMascots ? prev : { ...prev, showMascots }))
    },
    setLongMascots(ctx, longMascots: boolean) {
      ctx.set((prev) => (prev.longMascots === longMascots ? prev : { ...prev, longMascots }))
    },
  },
})

export type ActivitySettingsStore = typeof activitySettingsStore
