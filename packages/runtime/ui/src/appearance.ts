import {
  createObservableSource,
  definePlugin,
  PLUGIN_API_VERSION,
  type AppearanceColorMode,
  type AppearanceResolvedColorMode,
  type AppearanceSnapshot,
  type ObservableSource,
  type PluginAppearanceService,
  type PluginNativeService,
  type PluginStorageService,
  type PullRefreshIndicatorConfig,
} from "@orahako/sdk"

export const APPEARANCE_RUNTIME_PLUGIN_ID = "orahako.runtime.appearance"

const STORAGE_KEY = "color-mode"
const NATIVE_WEBVIEW_CAPABILITY = "native.webview@1"
const LIGHT_THEME_COLOR = "#f4f4f6"
const DARK_THEME_COLOR = "#1c1c1e"

function isColorMode(value: unknown): value is AppearanceColorMode {
  return value === "light" || value === "dark" || value === "system"
}

function detectSystemPrefersDark(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
}

const DEFAULT_PULL_REFRESH_INDICATOR: PullRefreshIndicatorConfig = { mode: "default" }

function resolveSnapshot(
  colorMode: AppearanceColorMode,
  systemDark: boolean,
  pullRefreshIndicator: PullRefreshIndicatorConfig,
  forcedColorMode: AppearanceResolvedColorMode | null
): AppearanceSnapshot {
  const resolvedColorMode: AppearanceResolvedColorMode =
    forcedColorMode ??
    (colorMode === "dark" || (colorMode === "system" && systemDark) ? "dark" : "light")
  const isDark = resolvedColorMode === "dark"
  return {
    colorMode,
    resolvedColorMode,
    isDark,
    ...(forcedColorMode ? { forcedColorMode } : {}),
    pullRefreshIndicator,
  }
}

function syncDocumentDarkClass(isDark: boolean, native?: PluginNativeService): void {
  if (typeof document !== "undefined" && document.documentElement?.classList) {
    document.documentElement.classList.toggle("dark", isDark)
    if (typeof document.querySelector === "function") {
      const themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
      if (themeColorMeta) {
        themeColorMeta.setAttribute("content", isDark ? DARK_THEME_COLOR : LIGHT_THEME_COLOR)
      }
    }
  }
  if (native?.isNative && native.capabilities.has(NATIVE_WEBVIEW_CAPABILITY)) {
    void native.capabilities
      .invoke(NATIVE_WEBVIEW_CAPABILITY, "setSystemBarAppearance", { isDark })
      .catch(() => {})
  }
}

export class AppearanceRegistry implements PluginAppearanceService {
  readonly state: ObservableSource<AppearanceSnapshot>
  private readonly stateSource: ReturnType<typeof createObservableSource<AppearanceSnapshot>>
  private colorMode: AppearanceColorMode
  private mutatedBeforeHydration = false
  private systemDark: boolean
  private forcedColorMode: AppearanceResolvedColorMode | null = null
  private pullRefreshIndicator: PullRefreshIndicatorConfig = DEFAULT_PULL_REFRESH_INDICATOR
  private disposed = false
  private detachMedia: (() => void) | null = null

  constructor(
    private readonly storage?: PluginStorageService,
    initialColorMode: AppearanceColorMode = "system",
    private readonly native?: PluginNativeService
  ) {
    this.colorMode = initialColorMode
    this.systemDark = detectSystemPrefersDark()
    const initial = resolveSnapshot(
      this.colorMode,
      this.systemDark,
      this.pullRefreshIndicator,
      this.forcedColorMode
    )
    this.stateSource = createObservableSource<AppearanceSnapshot>(initial)
    this.state = {
      getSnapshot: this.stateSource.getSnapshot,
      subscribe: this.stateSource.subscribe,
    }
    syncDocumentDarkClass(initial.isDark, this.native)
    this.attachMediaListener()
    void this.hydrate()
  }

  getSnapshot = (): AppearanceSnapshot => {
    return this.stateSource.getSnapshot()
  }

  subscribe = (listener: () => void): (() => void) => {
    return this.stateSource.subscribe(listener)
  }

  setColorMode = (colorMode: AppearanceColorMode): void => {
    if (this.disposed || !isColorMode(colorMode)) return
    this.mutatedBeforeHydration = true
    if (this.colorMode !== colorMode) {
      this.colorMode = colorMode
      this.publish()
    }
    void this.persist(colorMode)
  }

  toggleDark = (): void => {
    const current = this.stateSource.getSnapshot()
    this.setColorMode(current.isDark ? "light" : "dark")
  }

  setForcedColorMode = (mode: AppearanceResolvedColorMode | null): void => {
    if (this.disposed) return
    const next = mode === "light" || mode === "dark" ? mode : null
    if (this.forcedColorMode === next) return
    this.forcedColorMode = next
    this.publish()
  }

  setPullRefreshIndicator = (config: PullRefreshIndicatorConfig): void => {
    if (this.disposed) return
    const next: PullRefreshIndicatorConfig =
      config.mode === "custom" && config.customSrc
        ? { mode: "custom", customSrc: config.customSrc }
        : config.mode === "spinner"
          ? { mode: "spinner" }
          : DEFAULT_PULL_REFRESH_INDICATOR
    if (
      this.pullRefreshIndicator.mode === next.mode &&
      this.pullRefreshIndicator.customSrc === next.customSrc
    ) {
      return
    }
    this.pullRefreshIndicator = next
    this.publish()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.detachMedia?.()
    this.detachMedia = null
  }

  private attachMediaListener(): void {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return
    const mql = window.matchMedia("(prefers-color-scheme: dark)")
    const onChange = (event: MediaQueryListEvent) => {
      if (this.disposed) return
      if (this.systemDark === event.matches) return
      this.systemDark = event.matches
      if (this.colorMode !== "system") return
      this.publish()
    }
    if (typeof mql.addEventListener === "function") {
      mql.addEventListener("change", onChange)
      this.detachMedia = () => mql.removeEventListener("change", onChange)
    }
  }

  private async hydrate(): Promise<void> {
    if (!this.storage) return
    try {
      const stored = await this.storage.local.getItem(STORAGE_KEY)
      if (this.disposed || this.mutatedBeforeHydration || !stored) return
      if (isColorMode(stored) && stored !== this.colorMode) {
        this.colorMode = stored
        this.publish()
      }
    } catch {
      // Ignore storage read errors; in-memory mode remains authoritative.
    }
  }

  private async persist(colorMode: AppearanceColorMode): Promise<void> {
    if (!this.storage) return
    try {
      await this.storage.local.setItem(STORAGE_KEY, colorMode)
    } catch {
      // Ignore storage write errors; in-memory mode remains authoritative.
    }
  }

  private publish(): void {
    const next = resolveSnapshot(
      this.colorMode,
      this.systemDark,
      this.pullRefreshIndicator,
      this.forcedColorMode
    )
    syncDocumentDarkClass(next.isDark, this.native)
    this.stateSource.set(next)
  }
}

export const appearanceRuntimePlugin = definePlugin({
  manifest: {
    id: APPEARANCE_RUNTIME_PLUGIN_ID,
    name: "Appearance runtime",
    version: "1.0.0",
    apiVersion: PLUGIN_API_VERSION,
    kind: "runtime",
    entry: "index.js",
    provides: ["appearance"],
  },
  optionalInject: ["storage", "native"] as const,
  apply(ctx) {
    const registry = new AppearanceRegistry(ctx.storage, "system", ctx.native)
    ctx.set("appearance", registry)
    ctx.effect(() => () => {
      registry.dispose()
    })
  },
})
