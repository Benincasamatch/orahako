import {
  definePlugin,
  defineStore,
  getHapticsCapabilities,
  NATIVE_HAPTICS_CAPABILITY,
  performHaptic,
  PLUGIN_API_VERSION,
  type HapticEffect,
  type NativeHapticsCapabilities,
  type ObservableSource,
  type PluginHapticsService,
  type PluginNativeService,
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

function isIosSafariWeb(): boolean {
  if (typeof navigator === "undefined" || typeof document === "undefined") return false
  const ua = navigator.userAgent || ""
  if (/iPhone|iPad|iPod/i.test(ua)) return true
  return navigator.platform === "MacIntel" && (navigator.maxTouchPoints ?? 0) > 1
}

interface WebHapticsFallback {
  trigger(effect: HapticEffect): void
  dispose(): void
}

/**
 * Lightweight iOS 17.4+ Safari Web haptic fallback using a hidden native switch
 * control. Scoped to the haptics service instance and removed on `dispose()`.
 */
function createIosWebHapticsFallback(): WebHapticsFallback {
  let labelEl: HTMLLabelElement | null = null
  let disposed = false

  function ensureControl(): HTMLLabelElement | null {
    if (disposed || !isIosSafariWeb() || !document.body) return null
    if (labelEl?.isConnected) return labelEl

    const label = document.createElement("label")
    label.setAttribute("aria-hidden", "true")
    label.style.position = "fixed"
    label.style.width = "1px"
    label.style.height = "1px"
    label.style.overflow = "hidden"
    label.style.opacity = "0"
    label.style.pointerEvents = "none"
    label.style.left = "-9999px"

    const input = document.createElement("input")
    input.type = "checkbox"
    input.setAttribute("switch", "")
    input.tabIndex = -1
    label.appendChild(input)
    document.body.appendChild(label)
    labelEl = label
    return label
  }

  return {
    trigger(_effect: HapticEffect): void {
      try {
        ensureControl()?.click()
      } catch {
        // Best-effort feedback; ignore DOM or Safari restrictions.
      }
    },
    dispose(): void {
      if (disposed) return
      disposed = true
      labelEl?.remove()
      labelEl = null
    },
  }
}

export interface DisposableHapticsService extends PluginHapticsService {
  dispose(): void
}

/** Wraps the semantic haptics capability with an app-level preference and iOS Web fallback. */
export function createHapticsService(
  native: PluginNativeService,
  store: HapticsStore
): DisposableHapticsService {
  const webFallback = createIosWebHapticsFallback()
  const enabled: ObservableSource<boolean> = {
    getSnapshot: () => store.source.getSnapshot().enabled,
    subscribe: (listener) => store.source.subscribe(listener),
  }
  return {
    enabled,
    isEnabled: () => store.source.getSnapshot().enabled,
    setEnabled: (nextEnabled) => store.actions.setEnabled(nextEnabled),
    perform: (effect) => {
      if (!store.source.getSnapshot().enabled) return
      if (native.isNative && native.capabilities.has(NATIVE_HAPTICS_CAPABILITY)) {
        void performHaptic(native, effect).catch(() => {
          // Feedback is best-effort; system rejection must not affect interaction.
        })
        return
      }
      webFallback.trigger(effect)
    },
    getCapabilities: async (): Promise<NativeHapticsCapabilities | null> => {
      try {
        return await getHapticsCapabilities(native)
      } catch {
        return null
      }
    },
    dispose: () => {
      webFallback.dispose()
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
    const service = createHapticsService(ctx.native, store)
    ctx.effect(() => () => {
      service.dispose()
      store.dispose()
    })
    ctx.set("haptics", service)
  },
})
