import { defineStore } from "@orahako/sdk"

export type ActivityDensity = "compact" | "detailed" | "debug"

export interface ActivitySettingsState {
  readonly density: ActivityDensity
  readonly showRequestLabel: boolean
  readonly showTiming: boolean
  readonly showCompletionCheck: boolean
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
  showMascots: true,
  longMascots: false,
}

export const activitySettingsStore = defineStore({
  init: (): ActivitySettingsState => ({ ...DEFAULT_ACTIVITY_SETTINGS }),
  persist: {
    key: "settings",
    mode: "local",
    version: 2,
    migrate(persisted): ActivitySettingsState {
      const previous =
        typeof persisted === "object" && persisted !== null && !Array.isArray(persisted)
          ? (persisted as Partial<ActivitySettingsState>)
          : undefined
      return {
        density: isActivityDensity(previous?.density)
          ? previous.density
          : DEFAULT_ACTIVITY_SETTINGS.density,
        showRequestLabel:
          typeof previous?.showRequestLabel === "boolean"
            ? previous.showRequestLabel
            : DEFAULT_ACTIVITY_SETTINGS.showRequestLabel,
        showTiming:
          typeof previous?.showTiming === "boolean"
            ? previous.showTiming
            : DEFAULT_ACTIVITY_SETTINGS.showTiming,
        showCompletionCheck:
          typeof previous?.showCompletionCheck === "boolean"
            ? previous.showCompletionCheck
            : DEFAULT_ACTIVITY_SETTINGS.showCompletionCheck,
        showMascots:
          typeof previous?.showMascots === "boolean"
            ? previous.showMascots
            : DEFAULT_ACTIVITY_SETTINGS.showMascots,
        longMascots:
          typeof previous?.longMascots === "boolean"
            ? previous.longMascots
            : DEFAULT_ACTIVITY_SETTINGS.longMascots,
      }
    },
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
    setShowMascots(ctx, showMascots: boolean) {
      ctx.set((prev) => (prev.showMascots === showMascots ? prev : { ...prev, showMascots }))
    },
    setLongMascots(ctx, longMascots: boolean) {
      ctx.set((prev) => (prev.longMascots === longMascots ? prev : { ...prev, longMascots }))
    },
  },
})

export type ActivitySettingsStore = typeof activitySettingsStore
