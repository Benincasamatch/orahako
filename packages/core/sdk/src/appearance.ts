import type { ObservableSource } from "./observable"

export type AppearanceColorMode = "light" | "dark" | "system"
export type AppearanceResolvedColorMode = "light" | "dark"
export type PullRefreshIndicatorMode = "default" | "spinner" | "custom"

export interface PullRefreshIndicatorConfig {
  readonly mode: PullRefreshIndicatorMode
  readonly customSrc?: string
}

export interface AppearanceSnapshot {
  readonly colorMode: AppearanceColorMode
  readonly resolvedColorMode: AppearanceResolvedColorMode
  readonly isDark: boolean
  readonly forcedColorMode?: AppearanceResolvedColorMode
  readonly pullRefreshIndicator?: PullRefreshIndicatorConfig
}

export interface PluginAppearanceService {
  readonly state: ObservableSource<AppearanceSnapshot>
  getSnapshot(): AppearanceSnapshot
  subscribe(listener: () => void): () => void
  setColorMode(colorMode: AppearanceColorMode): void
  toggleDark(): void
  setForcedColorMode?(mode: AppearanceResolvedColorMode | null): void
  setPullRefreshIndicator?(config: PullRefreshIndicatorConfig): void
}
