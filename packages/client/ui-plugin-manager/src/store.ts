import { defineStore, type StoreInstance } from "@orahako/sdk"

export interface PluginManagerPreferencesState {
  readonly autoCheckUpdates: boolean
  readonly lastUpdateCheck: number
  readonly showSystemPlugins: boolean
  readonly skipSideloadWarning: boolean
  readonly showMarketMap: boolean
}

const initialPreferences = (): PluginManagerPreferencesState => ({
  autoCheckUpdates: true,
  lastUpdateCheck: 0,
  showSystemPlugins: false,
  skipSideloadWarning: false,
  showMarketMap: true,
})

export const pluginManagerPreferencesStore = defineStore({
  init: initialPreferences,
  persist: {
    key: "preferences",
    mode: "local",
    version: 1,
  },
  actions: {
    setAutoCheckUpdates(ctx, autoCheckUpdates: boolean) {
      ctx.set((prev) =>
        prev.autoCheckUpdates === autoCheckUpdates ? prev : { ...prev, autoCheckUpdates }
      )
    },
    setLastUpdateCheck(ctx, lastUpdateCheck: number) {
      ctx.set((prev) =>
        prev.lastUpdateCheck === lastUpdateCheck ? prev : { ...prev, lastUpdateCheck }
      )
    },
    setShowSystemPlugins(ctx, showSystemPlugins: boolean) {
      ctx.set((prev) =>
        prev.showSystemPlugins === showSystemPlugins ? prev : { ...prev, showSystemPlugins }
      )
    },
    setSkipSideloadWarning(ctx, skipSideloadWarning: boolean) {
      ctx.set((prev) =>
        prev.skipSideloadWarning === skipSideloadWarning ? prev : { ...prev, skipSideloadWarning }
      )
    },
    setShowMarketMap(ctx, showMarketMap: boolean) {
      ctx.set((prev) => (prev.showMarketMap === showMarketMap ? prev : { ...prev, showMarketMap }))
    },
  },
})

export type PluginManagerPreferencesStore = typeof pluginManagerPreferencesStore
export type PluginManagerPreferencesStoreInstance = StoreInstance<
  PluginManagerPreferencesState,
  typeof pluginManagerPreferencesStore.spec.actions
>
