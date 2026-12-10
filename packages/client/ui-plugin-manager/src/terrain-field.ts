/**
 * Cartographic topographic terrain renderer.
 *
 * Generates a continuous elevation field (anisotropic mountain ridges +
 * domain-warped multi-octave fBm valleys) and renders:
 * - Hypsometric elevation tinting (分层设色)
 * - Northwest directional hillshade (坡面光照)
 * - Uniform-interval contour lines (等高距一致): 4 fine intermediate contours
 *   (首曲线) between every bold index contour (计曲线), anti-aliased to a
 *   constant screen-space stroke width via exact gradient normalization `|∇h|`.
 */

export interface TerrainPeak {
  readonly id: string
  readonly x: number
  readonly y: number
  /** Normalized peak height in meters (e.g. 320..920). */
  readonly elevationMeters: number
  /** Horizontal spread along major ridge axis (world px). */
  readonly spreadMajor: number
  /** Horizontal spread perpendicular to ridge axis (world px). */
  readonly spreadMinor: number
  /** Ridge orientation angle in radians. */
  readonly angle: number
  /** Optional secondary spur offset for organic mountain shoulders. */
  readonly spurX: number
  readonly spurY: number
}

export interface TerrainPalette {
  readonly bg: readonly [number, number, number]
  readonly fg: readonly [number, number, number]
  readonly muted: readonly [number, number, number]
  readonly primary: readonly [number, number, number]
  readonly isLight: boolean
}

export interface TerrainRenderOptions {
  readonly width: number
  readonly height: number
  readonly worldWidth: number
  readonly worldHeight: number
  readonly peaks: readonly TerrainPeak[]
  readonly palette: TerrainPalette
  /** Constant contour interval in meters (default 20m; index contour every 5th = 100m). */
  readonly contourInterval?: number
  /** Optional focused plugin world position to cast a subtle warm highlight. */
  readonly focusPoint?: readonly [number, number] | null
}

function hash2D(ix: number, iy: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263)
  n = Math.imul(n ^ (n >>> 13), 1274126177)
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295
}

function quintic(t: number): number {
  return t * t * t * (t * (t * 6 - 15) + 10)
}

function valueNoise2D(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = quintic(x - ix)
  const fy = quintic(y - iy)
  const a = hash2D(ix, iy)
  const b = hash2D(ix + 1, iy)
  const c = hash2D(ix, iy + 1)
  const d = hash2D(ix + 1, iy + 1)
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy
}

function fbm2D(x: number, y: number, octaves = 4): number {
  let value = 0
  let amp = 0.5
  let freq = 1
  for (let i = 0; i < octaves; i += 1) {
    value += amp * (valueNoise2D(x * freq, y * freq) * 2 - 1)
    freq *= 2.03
    amp *= 0.5
  }
  return value
}

/**
 * Evaluate continuous terrain elevation in meters at world coordinates `(wx, wy)`.
 * Combines domain-warped fBm foothills (filling the entire map so there are no
 * flat empty voids) with anisotropic Gaussian mountain ridges and shoulders.
 */
export function sampleTerrainElevation(
  wx: number,
  wy: number,
  peaks: readonly TerrainPeak[]
): number {
  // Domain warping bends straight slopes into authentic winding ridges & valleys.
  const sx = wx * 0.0029
  const sy = wy * 0.0029
  const warpX = fbm2D(sx + 4.2, sy + 1.7, 3) * 0.72
  const warpY = fbm2D(sx - 3.1, sy + 6.4, 3) * 0.72

  const baseNoise = fbm2D(sx + warpX, sy + warpY, 4)
  // Ridged noise term gives natural valley drainage & subtle foothill spines.
  const ridgeNoise = 1 - Math.abs(fbm2D(sx * 1.45 - warpY * 0.5, sy * 1.45 + warpX * 0.5, 3))
  let elevation = 135 + baseNoise * 92 + ridgeNoise * ridgeNoise * 68

  let peakMass = 0
  for (let i = 0; i < peaks.length; i += 1) {
    const p = peaks[i]!
    const dx = wx - p.x
    const dy = wy - p.y
    const cosA = Math.cos(p.angle)
    const sinA = Math.sin(p.angle)
    const rx = dx * cosA + dy * sinA
    const ry = -dx * sinA + dy * cosA

    // Anisotropic main ridge (core peak + broad massif skirt)
    const uCore = rx / (p.spreadMajor * 0.62)
    const vCore = ry / (p.spreadMinor * 0.62)
    const core = Math.exp(-0.5 * (uCore * uCore + vCore * vCore))

    const uBase = rx / (p.spreadMajor * 1.45)
    const vBase = ry / (p.spreadMinor * 1.45)
    const base = Math.exp(-0.5 * (uBase * uBase + vBase * vBase))

    // Secondary shoulder spur so each mountain is asymmetric & organic
    const sdx = wx - p.spurX
    const sdy = wy - p.spurY
    const spurSpread = p.spreadMinor * 0.92
    const spur = Math.exp(-0.5 * ((sdx * sdx + sdy * sdy) / (spurSpread * spurSpread)))

    const localHeight = Math.max(0, p.elevationMeters - 160)
    // Perturb slope slightly with domain-warped noise so contours meander naturally on slopes
    const slopeMod = 1 + baseNoise * 0.14
    elevation += localHeight * (0.48 * core + 0.36 * base + 0.22 * spur) * slopeMod
    peakMass += base
  }

  // Slight elevation modulation in valleys so low terrain stays organically contoured
  if (peakMass < 0.4) {
    elevation += fbm2D(sx * 2.1 + 11.3, sy * 2.1 - 5.8, 2) * 24 * (1 - peakMass * 2)
  }

  return Math.max(0, elevation)
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v)
}

function smoothstepEdge(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)))
  return t * t * (3 - 2 * t)
}

/**
 * Resolve any CSS color string (including Tailwind v4 `oklch(...)` / `color-mix(...)`)
 * into `[r, g, b]` bytes using an offscreen 1x1 canvas.
 */
export function resolveCssColorToRgb(
  cssValue: string,
  fallback: readonly [number, number, number]
): readonly [number, number, number] {
  const trimmed = cssValue.trim()
  if (!trimmed || typeof document === "undefined") return fallback
  try {
    const probe = document.createElement("canvas")
    probe.width = 1
    probe.height = 1
    const ctx = probe.getContext("2d", { willReadFrequently: true })
    if (!ctx) return fallback
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = trimmed
    ctx.fillRect(0, 0, 1, 1)
    const data = ctx.getImageData(0, 0, 1, 1).data
    if (data[3] === 0) return fallback
    return [data[0]!, data[1]!, data[2]!]
  } catch {
    return fallback
  }
}

export function readTerrainPalette(el: HTMLElement | null): TerrainPalette {
  const defaultDark: TerrainPalette = {
    bg: [18, 18, 20],
    fg: [236, 234, 228],
    muted: [152, 150, 145],
    primary: [245, 130, 52],
    isLight: false,
  }
  if (!el || typeof window === "undefined" || typeof window.getComputedStyle !== "function") {
    return defaultDark
  }
  const styles = window.getComputedStyle(el)
  const bg = resolveCssColorToRgb(
    styles.getPropertyValue("--card") || styles.getPropertyValue("--background"),
    defaultDark.bg
  )
  const fg = resolveCssColorToRgb(styles.getPropertyValue("--foreground"), defaultDark.fg)
  const muted = resolveCssColorToRgb(
    styles.getPropertyValue("--muted-foreground"),
    defaultDark.muted
  )
  const primary = resolveCssColorToRgb(styles.getPropertyValue("--primary"), defaultDark.primary)
  const luminance = 0.299 * bg[0] + 0.587 * bg[1] + 0.114 * bg[2]
  return {
    bg,
    fg,
    muted,
    primary,
    isLight: luminance > 140,
  }
}

/**
 * Render the topographic elevation field, hillshade, hypsometric bands, and
 * gradient-normalized uniform-interval contour lines into a Canvas 2D context.
 */
export function renderTopographicCanvas(
  ctx: CanvasRenderingContext2D,
  options: TerrainRenderOptions
): void {
  const {
    width,
    height,
    worldWidth,
    worldHeight,
    peaks,
    palette,
    contourInterval = 65,
    focusPoint = null,
  } = options
  if (width <= 0 || height <= 0) return

  const w = Math.round(width)
  const h = Math.round(height)
  const field = new Float32Array(w * h)
  const scaleX = worldWidth / w
  const scaleY = worldHeight / h

  // Pass 1: evaluate exact continuous elevation field h(x, y)
  for (let py = 0; py < h; py += 1) {
    const wy = (py + 0.5) * scaleY
    const rowOffset = py * w
    for (let px = 0; px < w; px += 1) {
      const wx = (px + 0.5) * scaleX
      field[rowOffset + px] = sampleTerrainElevation(wx, wy, peaks)
    }
  }

  // Pass 2: compute central-difference gradient, northwest hillshade, hypsometric bands,
  // and exact screen-space 1px uniform-interval contour lines (4 minor + 1 bold major).
  const img = ctx.createImageData(w, h)
  const data = img.data
  const { bg, fg, primary, isLight } = palette

  // Northwest sunlight direction (normalized)
  const lx = -0.58
  const ly = -0.68
  const lz = 0.45

  // Clean major contour ink adapted to light/dark theme
  const majorInkR = primary[0] * 0.32 + fg[0] * 0.68
  const majorInkG = primary[1] * 0.32 + fg[1] * 0.68
  const majorInkB = primary[2] * 0.32 + fg[2] * 0.68

  for (let py = 0; py < h; py += 1) {
    const yPrev = py > 0 ? py - 1 : 0
    const yNext = py < h - 1 ? py + 1 : h - 1
    const row = py * w
    const rowPrev = yPrev * w
    const rowNext = yNext * w
    const wy = (py + 0.5) * scaleY

    for (let px = 0; px < w; px += 1) {
      const xPrev = px > 0 ? px - 1 : 0
      const xNext = px < w - 1 ? px + 1 : w - 1
      const elev = field[row + px]!

      // Pixel-space partial derivatives of elevation (meters per canvas px)
      const dhdx = (field[row + xNext]! - field[row + xPrev]!) * 0.5
      const dhdy = (field[rowNext + px]! - field[rowPrev + px]!) * 0.5
      const gradMag = Math.hypot(dhdx, dhdy)

      // 1. Hypsometric tinting (stepped gently at each major contour band)
      const bandIndex = Math.floor(elev / contourInterval)
      const bandFrac = Math.min(1, bandIndex / 11)

      // 2. Northwest directional hillshade from surface normal (-dh/dx, -dh/dy, zScale)
      const zScale = 7.5
      const invNorm = 1 / Math.hypot(-dhdx, -dhdy, zScale)
      const lambert = (-dhdx * lx - dhdy * ly + zScale * lz) * invNorm
      const shadeDelta = (lambert - 0.45) * (isLight ? 16 : 22)

      let r = bg[0]
      let g = bg[1]
      let b = bg[2]

      if (isLight) {
        // Warm paper-to-parchment elevation shading in light themes
        r = bg[0] - bandFrac * 15 + shadeDelta * 0.65
        g = bg[1] - bandFrac * 14 + shadeDelta * 0.65
        b = bg[2] - bandFrac * 17 + shadeDelta * 0.65
      } else {
        // Graphite-to-elevated-ridge tonal lift in dark themes
        r = bg[0] + bandFrac * 24 + primary[0] * bandFrac * 0.05 + shadeDelta
        g = bg[1] + bandFrac * 23 + primary[1] * bandFrac * 0.05 + shadeDelta
        b = bg[2] + bandFrac * 22 + primary[2] * bandFrac * 0.05 + shadeDelta
      }

      // 3. Exact distance in pixels to nearest major contour level (major lines only)
      const majorPhase = elev / contourInterval
      const majorDistLevel = Math.abs(majorPhase - Math.round(majorPhase))
      const majorDistPx = (majorDistLevel * contourInterval) / (gradMag + 0.015)

      const majorAlpha = (1 - smoothstepEdge(0.38, 1.25, majorDistPx)) * (isLight ? 0.38 : 0.32)

      // Optional focus thermal glow near hovered/selected plugin
      let focusBoost = 0
      if (focusPoint) {
        const fdx = (px + 0.5) * scaleX - focusPoint[0]
        const fdy = wy - focusPoint[1]
        focusBoost = Math.exp(-(fdx * fdx + fdy * fdy) / (2 * 135 * 135))
      }

      if (majorAlpha > 0.002) {
        const a = Math.min(0.8, majorAlpha * (1 + focusBoost * 1.2))
        const tr = majorInkR * (1 - focusBoost * 0.7) + primary[0] * (focusBoost * 0.7)
        const tg = majorInkG * (1 - focusBoost * 0.7) + primary[1] * (focusBoost * 0.7)
        const tb = majorInkB * (1 - focusBoost * 0.7) + primary[2] * (focusBoost * 0.7)
        r = r * (1 - a) + tr * a
        g = g * (1 - a) + tg * a
        b = b * (1 - a) + tb * a
      }

      const idx = (row + px) * 4
      data[idx] = clampByte(r)
      data[idx + 1] = clampByte(g)
      data[idx + 2] = clampByte(b)
      data[idx + 3] = 255
    }
  }

  ctx.putImageData(img, 0, 0)
}
