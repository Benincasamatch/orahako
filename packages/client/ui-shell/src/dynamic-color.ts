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

export function formatDynamicSwatchColor(seed: DynamicColorSeed): string {
  const normalized = normalizeDynamicColorSeed(seed)
  const swatchC = round(clamp(normalized.c, 0.08, 0.18), 4)
  return `oklch(0.56 ${swatchC} ${normalized.h})`
}

/**
 * Synthesize light (`:root`) and dark (`.dark`) OKLCH theme tokens from a seed.
 * Primary & ring follow the seed hue with safe, WCAG-friendly lightness;
 * secondary, muted, accent, and border receive a subtle atmospheric tint.
 */
export function buildDynamicColorCss(seed: DynamicColorSeed | null | undefined): string {
  if (!seed || !isDynamicColorSeed(seed)) return ""
  const { h, c } = normalizeDynamicColorSeed(seed)

  const lightPrimaryC = round(clamp(c, 0.08, 0.165), 4)
  const lightRingC = round(clamp(lightPrimaryC * 0.85, 0.07, 0.14), 4)
  const darkPrimaryC = round(clamp(c * 0.9, 0.075, 0.15), 4)
  const darkRingC = round(clamp(darkPrimaryC * 0.85, 0.065, 0.13), 4)

  return [
    ":root {",
    `  --primary: oklch(0.48 ${lightPrimaryC} ${h});`,
    `  --primary-foreground: oklch(0.985 0.004 ${h});`,
    `  --secondary: oklch(0.945 0.014 ${h});`,
    `  --secondary-foreground: oklch(0.24 0.03 ${h});`,
    `  --muted: oklch(0.948 0.01 ${h});`,
    `  --muted-foreground: oklch(0.5 0.018 ${h});`,
    `  --accent: oklch(0.935 0.022 ${h});`,
    `  --accent-foreground: oklch(0.24 0.035 ${h});`,
    `  --border: oklch(0.9 0.012 ${h});`,
    `  --input: oklch(0.9 0.012 ${h});`,
    `  --ring: oklch(0.58 ${lightRingC} ${h});`,
    `  --sidebar-primary: oklch(0.48 ${lightPrimaryC} ${h});`,
    `  --sidebar-primary-foreground: oklch(0.985 0.004 ${h});`,
    `  --sidebar-accent: oklch(0.94 0.018 ${h});`,
    `  --sidebar-accent-foreground: oklch(0.24 0.03 ${h});`,
    `  --sidebar-border: oklch(0.91 0.012 ${h});`,
    `  --sidebar-ring: oklch(0.58 ${lightRingC} ${h});`,
    "}",
    ".dark {",
    `  --primary: oklch(0.78 ${darkPrimaryC} ${h});`,
    `  --primary-foreground: oklch(0.18 0.02 ${h});`,
    `  --secondary: oklch(0.265 0.018 ${h});`,
    `  --secondary-foreground: oklch(0.96 0.008 ${h});`,
    `  --muted: oklch(0.26 0.014 ${h});`,
    `  --muted-foreground: oklch(0.71 0.018 ${h});`,
    `  --accent: oklch(0.285 0.026 ${h});`,
    `  --accent-foreground: oklch(0.96 0.01 ${h});`,
    `  --border: oklch(0.92 0.018 ${h} / 12%);`,
    `  --input: oklch(0.92 0.018 ${h} / 16%);`,
    `  --ring: oklch(0.68 ${darkRingC} ${h});`,
    `  --sidebar-primary: oklch(0.78 ${darkPrimaryC} ${h});`,
    `  --sidebar-primary-foreground: oklch(0.18 0.02 ${h});`,
    `  --sidebar-accent: oklch(0.275 0.022 ${h});`,
    `  --sidebar-accent-foreground: oklch(0.96 0.008 ${h});`,
    `  --sidebar-border: oklch(0.92 0.018 ${h} / 12%);`,
    `  --sidebar-ring: oklch(0.68 ${darkRingC} ${h});`,
    "}",
  ].join("\n")
}
