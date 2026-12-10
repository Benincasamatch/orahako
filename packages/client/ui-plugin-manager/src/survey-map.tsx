import { ArrowUpRight, Compass, GitBranch, Layers, Minus, Plus, RotateCcw, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import type {
  MarketplaceBundle,
  MarketplaceCategory,
  MarketplacePlugin,
  PluginLocale,
  TranslationKeyOf,
} from "@orahako/sdk"
import { Badge, Button, cn, useBackHandler, useHaptics } from "@orahako/ui-primitives"
import { pluginCategory, resolveCategoryLabel, type PluginCategory } from "./categories"
import type { PluginsDictionary } from "./dictionary"
import { readTerrainPalette, renderTopographicCanvas, type TerrainPeak } from "./terrain-field"

type TranslateFn = (
  key: TranslationKeyOf<PluginsDictionary>,
  params?: Record<string, string | number>
) => string

export interface SurveySectorLayout {
  readonly id: PluginCategory
  readonly code: string
  readonly label: string
  readonly x: number
  readonly y: number
  readonly radius: number
  readonly height: number
  readonly elevationMeters: number
  readonly count: number
}

export interface SurveyNodeLayout {
  readonly plugin: MarketplacePlugin
  readonly category: PluginCategory
  readonly x: number
  readonly y: number
  readonly rank: number
  readonly labelPlacement: "bottom" | "top"
  readonly installed: boolean
  readonly hasUpdate: boolean
  readonly isBundled: boolean
  readonly bundleIds: readonly string[]
}

export interface SurveyEdgeLayout {
  readonly id: string
  readonly fromId: string
  readonly toId: string
  readonly x1: number
  readonly y1: number
  readonly x2: number
  readonly y2: number
  readonly kind: "dependency" | "bundle"
  readonly bundleId?: string
}

export interface SurveyMapLayout {
  readonly width: number
  readonly height: number
  readonly sectors: readonly SurveySectorLayout[]
  readonly peaks: readonly TerrainPeak[]
  readonly nodes: readonly SurveyNodeLayout[]
  readonly edges: readonly SurveyEdgeLayout[]
}

const MAP_WIDTH = 1000
const MAP_HEIGHT = 680
const CANVAS_WIDTH = 750
const CANVAS_HEIGHT = 510
const CONTOUR_INTERVAL_M = 65
const DRAG_THRESHOLD_PX = 6
const MIN_SCALE = 0.72
const MAX_SCALE = 2.6
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5))

function hashString(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

function estimateLabelWidth(text: string): number {
  let width = 0
  for (let i = 0; i < text.length; i += 1) {
    width += text.charCodeAt(i) > 255 ? 11.2 : 6.8
  }
  return Math.min(138, width + 10)
}

function truncateLabel(name: string): string {
  return name.length > 11 ? `${name.slice(0, 10)}…` : name
}

function computeSectorCenters(count: number): readonly { x: number; y: number }[] {
  if (count <= 0) return []
  if (count === 1) return [{ x: 500, y: 345 }]
  if (count === 2) {
    return [
      { x: 310, y: 345 },
      { x: 690, y: 345 },
    ]
  }
  if (count === 3) {
    return [
      { x: 250, y: 245 },
      { x: 740, y: 235 },
      { x: 495, y: 465 },
    ]
  }
  if (count === 4) {
    return [
      { x: 265, y: 220 },
      { x: 735, y: 220 },
      { x: 265, y: 470 },
      { x: 735, y: 470 },
    ]
  }
  if (count === 5) {
    return [
      { x: 205, y: 215 },
      { x: 505, y: 205 },
      { x: 805, y: 225 },
      { x: 335, y: 475 },
      { x: 685, y: 480 },
    ]
  }
  const cols = 3
  const rows = Math.ceil(count / cols)
  const centers: { x: number; y: number }[] = []
  for (let i = 0; i < count; i += 1) {
    const col = i % cols
    const row = Math.floor(i / cols)
    const rowItems = row === rows - 1 ? count - row * cols : cols
    const padX = rowItems === 1 ? 500 : rowItems === 2 ? 320 : 185
    const stepX = rowItems <= 1 ? 0 : (MAP_WIDTH - padX * 2) / (rowItems - 1)
    const padY = rows <= 2 ? 215 : 118
    const stepY = rows <= 1 ? 0 : (MAP_HEIGHT - padY * 2) / (rows - 1)
    centers.push({
      x: padX + col * stepX,
      y: padY + row * stepY,
    })
  }
  return centers
}

function pluginWeight(
  plugin: MarketplacePlugin,
  installedIds: ReadonlySet<string>,
  updatableIds: ReadonlySet<string>
): number {
  return (
    (updatableIds.has(plugin.id) ? 300 : 0) +
    (installedIds.has(plugin.id) ? 160 : 0) +
    (plugin.trust === "verified" ? 80 : 0) +
    (plugin.icon ? 30 : 0) +
    plugin.versions.length * 6
  )
}

/**
 * Deterministic 2D topographic survey layout grouping plugins into anisotropic
 * elevation mountains, with elliptical collision relaxation to prevent label overlap.
 */
export function computeSurveyLayout(options: {
  readonly plugins: readonly MarketplacePlugin[]
  readonly categories: readonly MarketplaceCategory[]
  readonly bundles: readonly MarketplaceBundle[]
  readonly locale: PluginLocale
  readonly installedIds: ReadonlySet<string>
  readonly updatableIds: ReadonlySet<string>
}): SurveyMapLayout {
  const { plugins, categories, bundles, locale, installedIds, updatableIds } = options
  if (plugins.length === 0) {
    return {
      width: MAP_WIDTH,
      height: MAP_HEIGHT,
      sectors: [],
      peaks: [],
      nodes: [],
      edges: [],
    }
  }

  const bundlesByPlugin = new Map<string, string[]>()
  for (const bundle of bundles) {
    for (const pluginId of bundle.pluginIds) {
      const list = bundlesByPlugin.get(pluginId)
      if (list) list.push(bundle.id)
      else bundlesByPlugin.set(pluginId, [bundle.id])
    }
  }

  const grouped = new Map<PluginCategory, MarketplacePlugin[]>()
  for (const plugin of plugins) {
    const cat = pluginCategory(plugin, categories)
    const bucket = grouped.get(cat)
    if (bucket) bucket.push(plugin)
    else grouped.set(cat, [plugin])
  }

  const sectorEntries = [...grouped.entries()].sort((a, b) => b[1].length - a[1].length)
  const maxCount = Math.max(1, ...sectorEntries.map(([, items]) => items.length))
  const centers = computeSectorCenters(sectorEntries.length)

  const sectors: SurveySectorLayout[] = []
  const peaks: TerrainPeak[] = []

  interface MutableNode {
    plugin: MarketplacePlugin
    category: PluginCategory
    sectorX: number
    sectorY: number
    x: number
    y: number
    rank: number
    labelWidth: number
    labelPlacement: "bottom" | "top"
    installed: boolean
    hasUpdate: boolean
    isBundled: boolean
    bundleIds: readonly string[]
  }
  const mutableNodes: MutableNode[] = []

  sectorEntries.forEach(([categoryId, rawPlugins], sectorIdx) => {
    const center = centers[sectorIdx] ?? { x: MAP_WIDTH / 2, y: MAP_HEIGHT / 2 }
    const count = rawPlugins.length
    const seed = hashString(categoryId)
    const height = 0.55 + 0.92 * Math.sqrt(count / maxCount)
    const radius = Math.min(155, 68 + Math.sqrt(count) * 32)
    const elevationMeters = Math.round(360 + height * 460 + (seed % 58))
    const angle = (((seed % 180) - 90) * Math.PI) / 180
    const spreadMajor = 95 + Math.sqrt(count) * 28
    const spreadMinor = spreadMajor * (0.62 + ((seed >> 8) % 22) / 100)
    const spurAngle = angle + (seed % 2 === 0 ? 1.15 : -1.15)
    const spurDist = spreadMinor * 0.88

    sectors.push({
      id: categoryId,
      code: `SEC-${String(sectorIdx + 1).padStart(2, "0")}`,
      label: resolveCategoryLabel(categoryId, locale, categories),
      x: Math.round(center.x * 10) / 10,
      y: Math.round(center.y * 10) / 10,
      radius: Math.round(radius * 10) / 10,
      height: Math.round(height * 100) / 100,
      elevationMeters,
      count,
    })

    peaks.push({
      id: categoryId,
      x: center.x,
      y: center.y,
      elevationMeters,
      spreadMajor,
      spreadMinor,
      angle,
      spurX: center.x + Math.cos(spurAngle) * spurDist,
      spurY: center.y + Math.sin(spurAngle) * spurDist,
    })

    const sorted = [...rawPlugins].sort(
      (a, b) =>
        pluginWeight(b, installedIds, updatableIds) - pluginWeight(a, installedIds, updatableIds) ||
        a.id.localeCompare(b.id)
    )

    sorted.forEach((plugin, rank) => {
      const r = count === 1 ? 0 : 40 * Math.sqrt(rank + 0.55)
      const a =
        rank * GOLDEN_ANGLE + sectorIdx * 1.7 + ((hashString(plugin.id) % 30) * Math.PI) / 180
      const bundleIds = bundlesByPlugin.get(plugin.id) ?? []
      mutableNodes.push({
        plugin,
        category: categoryId,
        sectorX: center.x,
        sectorY: center.y,
        x: center.x + Math.cos(a) * r * 1.18,
        y: center.y + Math.sin(a) * r * 0.88,
        rank,
        labelWidth: estimateLabelWidth(truncateLabel(plugin.name)),
        labelPlacement: "bottom",
        installed: installedIds.has(plugin.id),
        hasUpdate: updatableIds.has(plugin.id),
        isBundled: bundleIds.length > 0,
        bundleIds,
      })
    })
  })

  // Elliptical collision relaxation so wide CJK labels never overlap.
  for (let iter = 0; iter < 28; iter += 1) {
    for (let i = 0; i < mutableNodes.length; i += 1) {
      const a = mutableNodes[i]!
      for (let j = i + 1; j < mutableNodes.length; j += 1) {
        const b = mutableNodes[j]!
        const dx = b.x - a.x
        const dy = b.y - a.y
        const minDx = Math.max(82, (a.labelWidth + b.labelWidth) * 0.52)
        const minDy = 42
        const nx = dx / minDx
        const ny = dy / minDy
        const dist = Math.hypot(nx, ny)
        if (dist < 1) {
          const push = (1 - dist) * 0.52
          const ux = dist < 1e-4 ? Math.cos(i * 1.9 + j) : nx / dist
          const uy = dist < 1e-4 ? Math.sin(i * 1.9 + j) : ny / dist
          const shiftX = ux * minDx * push * 0.45
          const shiftY = uy * minDy * push * 0.55
          a.x -= shiftX
          a.y -= shiftY
          b.x += shiftX
          b.y += shiftY
        }
      }
    }
    for (const node of mutableNodes) {
      node.x += (node.sectorX - node.x) * 0.04
      node.y += (node.sectorY - node.y) * 0.04
      node.x = Math.max(76, Math.min(MAP_WIDTH - 76, node.x))
      node.y = Math.max(72, Math.min(MAP_HEIGHT - 54, node.y))
    }
  }

  for (let i = 0; i < mutableNodes.length; i += 1) {
    const a = mutableNodes[i]!
    const hasCrowdingBelow = mutableNodes.some(
      (b, j) => j !== i && Math.abs(b.x - a.x) < 70 && b.y > a.y && b.y - a.y < 46
    )
    const hasCrowdingAbove = mutableNodes.some(
      (b, j) => j !== i && Math.abs(b.x - a.x) < 70 && a.y > b.y && a.y - b.y < 46
    )
    if (hasCrowdingBelow && !hasCrowdingAbove) {
      a.labelPlacement = "top"
    }
  }

  const nodes: SurveyNodeLayout[] = mutableNodes.map((n) => ({
    plugin: n.plugin,
    category: n.category,
    x: Math.round(n.x * 10) / 10,
    y: Math.round(n.y * 10) / 10,
    rank: n.rank,
    labelPlacement: n.labelPlacement,
    installed: n.installed,
    hasUpdate: n.hasUpdate,
    isBundled: n.isBundled,
    bundleIds: n.bundleIds,
  }))

  const nodeById = new Map(nodes.map((node) => [node.plugin.id, node]))

  const edges: SurveyEdgeLayout[] = []
  const seenDepEdges = new Set<string>()
  for (const node of nodes) {
    const latest = node.plugin.versions[0]
    const requires = latest?.requires
    if (!requires) continue
    for (const depId of Object.keys(requires)) {
      const target = nodeById.get(depId)
      if (!target || target.plugin.id === node.plugin.id) continue
      const key = `${node.plugin.id}->${target.plugin.id}`
      if (seenDepEdges.has(key)) continue
      seenDepEdges.add(key)
      edges.push({
        id: `dep:${key}`,
        fromId: node.plugin.id,
        toId: target.plugin.id,
        x1: node.x,
        y1: node.y,
        x2: target.x,
        y2: target.y,
        kind: "dependency",
      })
    }
  }

  for (const bundle of bundles) {
    const members = bundle.pluginIds
      .map((id) => nodeById.get(id))
      .filter((n): n is SurveyNodeLayout => n !== undefined)
    for (let i = 0; i < members.length - 1; i += 1) {
      const a = members[i]!
      const b = members[i + 1]!
      edges.push({
        id: `bundle:${bundle.id}:${a.plugin.id}:${b.plugin.id}`,
        fromId: a.plugin.id,
        toId: b.plugin.id,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        kind: "bundle",
        bundleId: bundle.id,
      })
    }
  }

  return {
    width: MAP_WIDTH,
    height: MAP_HEIGHT,
    sectors,
    peaks,
    nodes,
    edges,
  }
}

function curvedEdgePath(edge: SurveyEdgeLayout): string {
  const mx = (edge.x1 + edge.x2) / 2
  const my = (edge.y1 + edge.y2) / 2
  const dx = edge.x2 - edge.x1
  const dy = edge.y2 - edge.y1
  const len = Math.hypot(dx, dy) || 1
  const bend = Math.min(48, len * 0.14)
  const cx = mx - (dy / len) * bend
  const cy = my + (dx / len) * bend
  return `M${edge.x1} ${edge.y1} Q${cx.toFixed(1)} ${cy.toFixed(1)} ${edge.x2} ${edge.y2}`
}

export interface PluginSurveyMapProps {
  readonly plugins: readonly MarketplacePlugin[]
  readonly categories: readonly MarketplaceCategory[]
  readonly bundles: readonly MarketplaceBundle[]
  readonly locale: PluginLocale
  readonly installedIds: ReadonlySet<string>
  readonly updatableIds: ReadonlySet<string>
  readonly hoveredPluginId: string | null
  readonly selectedPluginId: string | null
  readonly activeBundleId?: string | null
  readonly fullscreen?: boolean
  readonly t: TranslateFn
  readonly onHoverPlugin: (id: string | null) => void
  readonly onSelectPlugin: (id: string | null) => void
  readonly onOpenPluginDetail?: (id: string) => void
  readonly onCloseFullscreen?: () => void
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

export function PluginSurveyMap(props: PluginSurveyMapProps) {
  const {
    plugins,
    categories,
    bundles,
    locale,
    installedIds,
    updatableIds,
    hoveredPluginId,
    selectedPluginId,
    activeBundleId = null,
    fullscreen = false,
    t,
    onHoverPlugin,
    onSelectPlugin,
    onOpenPluginDetail,
    onCloseFullscreen,
  } = props

  const performHaptic = useHaptics()
  const containerRef = useRef<HTMLDivElement>(null)
  const terrainCanvasRef = useRef<HTMLCanvasElement>(null)
  const [transform, setTransform] = useState({ x: 0, y: 0, scale: 1 })
  const [showBundleLinks, setShowBundleLinks] = useState(true)
  const [showDepLinks, setShowDepLinks] = useState(true)
  const [dragging, setDragging] = useState(false)
  const [themeRevision, setThemeRevision] = useState(0)

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map())
  const dragOriginRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    originX: number
    originY: number
    captured: boolean
  } | null>(null)
  const pinchRef = useRef<{
    distance: number
    scale: number
    midX: number
    midY: number
    originX: number
    originY: number
  } | null>(null)

  const layout = useMemo(
    () =>
      computeSurveyLayout({
        plugins,
        categories,
        bundles,
        locale,
        installedIds,
        updatableIds,
      }),
    [plugins, categories, bundles, locale, installedIds, updatableIds]
  )

  // Repaint topographic canvas automatically when light/dark mode or community theme changes.
  useEffect(() => {
    if (typeof document === "undefined" || typeof MutationObserver === "undefined") return
    const target = document.documentElement
    const observer = new MutationObserver(() => {
      setThemeRevision((rev) => rev + 1)
    })
    observer.observe(target, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme", "data-shell-card-style"],
    })
    return () => observer.disconnect()
  }, [])

  // Render exact physical topographic field, hillshade & uniform-interval contours on Canvas 2D.
  useEffect(() => {
    const canvas = terrainCanvasRef.current
    if (!canvas || layout.peaks.length === 0) return
    const ctx = canvas.getContext?.("2d")
    if (!ctx) return
    const palette = readTerrainPalette(containerRef.current)
    renderTopographicCanvas(ctx, {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      worldWidth: layout.width,
      worldHeight: layout.height,
      peaks: layout.peaks,
      palette,
      contourInterval: CONTOUR_INTERVAL_M,
    })
  }, [layout.peaks, layout.width, layout.height, themeRevision])

  const clearPointers = useCallback(() => {
    pointersRef.current.clear()
    dragOriginRef.current = null
    pinchRef.current = null
    setDragging(false)
  }, [])

  useBackHandler(
    useCallback(() => {
      clearPointers()
      onCloseFullscreen?.()
    }, [clearPointers, onCloseFullscreen]),
    fullscreen && Boolean(onCloseFullscreen)
  )

  useEffect(() => {
    return () => {
      clearPointers()
    }
  }, [clearPointers])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    const onWheel = (event: WheelEvent) => {
      event.preventDefault()
      const factor = event.deltaY < 0 ? 1.12 : 0.89
      setTransform((prev) => ({
        ...prev,
        scale: clamp(prev.scale * factor, MIN_SCALE, MAX_SCALE),
      }))
    }

    const onTouchMove = (event: TouchEvent) => {
      if (event.touches.length > 1) {
        event.preventDefault()
      }
    }

    el.addEventListener("wheel", onWheel, { passive: false })
    el.addEventListener("touchmove", onTouchMove, { passive: false })
    return () => {
      el.removeEventListener("wheel", onWheel)
      el.removeEventListener("touchmove", onTouchMove)
    }
  }, [])

  const activeNode = useMemo(() => {
    const focusId = hoveredPluginId ?? selectedPluginId
    if (!focusId) return undefined
    return layout.nodes.find((n) => n.plugin.id === focusId)
  }, [hoveredPluginId, selectedPluginId, layout.nodes])

  const connectedIds = useMemo(() => {
    const focusId = hoveredPluginId ?? selectedPluginId
    const ids = new Set<string>()
    if (!focusId) return ids
    ids.add(focusId)
    for (const edge of layout.edges) {
      if (edge.kind === "dependency" && !showDepLinks) continue
      if (edge.kind === "bundle" && !showBundleLinks) continue
      if (edge.fromId === focusId) ids.add(edge.toId)
      if (edge.toId === focusId) ids.add(edge.fromId)
    }
    return ids
  }, [hoveredPluginId, selectedPluginId, layout.edges, showDepLinks, showBundleLinks])

  const resetView = useCallback(() => {
    setTransform({ x: 0, y: 0, scale: 1 })
  }, [])

  const zoomBy = useCallback((factor: number) => {
    setTransform((prev) => ({
      ...prev,
      scale: clamp(prev.scale * factor, MIN_SCALE, MAX_SCALE),
    }))
  }, [])

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.pointerType === "mouse") return
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })

    if (pointersRef.current.size === 1) {
      dragOriginRef.current = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originX: transform.x,
        originY: transform.y,
        captured: false,
      }
      pinchRef.current = null
    } else if (pointersRef.current.size === 2) {
      const [p1, p2] = [...pointersRef.current.values()]
      if (p1 && p2) {
        const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1
        pinchRef.current = {
          distance: dist,
          scale: transform.scale,
          midX: (p1.x + p2.x) / 2,
          midY: (p1.y + p2.y) / 2,
          originX: transform.x,
          originY: transform.y,
        }
        dragOriginRef.current = null
        try {
          event.currentTarget.setPointerCapture(event.pointerId)
        } catch {
          // Ignore capture errors on synthetic test environments.
        }
      }
    }
  }

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(event.pointerId)) return
    pointersRef.current.set(event.pointerId, { x: event.clientX, y: event.clientY })

    if (pointersRef.current.size === 2 && pinchRef.current) {
      const [p1, p2] = [...pointersRef.current.values()]
      if (!p1 || !p2) return
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y) || 1
      const nextScale = clamp(
        pinchRef.current.scale * (dist / pinchRef.current.distance),
        MIN_SCALE,
        MAX_SCALE
      )
      const midX = (p1.x + p2.x) / 2
      const midY = (p1.y + p2.y) / 2
      setTransform({
        scale: nextScale,
        x: pinchRef.current.originX + (midX - pinchRef.current.midX),
        y: pinchRef.current.originY + (midY - pinchRef.current.midY),
      })
      return
    }

    const drag = dragOriginRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY

    if (!drag.captured) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD_PX) return
      drag.captured = true
      setDragging(true)
      try {
        event.currentTarget.setPointerCapture(event.pointerId)
      } catch {
        // Ignore capture errors on synthetic test environments.
      }
    }

    setTransform((prev) => ({
      ...prev,
      x: clamp(drag.originX + dx, -360, 360),
      y: clamp(drag.originY + dy, -260, 260),
    }))
  }

  const handlePointerEnd = (event: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(event.pointerId)
    if (dragOriginRef.current?.pointerId === event.pointerId) {
      dragOriginRef.current = null
      setDragging(false)
    }
    if (pointersRef.current.size < 2) {
      pinchRef.current = null
    }
  }

  const hasDepEdges = layout.edges.some((e) => e.kind === "dependency")
  const hasBundleEdges = layout.edges.some((e) => e.kind === "bundle")

  const sectorHeaderY = useMemo(() => {
    const map = new Map<PluginCategory, number>()
    for (const sector of layout.sectors) {
      let topY = sector.y - 44
      for (const node of layout.nodes) {
        if (node.category === sector.id) {
          topY = Math.min(topY, node.y - 26)
        }
      }
      map.set(sector.id, Math.max(36, topY - 12))
    }
    return map
  }, [layout.nodes, layout.sectors])

  const canvasBody = (
    <div
      ref={containerRef}
      data-plugin-survey-map=""
      className={cn(
        "relative flex flex-col overflow-hidden bg-card select-none",
        fullscreen
          ? "h-full w-full"
          : "h-full min-h-[480px] w-full rounded-2xl border border-border/60"
      )}
      style={{
        touchAction: "none",
        cursor: dragging ? "grabbing" : "grab",
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      onLostPointerCapture={clearPointers}
    >
      {/* Top-left floating HUD */}
      <div
        className="pointer-events-none absolute top-3 left-3 z-10 flex flex-wrap items-center gap-1.5"
        style={
          fullscreen
            ? { top: "calc(var(--safe-area-inset-top, env(safe-area-inset-top, 0px)) + 0.75rem)" }
            : undefined
        }
      >
        <div className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full bg-card/85 px-3 py-1.5 text-xs font-medium text-foreground shadow-sm backdrop-blur-md">
          <Compass className="size-3.5 text-primary" />
          <span>{t("marketMapNodesCount", { count: layout.nodes.length })}</span>
        </div>
        {hasDepEdges && (
          <button
            type="button"
            onClick={() => {
              performHaptic(showDepLinks ? "toggleOff" : "toggleOn")
              setShowDepLinks((prev) => !prev)
            }}
            className={cn(
              "pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-medium shadow-sm backdrop-blur-md transition-colors",
              showDepLinks
                ? "bg-primary/14 text-primary"
                : "bg-card/85 text-muted-foreground hover:text-foreground"
            )}
          >
            <GitBranch className="size-3" />
            {t("marketMapDepsLabel")}
          </button>
        )}
        {hasBundleEdges && (
          <button
            type="button"
            onClick={() => {
              performHaptic(showBundleLinks ? "toggleOff" : "toggleOn")
              setShowBundleLinks((prev) => !prev)
            }}
            className={cn(
              "pointer-events-auto inline-flex cursor-pointer items-center gap-1 rounded-full px-2.5 py-1.5 text-[11px] font-medium shadow-sm backdrop-blur-md transition-colors",
              showBundleLinks
                ? "bg-primary/14 text-primary"
                : "bg-card/85 text-muted-foreground hover:text-foreground"
            )}
          >
            <Layers className="size-3" />
            {t("marketMapBundlesLabel")}
          </button>
        )}
      </div>

      {/* Top-right cartographic contour interval badge (or close button in fullscreen) */}
      <div
        className="absolute top-3 right-3 z-10 flex items-center gap-1.5"
        style={
          fullscreen
            ? { top: "calc(var(--safe-area-inset-top, env(safe-area-inset-top, 0px)) + 0.75rem)" }
            : undefined
        }
      >
        <div className="pointer-events-none hidden rounded-full bg-card/80 px-2.5 py-1 font-mono text-[10px] text-muted-foreground shadow-sm backdrop-blur-md sm:block">
          Δh {CONTOUR_INTERVAL_M}m
        </div>
        {fullscreen && onCloseFullscreen && (
          <Button
            type="button"
            variant="secondary"
            size="icon-sm"
            onClick={onCloseFullscreen}
            aria-label={t("marketMapClose")}
            className="rounded-full bg-card/85 shadow-sm backdrop-blur-md"
          >
            <X className="size-4" />
          </Button>
        )}
      </div>

      {/* Main synchronized topographic Canvas + vector SVG viewport */}
      {layout.nodes.length === 0 ? (
        <div className="flex flex-1 items-center justify-center p-6 text-xs text-muted-foreground">
          {t("marketMapEmpty")}
        </div>
      ) : (
        <div className="relative flex flex-1 items-center justify-center overflow-hidden">
          <div
            className="relative h-full w-full"
            style={{
              aspectRatio: `${layout.width} / ${layout.height}`,
              transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`,
              transformOrigin: "center center",
            }}
          >
            {/* Pixel-exact topographic terrain canvas (hillshade + hypsometric tint + uniform contours) */}
            <canvas
              ref={terrainCanvasRef}
              width={CANVAS_WIDTH}
              height={CANVAS_HEIGHT}
              data-survey-terrain-canvas=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full object-cover"
            />

            {/* Crisp vector overlay: graticule, summit elevation labels, curved edges, and pins */}
            <svg
              viewBox={`0 0 ${layout.width} ${layout.height}`}
              preserveAspectRatio="xMidYMid slice"
              className="relative z-[1] h-full w-full"
              role="img"
              aria-label={t("marketMapToggle")}
              onClick={(event) => {
                if (event.target === event.currentTarget) {
                  onSelectPlugin(null)
                }
              }}
            >
              <defs>
                <radialGradient id="orahako-focus-heat" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="var(--primary, currentColor)" stopOpacity="0.26" />
                  <stop offset="100%" stopColor="var(--primary, currentColor)" stopOpacity="0" />
                </radialGradient>
              </defs>

              {/* Subtle cartographic crosshair ticks */}
              <g pointerEvents="none" opacity="0.28">
                {[200, 400, 600, 800].map((gx) =>
                  [170, 340, 510].map((gy) => (
                    <path
                      key={`${gx}-${gy}`}
                      d={`M${gx - 4} ${gy} L${gx + 4} ${gy} M${gx} ${gy - 4} L${gx} ${gy + 4}`}
                      stroke="var(--muted-foreground, currentColor)"
                      strokeWidth="0.8"
                    />
                  ))
                )}
              </g>

              {/* Active node focus thermal halo */}
              {activeNode && (
                <circle
                  cx={activeNode.x}
                  cy={activeNode.y}
                  r={88}
                  fill="url(#orahako-focus-heat)"
                  pointerEvents="none"
                />
              )}

              {/* Sector summit elevation markers */}
              {layout.sectors.map((sector) => {
                const headerY = sectorHeaderY.get(sector.id) ?? sector.y - 60
                return (
                  <g key={sector.id} data-survey-sector={sector.id} pointerEvents="none">
                    <path
                      d={`M${sector.x - 5} ${sector.y} L${sector.x + 5} ${sector.y} M${sector.x} ${sector.y - 5} L${sector.x} ${sector.y + 5}`}
                      stroke="var(--primary, currentColor)"
                      strokeWidth="0.95"
                      strokeOpacity="0.45"
                    />
                    <text
                      x={sector.x}
                      y={headerY}
                      textAnchor="middle"
                      fill="var(--foreground, currentColor)"
                      fillOpacity="0.78"
                      fontSize="11"
                      fontWeight="600"
                      fontFamily="var(--font-mono, ui-monospace, monospace)"
                      letterSpacing="0.06em"
                      stroke="var(--card, var(--background, transparent))"
                      strokeWidth="4.5"
                      strokeLinejoin="round"
                      paintOrder="stroke"
                    >
                      ▲ {sector.elevationMeters}m · {sector.label} ({sector.count})
                    </text>
                  </g>
                )
              })}

              {/* Curved dependency & bundle constellation arcs */}
              {layout.edges.map((edge) => {
                if (edge.kind === "dependency" && !showDepLinks) return null
                if (edge.kind === "bundle" && !showBundleLinks) return null
                const isHighlighted =
                  (activeBundleId !== null && edge.bundleId === activeBundleId) ||
                  (connectedIds.size > 0 &&
                    connectedIds.has(edge.fromId) &&
                    connectedIds.has(edge.toId))
                return (
                  <path
                    key={edge.id}
                    d={curvedEdgePath(edge)}
                    fill="none"
                    stroke="var(--primary, currentColor)"
                    strokeWidth={isHighlighted ? 2.1 : 1.15}
                    strokeDasharray={edge.kind === "bundle" ? "5 4" : undefined}
                    strokeOpacity={
                      isHighlighted
                        ? 0.92
                        : connectedIds.size > 0
                          ? 0.14
                          : edge.kind === "bundle"
                            ? 0.36
                            : 0.52
                    }
                  />
                )
              })}

              {/* Plugin survey pins */}
              {layout.nodes.map((node) => {
                const isHovered = hoveredPluginId === node.plugin.id
                const isSelected = selectedPluginId === node.plugin.id
                const isBundleFocused =
                  activeBundleId !== null && node.bundleIds.includes(activeBundleId)
                const isFocus = isHovered || isSelected || isBundleFocused
                const isDimmed =
                  (connectedIds.size > 0 && !connectedIds.has(node.plugin.id)) ||
                  (activeBundleId !== null && !isBundleFocused)

                const pinRadius = isFocus ? 7.5 : node.installed ? 6 : 5
                const labelY = node.labelPlacement === "top" ? -(pinRadius + 8) : pinRadius + 14
                const shortName = truncateLabel(node.plugin.name)

                return (
                  <g
                    key={node.plugin.id}
                    data-survey-node={node.plugin.id}
                    transform={`translate(${node.x} ${node.y})`}
                    opacity={isDimmed ? 0.3 : 1}
                    style={{ cursor: "pointer" }}
                    onMouseEnter={() => onHoverPlugin(node.plugin.id)}
                    onMouseLeave={() => onHoverPlugin(null)}
                    onClick={(event) => {
                      event.stopPropagation()
                      if (selectedPluginId === node.plugin.id) {
                        onOpenPluginDetail?.(node.plugin.id)
                      } else {
                        onSelectPlugin(node.plugin.id)
                      }
                    }}
                  >
                    {isFocus && (
                      <circle
                        r={pinRadius + 8}
                        fill="var(--primary, currentColor)"
                        fillOpacity="0.2"
                        stroke="var(--primary, currentColor)"
                        strokeWidth="1.25"
                        strokeOpacity="0.7"
                      />
                    )}
                    <circle
                      r={pinRadius}
                      fill={
                        node.hasUpdate || isFocus
                          ? "var(--primary, currentColor)"
                          : node.installed
                            ? "var(--card, var(--background, #ffffff))"
                            : "var(--background, #000000)"
                      }
                      stroke="var(--primary, currentColor)"
                      strokeWidth={node.installed || isFocus ? 2.2 : 1.6}
                    />
                    {node.installed && !isFocus && !node.hasUpdate && (
                      <circle r={2.4} fill="var(--primary, currentColor)" />
                    )}
                    <text
                      y={labelY}
                      textAnchor="middle"
                      fill={
                        isFocus
                          ? "var(--foreground, currentColor)"
                          : "var(--muted-foreground, currentColor)"
                      }
                      fontSize={isFocus ? "11.5" : "10.5"}
                      fontWeight={isFocus ? "600" : "500"}
                      stroke="var(--card, var(--background, transparent))"
                      strokeWidth="4.5"
                      strokeLinejoin="round"
                      paintOrder="stroke"
                    >
                      {shortName}
                    </text>
                  </g>
                )
              })}
            </svg>
          </div>
        </div>
      )}

      {/* Bottom-left active node HUD readout */}
      {activeNode && (
        <div
          data-survey-readout={activeNode.plugin.id}
          className="absolute bottom-3 left-3 z-10 flex max-w-[260px] flex-col gap-1.5 rounded-2xl bg-card/88 p-3 shadow-sm backdrop-blur-md"
          style={
            fullscreen
              ? {
                  bottom:
                    "calc(var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)) + 0.75rem)",
                }
              : undefined
          }
        >
          <div className="flex items-center justify-between gap-2">
            <span className="truncate text-xs font-semibold text-foreground">
              {activeNode.plugin.name}
            </span>
            {activeNode.installed && (
              <Badge variant="secondary" className="h-4.5 shrink-0 px-1.5 text-[10px]">
                {t("installedBadge")}
              </Badge>
            )}
          </div>
          {activeNode.plugin.summary && (
            <p className="line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
              {activeNode.plugin.summary}
            </p>
          )}
          {onOpenPluginDetail && (
            <div className="pt-0.5">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="h-7 rounded-lg px-2.5 text-xs"
                onClick={() => onOpenPluginDetail(activeNode.plugin.id)}
              >
                {t("marketMapViewDetail")}
                <ArrowUpRight className="ml-1 size-3.5" />
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Bottom-right zoom controls */}
      <div
        className="absolute right-3 bottom-3 z-10 flex items-center gap-1 rounded-full bg-card/85 p-1 shadow-sm backdrop-blur-md"
        style={
          fullscreen
            ? {
                bottom:
                  "calc(var(--safe-area-inset-bottom, env(safe-area-inset-bottom, 0px)) + 0.75rem)",
              }
            : undefined
        }
      >
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="size-7 rounded-full"
          onClick={() => zoomBy(0.84)}
          aria-label={t("marketMapZoomOut")}
        >
          <Minus className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="size-7 rounded-full"
          onClick={() => zoomBy(1.18)}
          aria-label={t("marketMapZoomIn")}
        >
          <Plus className="size-3.5" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          className="size-7 rounded-full"
          onClick={resetView}
          aria-label={t("marketMapResetView")}
        >
          <RotateCcw className="size-3.5" />
        </Button>
      </div>
    </div>
  )

  if (fullscreen) {
    return (
      <div data-plugin-survey-fullscreen="" className="fixed inset-0 z-50 bg-background">
        {canvasBody}
      </div>
    )
  }

  return canvasBody
}
