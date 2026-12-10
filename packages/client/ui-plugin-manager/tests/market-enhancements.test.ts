import { afterEach, describe, expect, it, vi } from "vitest"
import type { MarketplaceBundle, MarketplacePlugin } from "@orahako/sdk"
import {
  clearReadmeCache,
  computeSurveyLayout,
  loadPluginReadme,
  resolvePluginCategories,
  resolvePluginReadmeSource,
  resolveSafeMarkdownUrl,
} from "../src/index"
import { sampleTerrainElevation } from "../src/terrain-field"

function makePlugin(overrides: Partial<MarketplacePlugin> & { id: string }): MarketplacePlugin {
  return {
    name: overrides.id,
    summary: `${overrides.id} summary`,
    author: "tester",
    trust: "verified",
    categories: ["campus"],
    versions: [
      {
        version: "1.0.0",
        apiVersion: 1,
        platforms: ["web", "android"],
        zipUrl: `https://cdn.example.com/${overrides.id}.zip`,
        sha256: "a".repeat(64),
        size: 128,
        publishedAt: "2026-12-01T00:00:00Z",
      },
    ],
    ...overrides,
  }
}

describe("2D survey layout", () => {
  it("groups plugins into deterministic category sectors and computes dependency + bundle edges", () => {
    const plugins: MarketplacePlugin[] = [
      makePlugin({
        id: "community.core",
        name: "Core Helper",
        categories: ["campus"],
      }),
      makePlugin({
        id: "community.widget",
        name: "Campus Widget",
        categories: ["campus"],
        versions: [
          {
            version: "1.0.0",
            apiVersion: 1,
            platforms: ["web", "android"],
            requires: { "community.core": "^1.0.0" },
            zipUrl: "https://cdn.example.com/widget.zip",
            sha256: "b".repeat(64),
            size: 256,
            publishedAt: "2026-12-02T00:00:00Z",
          },
        ],
      }),
      makePlugin({
        id: "community.theme.mint",
        name: "Mint Theme",
        categories: ["theme"],
      }),
    ]
    const bundles: MarketplaceBundle[] = [
      {
        id: "school-starter",
        name: "Starter Pack",
        schoolId: "ysu",
        pluginIds: ["community.core", "community.theme.mint"],
      },
    ]

    const categories = resolvePluginCategories()
    const first = computeSurveyLayout({
      plugins,
      categories,
      bundles,
      locale: "zh",
      installedIds: new Set(["community.core"]),
      updatableIds: new Set(["community.core"]),
    })
    const second = computeSurveyLayout({
      plugins,
      categories,
      bundles,
      locale: "zh",
      installedIds: new Set(["community.core"]),
      updatableIds: new Set(["community.core"]),
    })

    expect(first).toEqual(second)
    expect(first.sectors).toHaveLength(2)
    expect(first.peaks).toHaveLength(2)
    expect(first.nodes).toHaveLength(3)
    expect(first.edges.filter((edge) => edge.kind === "dependency")).toHaveLength(1)
    expect(first.edges.filter((edge) => edge.kind === "bundle")).toHaveLength(1)
    expect(first.nodes.find((node) => node.plugin.id === "community.core")?.hasUpdate).toBe(true)

    // Verify elliptical collision relaxation keeps sibling nodes well separated.
    const core = first.nodes.find((node) => node.plugin.id === "community.core")!
    const widget = first.nodes.find((node) => node.plugin.id === "community.widget")!
    expect(Math.hypot(core.x - widget.x, core.y - widget.y)).toBeGreaterThan(36)

    // Verify continuous topographic elevation peaks higher at mountain summits than distant valleys.
    const peak = first.peaks[0]!
    const summitElevation = sampleTerrainElevation(peak.x, peak.y, first.peaks)
    const valleyElevation = sampleTerrainElevation(20, 20, first.peaks)
    expect(summitElevation).toBeGreaterThan(valleyElevation + 100)
    expect(valleyElevation).toBeGreaterThan(0)
  })

  it("dynamically adapts peaks, mountain elevation, and bounds when plugins and categories are added or removed", () => {
    const categories = resolvePluginCategories([
      { id: "campus", labels: { zh: "校园生活", en: "Campus" } },
      { id: "appearance", labels: { zh: "外观", en: "Appearance" } },
      { id: "academic", labels: { zh: "教务", en: "Academic" } },
      { id: "toybox", labels: { zh: "玩具箱", en: "Toybox" } },
      { id: "tools", labels: { zh: "效率工具", en: "Tools" } },
      { id: "media", labels: { zh: "影音", en: "Media" } },
      { id: "data", labels: { zh: "数据", en: "Data" } },
      { id: "provider", labels: { zh: "数据源", en: "Provider" } },
    ])

    // 1) Minimal: 1 category, 1 plugin
    const minimal = computeSurveyLayout({
      plugins: [makePlugin({ id: "solo.one", name: "唯一插件", categories: ["campus"] })],
      categories,
      bundles: [],
      locale: "zh",
      installedIds: new Set(),
      updatableIds: new Set(),
    })
    expect(minimal.sectors).toHaveLength(1)
    expect(minimal.peaks).toHaveLength(1)
    expect(minimal.nodes).toHaveLength(1)

    // 2) Adding more plugins to a category grows its mountain spread & summit elevation
    const smallCampus = computeSurveyLayout({
      plugins: [
        makePlugin({ id: "campus.1", name: "校园一", categories: ["campus"] }),
        makePlugin({ id: "theme.1", name: "主题一", categories: ["appearance"] }),
        makePlugin({ id: "theme.2", name: "主题二", categories: ["appearance"] }),
        makePlugin({ id: "theme.3", name: "主题三", categories: ["appearance"] }),
      ],
      categories,
      bundles: [],
      locale: "zh",
      installedIds: new Set(),
      updatableIds: new Set(),
    })
    const largeCampus = computeSurveyLayout({
      plugins: [
        ...Array.from({ length: 10 }, (_, i) =>
          makePlugin({ id: `campus.${i + 1}`, name: `校园插件${i + 1}`, categories: ["campus"] })
        ),
        makePlugin({ id: "theme.1", name: "主题一", categories: ["appearance"] }),
        makePlugin({ id: "theme.2", name: "主题二", categories: ["appearance"] }),
        makePlugin({ id: "theme.3", name: "主题三", categories: ["appearance"] }),
      ],
      categories,
      bundles: [],
      locale: "zh",
      installedIds: new Set(),
      updatableIds: new Set(),
    })
    const smallPeak = smallCampus.peaks.find((p) => p.id === "campus")!
    const largePeak = largeCampus.peaks.find((p) => p.id === "campus")!
    expect(largePeak.spreadMajor).toBeGreaterThan(smallPeak.spreadMajor)
    expect(largePeak.elevationMeters).toBeGreaterThan(smallPeak.elevationMeters)
    expect(sampleTerrainElevation(largePeak.x, largePeak.y, largeCampus.peaks)).toBeGreaterThan(
      sampleTerrainElevation(smallPeak.x, smallPeak.y, smallCampus.peaks)
    )

    // 3) Scaled up: 8 categories, 48 plugins — all nodes stay within bounds and never collapse
    const catIds = [
      "campus",
      "appearance",
      "academic",
      "toybox",
      "tools",
      "media",
      "data",
      "provider",
    ]
    const manyPlugins: MarketplacePlugin[] = catIds.flatMap((cat) =>
      Array.from({ length: 6 }, (_, pi) =>
        makePlugin({
          id: `${cat}.p${pi + 1}`,
          name: `${cat}插件${pi + 1}`,
          categories: [cat],
        })
      )
    )
    const expanded = computeSurveyLayout({
      plugins: manyPlugins,
      categories,
      bundles: [],
      locale: "zh",
      installedIds: new Set(),
      updatableIds: new Set(),
    })
    expect(expanded.sectors).toHaveLength(8)
    expect(expanded.peaks).toHaveLength(8)
    expect(expanded.nodes).toHaveLength(48)
    for (const node of expanded.nodes) {
      expect(node.x).toBeGreaterThanOrEqual(70)
      expect(node.x).toBeLessThanOrEqual(expanded.width - 70)
      expect(node.y).toBeGreaterThanOrEqual(65)
      expect(node.y).toBeLessThanOrEqual(expanded.height - 50)
    }
    // Check no two nodes collapse onto the same point
    for (let i = 0; i < expanded.nodes.length; i += 1) {
      for (let j = i + 1; j < expanded.nodes.length; j += 1) {
        const a = expanded.nodes[i]!
        const b = expanded.nodes[j]!
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(14)
      }
    }
  })
})

describe("README resolution and loading", () => {
  afterEach(() => {
    clearReadmeCache()
  })

  it("resolves GitHub subdirectory tree URLs with jsDelivr first and raw fallback", () => {
    const source = resolvePluginReadmeSource({
      homepage: "https://github.com/alice/orahako-plugins/tree/main/plugins/theme-mint",
    })
    expect(source).toEqual({
      candidateUrls: [
        "https://cdn.jsdelivr.net/gh/alice/orahako-plugins@main/plugins/theme-mint/README.md",
        "https://raw.githubusercontent.com/alice/orahako-plugins/main/plugins/theme-mint/README.md",
      ],
      assetBaseUrl: "https://cdn.jsdelivr.net/gh/alice/orahako-plugins@main/plugins/theme-mint/",
      linkBaseUrl: "https://github.com/alice/orahako-plugins/blob/main/plugins/theme-mint/",
    })
  })

  it("prefers explicit readmeUrl over homepage and enforces safe protocols", () => {
    const source = resolvePluginReadmeSource({
      readmeUrl: "https://raw.githubusercontent.com/alice/demo/main/docs/README.md",
      homepage: "https://github.com/alice/other",
    })
    expect(source?.candidateUrls).toEqual([
      "https://cdn.jsdelivr.net/gh/alice/demo@main/docs/README.md",
      "https://raw.githubusercontent.com/alice/demo/main/docs/README.md",
    ])
    expect(resolveSafeMarkdownUrl("./preview.png", source!.assetBaseUrl, "image")).toBe(
      "https://cdn.jsdelivr.net/gh/alice/demo@main/docs/preview.png"
    )
    expect(
      resolveSafeMarkdownUrl("javascript:alert(1)", source!.linkBaseUrl, "link")
    ).toBeUndefined()
    expect(
      resolveSafeMarkdownUrl("data:image/svg+xml,<svg/>", source!.assetBaseUrl, "image")
    ).toBeUndefined()
  })

  it("falls back to raw GitHub URL when jsDelivr fails and caches the result in session", async () => {
    const fetchMock = vi.fn(async (url: string | URL | Request) => {
      const target = String(url)
      if (target.includes("cdn.jsdelivr.net")) {
        return new Response("not found", { status: 404 })
      }
      return new Response("# Hello Plugin\n\nWorks cleanly.", { status: 200 })
    })

    const first = await loadPluginReadme({
      homepage: "https://github.com/alice/orahako-plugins/tree/main/plugins/demo",
      fetchImpl: fetchMock as typeof fetch,
    })
    expect(first?.markdown).toContain("# Hello Plugin")
    expect(fetchMock).toHaveBeenCalledTimes(2)

    const second = await loadPluginReadme({
      homepage: "https://github.com/alice/orahako-plugins/tree/main/plugins/demo",
      fetchImpl: fetchMock as typeof fetch,
    })
    expect(second).toEqual(first)
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it("does not repopulate cache when clearReadmeCache runs while a fetch is in flight", async () => {
    let resolvePending: ((value: Response) => void) | undefined
    const pendingFetch = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolvePending = resolve
        })
    )
    const freshFetch = vi.fn(async () => new Response("# Fresh README", { status: 200 }))

    const stalePromise = loadPluginReadme({
      homepage: "https://github.com/alice/orahako-plugins/tree/main/plugins/race",
      fetchImpl: pendingFetch as typeof fetch,
    })

    // Plugin disposes & clears cache before the in-flight request resolves.
    clearReadmeCache()
    resolvePending?.(new Response("# Stale README", { status: 200 }))
    await stalePromise

    // Next load must NOT observe the stale cached value.
    const next = await loadPluginReadme({
      homepage: "https://github.com/alice/orahako-plugins/tree/main/plugins/race",
      fetchImpl: freshFetch as typeof fetch,
    })
    expect(next?.markdown).toBe("# Fresh README")
    expect(freshFetch).toHaveBeenCalledTimes(1)
  })
})
