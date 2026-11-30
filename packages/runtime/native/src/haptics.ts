import {
  definePlugin,
  defineStore,
  getHapticsCapabilities,
  performHaptic,
  PLUGIN_API_VERSION,
  type NativeHapticsCapabilities,
  type PluginHapticsService,
  type PluginNativeService,
  type ObservableSource,
} from "@orahako/sdk"

export const HAPTICS_RUNTIME_PLUGIN_ID = "orahako.runtime.haptics"

export interface HapticsState {
  readonly enabled: boolean
}

export interface HapticsStore {
  readonly source: ObservableSource<HapticsState>
  readonly hydrated: ObservableSource<boolean>
  readonly actions: {
    setEnabled(enabled: boolean): void
  }
  dispose(): void
}

export const hapticsStore = defineStore({
  init: (): HapticsState => ({ enabled: true }),
  persist: {
    key: "preferences",
    mode: "local",
    version: 1,
  },
  actions: {
    setEnabled(ctx, enabled: boolean) {
      ctx.set((prev) => (prev.enabled === enabled ? prev : { enabled }))
    },
  },
})

/** Wraps the semantic haptics capability with an app-level preference. */
export function createHapticsService(
  native: PluginNativeService,
  store: HapticsStore
): PluginHapticsService {
  const enabled: ObservableSource<boolean> = {
    getSnapshot: () => store.source.getSnapshot().enabled,
    subscribe: (listener) => store.source.subscribe(listener),
  }
  return {
    enabled,
    isEnabled: () => store.source.getSnapshot().enabled,
    setEnabled: (enabled) => store.actions.setEnabled(enabled),
    perform: (effect) => {
      if (!store.source.getSnapshot().enabled) return
      void performHaptic(native, effect).catch(() => {
        // Feedback is best-effort; system rejection must not affect interaction.
      })
    },
    getCapabilities: async (): Promise<NativeHapticsCapabilities | null> => {
      try {
        return await getHapticsCapabilities(native)
      } catch {
        return null
      }
    },
  }
}

export const hapticsRuntimePlugin = definePlugin({
  manifest: {
    id: HAPTICS_RUNTIME_PLUGIN_ID,
    name: "Semantic haptics",
    version: "1.0.0",
    apiVersion: PLUGIN_API_VERSION,
    kind: "runtime",
    entry: "index.js",
    inject: ["native", "storage"],
    provides: ["haptics"],
    description: "App-wide semantic haptic feedback backed by native.haptics@1",
  },
  inject: ["native", "storage"] as const,
  apply(ctx) {
    const store = hapticsStore.create(ctx.storage)
    ctx.effect(() => () => store.dispose())
    ctx.set("haptics", createHapticsService(ctx.native, store))
  },
})
