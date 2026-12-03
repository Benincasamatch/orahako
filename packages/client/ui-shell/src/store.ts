import { defineStore, type PullRefreshIndicatorMode } from "@orahako/sdk"
import {
  normalizeDynamicColorPalette,
  normalizeHexColor,
  type DynamicColorSeed,
} from "./dynamic-color"

export type CardStyle = "solid" | "translucent" | "glass"
export type BackgroundStyle = "overlay" | "blur-overlay"
export type DynamicColorSource = "background" | "custom"

export const DEFAULT_SIDEBAR_WIDTH = 288
export const MIN_SIDEBAR_WIDTH = 208
export const MAX_SIDEBAR_WIDTH = 384

export interface AppearanceStoreState {
  readonly backgroundImage: string
  readonly backgroundStyle: BackgroundStyle
  readonly backgroundOverlayOpacity: number
  readonly backgroundBlurAmount: number
  readonly cardStyle: CardStyle
  readonly cardOpacity: number
  readonly dynamicColorEnabled: boolean
  readonly dynamicColorSource: DynamicColorSource
  readonly customDynamicColor: string
  readonly backgroundPalette: readonly DynamicColorSeed[]
  readonly backgroundSeedIndex: number
  readonly sidebarWidth: number
  readonly pullRefreshMode: PullRefreshIndicatorMode
  readonly pullRefreshImage: string
}

export function clampSidebarWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_SIDEBAR_WIDTH
  return Math.min(MAX_SIDEBAR_WIDTH, Math.max(MIN_SIDEBAR_WIDTH, Math.round(width)))
}

export function computeCardBgOpacity(
  hasBackground: boolean,
  cardStyle: CardStyle,
  cardOpacity: number
): string {
  if (!hasBackground || cardStyle === "solid") {
    return "1"
  }
  if (cardStyle === "translucent") {
    return String(cardOpacity / 100)
  }
  return "0.7"
}

const SCHEDULE_BG_SLOTS = [1, 2, 3, 4, 5, 6, 7, 8] as const
const MIN_SCHEDULE_BLOCK_OPACITY = 84

function buildScheduleBlockTranslucentCss(opacity: number): string {
  return SCHEDULE_BG_SLOTS.map(
    (slot) =>
      `.bg-schedule-${slot} { background-color: color-mix(in oklch, var(--schedule-${slot}) ${opacity}%, transparent) !important; }`
  ).join("\n")
}

export function buildCardStyleCss(
  cardStyle: CardStyle,
  cardOpacity: number,
  options?: { readonly skipBackdropBlur?: boolean }
): string {
  if (cardStyle === "translucent") {
    const scheduleOpacity = Math.max(MIN_SCHEDULE_BLOCK_OPACITY, cardOpacity)
    return [
      `.bg-card { background-color: color-mix(in oklch, var(--card) ${cardOpacity}%, transparent) !important; }`,
      buildScheduleBlockTranslucentCss(scheduleOpacity),
    ].join("\n")
  }
  if (cardStyle === "glass") {
    const scheduleOpacity = Math.max(MIN_SCHEDULE_BLOCK_OPACITY, Math.min(cardOpacity, 86))
    const blurRules = options?.skipBackdropBlur
      ? ""
      : `
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);`
    return [
      `.bg-card {
      background-color: color-mix(in oklch, var(--card) ${Math.min(cardOpacity, 85)}%, transparent) !important;${blurRules}
      border-color: color-mix(in oklch, var(--border) 60%, transparent) !important;
    }`,
      buildScheduleBlockTranslucentCss(scheduleOpacity),
    ].join("\n")
  }
  return ""
}

const initialAppearanceState = (): AppearanceStoreState => ({
  backgroundImage: "",
  backgroundStyle: "overlay",
  backgroundOverlayOpacity: 75,
  backgroundBlurAmount: 20,
  cardStyle: "solid",
  cardOpacity: 100,
  dynamicColorEnabled: false,
  dynamicColorSource: "background",
  customDynamicColor: "",
  backgroundPalette: [],
  backgroundSeedIndex: 0,
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  pullRefreshMode: "default",
  pullRefreshImage: "",
})

export const appearanceStore = defineStore({
  init: initialAppearanceState,
  persist: {
    key: "appearance",
    mode: "local",
    version: 1,
  },
  actions: {
    setBackgroundImage(ctx, backgroundImage: string) {
      ctx.set((prev) => ({
        ...prev,
        backgroundImage,
        ...(backgroundImage === "" ? { backgroundPalette: [], backgroundSeedIndex: 0 } : {}),
      }))
    },
    setBackgroundStyle(ctx, backgroundStyle: BackgroundStyle) {
      ctx.set((prev) => ({ ...prev, backgroundStyle }))
    },
    setBackgroundOverlayOpacity(ctx, opacity: number) {
      const clamped = Math.min(100, Math.max(0, Math.round(opacity)))
      ctx.set((prev) => ({ ...prev, backgroundOverlayOpacity: clamped }))
    },
    setBackgroundBlurAmount(ctx, amount: number) {
      const clamped = Math.min(50, Math.max(1, Math.round(amount)))
      ctx.set((prev) => ({ ...prev, backgroundBlurAmount: clamped }))
    },
    setCardStyle(ctx, cardStyle: CardStyle) {
      ctx.set((prev) => ({ ...prev, cardStyle }))
    },
    setCardOpacity(ctx, opacity: number) {
      const clamped = Math.min(100, Math.max(50, Math.round(opacity)))
      ctx.set((prev) => ({ ...prev, cardOpacity: clamped }))
    },
    setDynamicColorEnabled(ctx, dynamicColorEnabled: boolean) {
      ctx.set((prev) =>
        prev.dynamicColorEnabled === dynamicColorEnabled ? prev : { ...prev, dynamicColorEnabled }
      )
    },
    setCustomDynamicColor(ctx, color: string) {
      const normalized = normalizeHexColor(color)
      if (!normalized) return
      ctx.set((prev) => ({
        ...prev,
        customDynamicColor: normalized,
        dynamicColorSource: "custom",
        dynamicColorEnabled: true,
      }))
    },
    setBackgroundPalette(ctx, palette: readonly DynamicColorSeed[], seedIndex = 0) {
      const normalized = normalizeDynamicColorPalette(palette)
      const clampedIndex =
        normalized.length === 0
          ? 0
          : Math.min(normalized.length - 1, Math.max(0, Math.round(seedIndex)))
      ctx.set((prev) => ({
        ...prev,
        backgroundPalette: normalized,
        backgroundSeedIndex: clampedIndex,
      }))
    },
    setBackgroundSeedIndex(ctx, index: number) {
      ctx.set((prev) => {
        if (prev.backgroundPalette.length === 0) return prev
        const clamped = Math.min(prev.backgroundPalette.length - 1, Math.max(0, Math.round(index)))
        return prev.backgroundSeedIndex === clamped && prev.dynamicColorSource === "background"
          ? prev
          : { ...prev, backgroundSeedIndex: clamped, dynamicColorSource: "background" }
      })
    },
    setSidebarWidth(ctx, width: number) {
      ctx.set((prev) => ({ ...prev, sidebarWidth: clampSidebarWidth(width) }))
    },
    setPullRefreshMode(ctx, pullRefreshMode: PullRefreshIndicatorMode) {
      ctx.set((prev) => ({ ...prev, pullRefreshMode }))
    },
    setPullRefreshImage(ctx, pullRefreshImage: string) {
      ctx.set((prev) => ({ ...prev, pullRefreshImage }))
    },
    resetPullRefresh(ctx) {
      ctx.set((prev) => ({ ...prev, pullRefreshMode: "default", pullRefreshImage: "" }))
    },
    resetBackground(ctx) {
      ctx.set((prev) => ({
        ...prev,
        backgroundImage: "",
        backgroundStyle: "overlay",
        backgroundOverlayOpacity: 75,
        backgroundBlurAmount: 20,
        cardStyle: "solid",
        cardOpacity: 100,
        dynamicColorEnabled: false,
        dynamicColorSource: "background",
        customDynamicColor: "",
        backgroundPalette: [],
        backgroundSeedIndex: 0,
      }))
    },
  },
})

export type AppearanceStoreDefinition = typeof appearanceStore
export type AppearanceStoreInstance = ReturnType<typeof appearanceStore.create>
