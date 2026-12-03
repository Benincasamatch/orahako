export interface DynamicColorSeed {
  /** OKLCH hue angle in degrees [0, 360). */
  readonly h: number
  /** OKLCH chroma representing relative vividness (0..0.24). */
  readonly c: number
}

const HUE_BUCKETS = 24
const MIN_HUE_SEPARATION_DEG = 32
const MAX_SAMPLE_DIMENSION = 64

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

function round(value: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round(value * factor) / factor
}

function normalizeHue(hue: number): number {
  const mod = hue % 360
  return mod < 0 ? mod + 360 : mod
}

function hueDistance(a: number, b: number): number {
  const diff = Math.abs(normalizeHue(a) - normalizeHue(b))
  return diff > 180 ? 360 - diff : diff
}

export function isDynamicColorSeed(value: unknown): value is DynamicColorSeed {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return (
    typeof record.h === "number" &&
    Number.isFinite(record.h) &&
    typeof record.c === "number" &&
    Number.isFinite(record.c)
  )
}

export function normalizeDynamicColorSeed(seed: DynamicColorSeed): DynamicColorSeed {
  return {
    h: round(normalizeHue(seed.h), 1),
    c: round(clamp(seed.c, 0, 0.24), 4),
  }
}

export function normalizeDynamicColorPalette(
  palette: readonly DynamicColorSeed[]
): DynamicColorSeed[] {
  const normalized: DynamicColorSeed[] = []
  for (const item of palette) {
    if (!isDynamicColorSeed(item)) continue
    normalized.push(normalizeDynamicColorSeed(item))
    if (normalized.length >= 4) break
  }
  return normalized
}

function srgbChannelToLinear(channel: number): number {
  const v = channel / 255
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
}

/**
 * Convert an sRGB triplet (0..255) into OKLCH (L in 0..1, C >= 0, H in 0..360).
 * Uses Björn Ottosson's OKLab matrices.
 */
export function srgbToOklch(
  r: number,
  g: number,
  b: number
): { readonly l: number; readonly c: number; readonly h: number } {
  const lr = srgbChannelToLinear(r)
  const lg = srgbChannelToLinear(g)
  const lb = srgbChannelToLinear(b)

  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)

  const okL = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const okA = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const okB = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s

  const chroma = Math.hypot(okA, okB)
  const hue = chroma < 1e-6 ? 0 : normalizeHue((Math.atan2(okB, okA) * 180) / Math.PI)
  return { l: okL, c: chroma, h: hue }
}

interface HueBucket {
  weight: number
  cosSum: number
  sinSum: number
  chromaSum: number
}

/**
 * Extract up to `maxColors` perceptually distinct OKLCH seed colors from RGBA pixels.
 * Ignores transparent, near-black, near-white, and near-gray pixels so extracted
 * seeds stay vivid and clean rather than collapsing into muddy averages.
 */
export function extractPaletteFromRgba(data: Uint8ClampedArray, maxColors = 4): DynamicColorSeed[] {
  const buckets: HueBucket[] = Array.from({ length: HUE_BUCKETS }, () => ({
    weight: 0,
    cosSum: 0,
    sinSum: 0,
    chromaSum: 0,
  }))

  for (let i = 0; i + 3 < data.length; i += 4) {
    const alpha = data[i + 3]!
    if (alpha < 128) continue

    const { l, c, h } = srgbToOklch(data[i]!, data[i + 1]!, data[i + 2]!)
    if (l < 0.16 || l > 0.94 || c < 0.035) continue

    const chromaFactor = Math.min(c, 0.24) / 0.24
    const lightnessFactor = Math.max(0.25, 1 - Math.abs(l - 0.56) * 1.1)
    const weight = (0.35 + 0.65 * chromaFactor) * lightnessFactor

    const bucketIndex = Math.min(HUE_BUCKETS - 1, Math.floor((h / 360) * HUE_BUCKETS))
    const bucket = buckets[bucketIndex]!
    const rad = (h * Math.PI) / 180
    bucket.weight += weight
    bucket.cosSum += Math.cos(rad) * weight
    bucket.sinSum += Math.sin(rad) * weight
    bucket.chromaSum += c * weight
  }

  const candidates = buckets
    .filter((bucket) => bucket.weight > 0)
    .map((bucket) => {
      const avgHue = normalizeHue((Math.atan2(bucket.sinSum, bucket.cosSum) * 180) / Math.PI)
      const avgChroma = bucket.chromaSum / bucket.weight
      const score = bucket.weight * (0.45 + 0.55 * Math.min(avgChroma / 0.16, 1))
      return {
        seed: normalizeDynamicColorSeed({ h: avgHue, c: avgChroma }),
        score,
      }
    })
    .sort((a, b) => b.score - a.score)

  const selected: DynamicColorSeed[] = []
  for (const candidate of candidates) {
    if (selected.some((item) => hueDistance(item.h, candidate.seed.h) < MIN_HUE_SEPARATION_DEG)) {
      continue
    }
    selected.push(candidate.seed)
    if (selected.length >= maxColors) break
  }

  return selected
}

/**
 * Downsample an image URL or data URL on an offscreen canvas and extract its
 * OKLCH seed palette. Resolves to `[]` if canvas decoding is unavailable or fails.
 */
export function extractPaletteFromImageSource(
  src: string,
  maxColors = 4
): Promise<DynamicColorSeed[]> {
  if (typeof document === "undefined" || typeof Image === "undefined" || !src) {
    return Promise.resolve([])
  }

  return new Promise((resolve) => {
    const img = new Image()
    if (!src.startsWith("data:") && !src.startsWith("blob:")) {
      img.crossOrigin = "anonymous"
    }

    const cleanup = () => {
      img.onload = null
      img.onerror = null
    }

    img.onload = () => {
      cleanup()
      try {
        const naturalW = img.naturalWidth || img.width
        const naturalH = img.naturalHeight || img.height
        if (naturalW <= 0 || naturalH <= 0) {
          resolve([])
          return
        }
        const scale = Math.min(1, MAX_SAMPLE_DIMENSION / Math.max(naturalW, naturalH))
        const width = Math.max(1, Math.round(naturalW * scale))
        const height = Math.max(1, Math.round(naturalH * scale))

        const canvas = document.createElement("canvas")
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext("2d", { willReadFrequently: true })
        if (!ctx) {
          resolve([])
          return
        }
        ctx.drawImage(img, 0, 0, width, height)
        const imageData = ctx.getImageData(0, 0, width, height)
        resolve(extractPaletteFromRgba(imageData.data, maxColors))
      } catch {
        resolve([])
      }
    }

    img.onerror = () => {
      cleanup()
      resolve([])
    }

    img.src = src
  })
}

export const PRESET_DYNAMIC_COLORS: readonly string[] = [
  "#e46b8e",
  "#e06d53",
  "#d99326",
  "#4b9c6e",
  "#2c9898",
  "#3b82d6",
  "#7c6be0",
  "#b85499",
]

function linearToSrgbChannel(value: number): number {
  const clamped = clamp(value, 0, 1)
  const srgb = clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055
  return Math.round(clamp(srgb, 0, 1) * 255)
}

/**
 * Convert an OKLCH color into a gamut-clamped `#rrggbb` hex string.
 */
export function oklchToHex(l: number, c: number, h: number): string {
  const rad = (normalizeHue(h) * Math.PI) / 180
  const okA = c * Math.cos(rad)
  const okB = c * Math.sin(rad)

  const l_ = l + 0.3963377774 * okA + 0.2158037573 * okB
  const m_ = l - 0.1055613458 * okA - 0.0638541728 * okB
  const s_ = l - 0.0894841775 * okA - 1.291485548 * okB

  const l3 = l_ * l_ * l_
  const m3 = m_ * m_ * m_
  const s3 = s_ * s_ * s_

  const lr = +4.0767416621 * l3 - 3.3077115913 * m3 + 0.2309699292 * s3
  const lg = -1.2684380046 * l3 + 2.6097574011 * m3 - 0.3413193965 * s3
  const lb = -0.0041960863 * l3 - 0.7034186147 * m3 + 1.707614701 * s3

  const r = linearToSrgbChannel(lr)
  const g = linearToSrgbChannel(lg)
  const b = linearToSrgbChannel(lb)

  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`
}

export function formatDynamicSwatchColor(seed: DynamicColorSeed): string {
  const normalized = normalizeDynamicColorSeed(seed)
  const swatchC = round(clamp(normalized.c, 0.08, 0.18), 4)
  return `oklch(0.56 ${swatchC} ${normalized.h})`
}

export function normalizeHexColor(value: string): string | null {
  const trimmed = value.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase()
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1]!
    const g = trimmed[2]!
    const b = trimmed[3]!
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
  }
  return null
}

export function parseHexToDynamicColorSeed(hex: string): DynamicColorSeed | null {
  const normalized = normalizeHexColor(hex)
  if (!normalized) return null
  const r = Number.parseInt(normalized.slice(1, 3), 16)
  const g = Number.parseInt(normalized.slice(3, 5), 16)
  const b = Number.parseInt(normalized.slice(5, 7), 16)
  const { c, h } = srgbToOklch(r, g, b)
  return normalizeDynamicColorSeed({ h, c })
}

/**
 * Compute an adaptive light-mode primary lightness so pink/red/blue/purple hues
 * stay fresh and luminous instead of muddy dark maroon, while yellow/lime hues
 * stay deep enough to keep white foreground text legible.
 */
function lightPrimaryLightnessForHue(hue: number): number {
  const h = normalizeHue(hue)
  if (h >= 65 && h <= 145) return 0.5
  if (h > 45 && h < 65) return 0.54
  if (h > 145 && h < 170) return 0.54
  return 0.58
}

/**
 * Synthesize light (`:root`) and dark (`.dark`) Material You OKLCH theme tokens from a seed.
 */
export function buildDynamicColorCss(seed: DynamicColorSeed | null | undefined): string {
  if (!seed || !isDynamicColorSeed(seed)) return ""
  const { h, c } = normalizeDynamicColorSeed(seed)

  const lightPrimaryL = lightPrimaryLightnessForHue(h)
  const lightPrimaryC = round(clamp(c * 1.05, 0.09, 0.175), 4)
  const lightRingC = round(clamp(lightPrimaryC * 0.85, 0.075, 0.145), 4)
  const lightTonalInkC = round(clamp(c * 0.65, 0.065, 0.115), 4)
  const lightInkC = round(clamp(c * 0.2, 0.02, 0.032), 4)
  const lightMutedInkC = round(clamp(c * 0.16, 0.014, 0.024), 4)

  const darkPrimaryC = round(clamp(c * 0.9, 0.075, 0.15), 4)
  const darkRingC = round(clamp(darkPrimaryC * 0.85, 0.065, 0.13), 4)
  const darkTonalInkC = round(clamp(c * 0.45, 0.045, 0.08), 4)

  return [
    ":root {",
    `  --background: oklch(0.97 0.008 ${h});`,
    `  --foreground: oklch(0.285 ${lightInkC} ${h});`,
    `  --card: oklch(0.992 0.004 ${h});`,
    `  --card-foreground: oklch(0.285 ${lightInkC} ${h});`,
    `  --popover: oklch(0.992 0.004 ${h});`,
    `  --popover-foreground: oklch(0.285 ${lightInkC} ${h});`,
    `  --primary: oklch(${lightPrimaryL} ${lightPrimaryC} ${h});`,
    `  --primary-foreground: oklch(0.988 0.004 ${h});`,
    `  --secondary: oklch(0.94 0.03 ${h});`,
    `  --secondary-foreground: oklch(0.45 ${lightTonalInkC} ${h});`,
    `  --muted: oklch(0.95 0.014 ${h});`,
    `  --muted-foreground: oklch(0.51 ${lightMutedInkC} ${h});`,
    `  --accent: oklch(0.93 0.034 ${h});`,
    `  --accent-foreground: oklch(0.42 ${lightTonalInkC} ${h});`,
    `  --border: oklch(0.9 0.016 ${h});`,
    `  --input: oklch(0.9 0.016 ${h});`,
    `  --ring: oklch(0.64 ${lightRingC} ${h});`,
    `  --sidebar: oklch(0.984 0.006 ${h});`,
    `  --sidebar-foreground: oklch(0.285 ${lightInkC} ${h});`,
    `  --sidebar-primary: oklch(${lightPrimaryL} ${lightPrimaryC} ${h});`,
    `  --sidebar-primary-foreground: oklch(0.988 0.004 ${h});`,
    `  --sidebar-accent: oklch(0.935 0.028 ${h});`,
    `  --sidebar-accent-foreground: oklch(0.44 ${lightTonalInkC} ${h});`,
    `  --sidebar-border: oklch(0.91 0.016 ${h});`,
    `  --sidebar-ring: oklch(0.64 ${lightRingC} ${h});`,
    "}",
    ".dark {",
    `  --background: oklch(0.14 0.008 ${h});`,
    `  --foreground: oklch(0.945 0.012 ${h});`,
    `  --card: oklch(0.195 0.012 ${h});`,
    `  --card-foreground: oklch(0.945 0.012 ${h});`,
    `  --popover: oklch(0.195 0.012 ${h});`,
    `  --popover-foreground: oklch(0.945 0.012 ${h});`,
    `  --primary: oklch(0.78 ${darkPrimaryC} ${h});`,
    `  --primary-foreground: oklch(0.18 0.02 ${h});`,
    `  --secondary: oklch(0.27 0.03 ${h});`,
    `  --secondary-foreground: oklch(0.88 ${darkTonalInkC} ${h});`,
    `  --muted: oklch(0.26 0.016 ${h});`,
    `  --muted-foreground: oklch(0.72 0.022 ${h});`,
    `  --accent: oklch(0.29 0.036 ${h});`,
    `  --accent-foreground: oklch(0.9 ${darkTonalInkC} ${h});`,
    `  --border: oklch(0.92 0.018 ${h} / 12%);`,
    `  --input: oklch(0.92 0.018 ${h} / 16%);`,
    `  --ring: oklch(0.68 ${darkRingC} ${h});`,
    `  --sidebar: oklch(0.205 0.012 ${h});`,
    `  --sidebar-foreground: oklch(0.945 0.012 ${h});`,
    `  --sidebar-primary: oklch(0.78 ${darkPrimaryC} ${h});`,
    `  --sidebar-primary-foreground: oklch(0.18 0.02 ${h});`,
    `  --sidebar-accent: oklch(0.28 0.032 ${h});`,
    `  --sidebar-accent-foreground: oklch(0.89 ${darkTonalInkC} ${h});`,
    `  --sidebar-border: oklch(0.92 0.018 ${h} / 12%);`,
    `  --sidebar-ring: oklch(0.68 ${darkRingC} ${h});`,
    "}",
  ].join("\n")
}
