import { act } from "react"
import { createRoot } from "react-dom/client"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { MarketplaceIndex, MarketplacePlugin, PluginMarketResult } from "@orahako/sdk"
import { DialogScopeProvider } from "@orahako/ui-primitives"
import { PluginDetailContent } from "../src/detail-page"
import { pluginsDictionary } from "../src/dictionary"
import { MarketSection } from "../src/market-section"
import { clearReadmeCache } from "../src/readme"

const translate = (key: string, params?: Record<string, string | number>): string => {
  const dict = pluginsDictionary.zh as Record<string, unknown>
  const value = dict[key]
  if (typeof value !== "string") return key
  if (!params) return value
  return value.replace(/\{(\w+)\}/g, (_, k: string) => String(params[k] ?? ""))
}

function makeSamplePlugin(
  overrides: Partial<MarketplacePlugin> & { id: string }
): MarketplacePlugin {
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
        size: 1024,
        publishedAt: "2026-12-01T00:00:00Z",
      },
    ],
    ...overrides,
  }
}

describe("MarketSection & PluginDetailContent component behavior", () => {
  afterEach(() => {
    clearReadmeCache()
    vi.unstubAllGlobals()
  })

  it("renders dual-pane survey map when container is wide and single-column when map is toggled off", () => {
    const plugins = [
      makeSamplePlugin({ id: "campus.bus", name: "校园班车", categories: ["campus"] }),
      makeSamplePlugin({ id: "theme.mint", name: "薄荷主题", categories: ["theme"] }),
    ]
    const market: PluginMarketResult = {
      stale: false,
      index: {
        schemaVersion: 1,
        updatedAt: "2026-12-10T00:00:00Z",
        plugins,
      } satisfies MarketplaceIndex,
    }

    vi.stubGlobal("window", {
      innerWidth: 1200,
      matchMedia: () => ({
        matches: false,
        addEventListener() {},
        removeEventListener() {},
      }),
    })

    const dualHtml = renderToStaticMarkup(
      <MarketSection
        mode="categories"
        showMarketMap={true}
        t={translate as never}
        locale="zh"
        market={market}
        marketOffline={false}
        marketError={undefined}
        compatiblePlugins={plugins}
        recommendedBundles={[]}
        installedRows={[]}
        appVersion="0.17.0"
        platform="web"
        nativeCapabilities={[]}
        busyId={null}
        installing={[]}
        locked={false}
        onInstallRelease={() => {}}
        onEnableBundle={() => {}}
        renderAppearanceAction={() => null}
      />
    )
    expect(dualHtml).toContain('data-market-layout="dual"')
    expect(dualHtml).toContain("data-market-map-toggle")
    expect(dualHtml).toContain("data-plugin-survey-map")
    expect(dualHtml).not.toContain("data-market-map-fullscreen-trigger")

    const singleHtml = renderToStaticMarkup(
      <MarketSection
        mode="categories"
        showMarketMap={false}
        t={translate as never}
        locale="zh"
        market={market}
        marketOffline={false}
        marketError={undefined}
        compatiblePlugins={plugins}
        recommendedBundles={[]}
        installedRows={[]}
        appVersion="0.17.0"
        platform="web"
        nativeCapabilities={[]}
        busyId={null}
        installing={[]}
        locked={false}
        onInstallRelease={() => {}}
        onEnableBundle={() => {}}
        renderAppearanceAction={() => null}
      />
    )
    expect(singleHtml).toContain('data-market-layout="single"')
    expect(singleHtml).not.toContain("data-plugin-survey-map")
  })

  it("switches to fullscreen map trigger when container width is below 860px (narrow desktop / external shell)", () => {
    const plugins = [
      makeSamplePlugin({ id: "campus.bus", name: "校园班车", categories: ["campus"] }),
    ]
    const market: PluginMarketResult = {
      stale: false,
      index: {
        schemaVersion: 1,
        updatedAt: "2026-12-10T00:00:00Z",
        plugins,
      } satisfies MarketplaceIndex,
    }

    // Medium viewport (800px): desktop isMobile=false, but container < 860px
    vi.stubGlobal("window", {
      innerWidth: 800,
      matchMedia: () => ({
        matches: false,
        addEventListener() {},
        removeEventListener() {},
      }),
    })

    const narrowHtml = renderToStaticMarkup(
      <MarketSection
        mode="categories"
        showMarketMap={true}
        t={translate as never}
        locale="zh"
        market={market}
        marketOffline={false}
        marketError={undefined}
        compatiblePlugins={plugins}
        recommendedBundles={[]}
        installedRows={[]}
        appVersion="0.17.0"
        platform="web"
        nativeCapabilities={[]}
        busyId={null}
        installing={[]}
        locked={false}
        onInstallRelease={() => {}}
        onEnableBundle={() => {}}
        renderAppearanceAction={() => null}
      />
    )
    expect(narrowHtml).toContain('data-market-layout="single"')
    expect(narrowHtml).toContain("data-market-map-fullscreen-trigger")
    expect(narrowHtml).not.toContain("data-market-map-toggle")
  })

  it("renders PluginDetailContent README safely, rewriting relative assets and stripping unsafe protocols", async () => {
    const plugin = makeSamplePlugin({
      id: "community.readme.demo",
      name: "Readme Demo",
      homepage: "https://github.com/alice/orahako-plugins/tree/main/plugins/demo",
    })
    const market: PluginMarketResult = {
      stale: false,
      index: {
        schemaVersion: 1,
        updatedAt: "2026-12-10T00:00:00Z",
        plugins: [plugin],
      } satisfies MarketplaceIndex,
    }

    const md = [
      "# Demo Heading",
      "",
      "[Safe Docs](./GUIDE.md)",
      "",
      "[Bad Link](javascript:alert(1))",
      "",
      "![Preview](./shot.png)",
      "",
      "![Bad Img](data:image/svg+xml,<svg/>)",
    ].join("\n")

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(md, { status: 200 }))
    )

    // Minimal DOM host to mount PluginDetailContent and wait for async README render
    const elements: Array<{ tag: string; attrs: Record<string, string>; text: string }> = []
    class SimpleNode {
      readonly nodeType: number
      readonly nodeName: string
      readonly tagName?: string
      readonly namespaceURI = "http://www.w3.org/1999/xhtml"
      readonly childNodes: SimpleNode[] = []
      parentNode: SimpleNode | null = null
      ownerDocument: SimpleNode | null = null
      activeElement: SimpleNode | null = null
      defaultView: unknown = undefined
      nodeValue?: string
      readonly style: Record<string, string> = {}
      readonly attributes = new Map<string, string>()

      constructor(nodeType: number, nodeName: string) {
        this.nodeType = nodeType
        this.nodeName = nodeName
        if (nodeType === 1) this.tagName = nodeName
      }
      get firstChild() {
        return this.childNodes[0] ?? null
      }
      appendChild(child: SimpleNode) {
        child.parentNode = this
        this.childNodes.push(child)
        return child
      }
      insertBefore(child: SimpleNode, before: SimpleNode | null) {
        child.parentNode = this
        const idx = before ? this.childNodes.indexOf(before) : -1
        if (idx >= 0) this.childNodes.splice(idx, 0, child)
        else this.childNodes.push(child)
        return child
      }
      removeChild(child: SimpleNode) {
        const idx = this.childNodes.indexOf(child)
        if (idx >= 0) this.childNodes.splice(idx, 1)
        child.parentNode = null
        return child
      }
      setAttribute(name: string, value: string) {
        this.attributes.set(name, String(value))
      }
      removeAttribute(name: string) {
        this.attributes.delete(name)
      }
      addEventListener() {}
      removeEventListener() {}
      get textContent(): string {
        if (this.nodeType === 3) return this.nodeValue ?? ""
        return this.childNodes.map((c) => c.textContent).join("")
      }
      set textContent(v: string) {
        this.childNodes.length = 0
        if (v) {
          const t = new SimpleNode(3, "#text")
          t.nodeValue = v
          this.appendChild(t)
        }
      }
      walk(fn: (node: SimpleNode) => void) {
        fn(this)
        for (const c of this.childNodes) c.walk(fn)
      }
    }

    const doc = new SimpleNode(9, "#document") as SimpleNode & {
      createElement: (tag: string) => SimpleNode
      createTextNode: (text: string) => SimpleNode
      createElementNS: (_ns: string, tag: string) => SimpleNode
      head: SimpleNode
      body: SimpleNode
    }
    doc.head = new SimpleNode(1, "HEAD")
    doc.body = new SimpleNode(1, "BODY")
    doc.createElement = (tag: string) => {
      const n = new SimpleNode(1, tag.toUpperCase())
      n.ownerDocument = doc
      return n
    }
    doc.createElementNS = (_ns: string, tag: string) => {
      const n = new SimpleNode(1, tag.toUpperCase())
      n.ownerDocument = doc
      return n
    }
    doc.createTextNode = (text: string) => {
      const n = new SimpleNode(3, "#text")
      n.nodeValue = text
      n.ownerDocument = doc
      return n
    }
    const container = doc.createElement("div")
    doc.body.appendChild(container)
    const win = {
      document: doc,
      innerWidth: 1200,
      Element: SimpleNode,
      HTMLElement: SimpleNode,
      HTMLIFrameElement: class {},
      matchMedia: () => ({
        matches: false,
        addEventListener() {},
        removeEventListener() {},
      }),
    }
    doc.defaultView = win
    vi.stubGlobal("Element", SimpleNode)
    vi.stubGlobal("HTMLElement", SimpleNode)
    vi.stubGlobal("HTMLIFrameElement", win.HTMLIFrameElement)
    vi.stubGlobal("document", doc)
    vi.stubGlobal("window", win)
    ;(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true

    const root = createRoot(container as unknown as Element)
    try {
      await act(async () => {
        root.render(
          <DialogScopeProvider container={container as never} scopedModal>
            <PluginDetailContent
              pluginId="community.readme.demo"
              market={market}
              marketUrl="https://market.example.com/plugins.json"
              t={translate as never}
              states={[]}
              packages={[]}
              installing={[]}
              busyId={null}
              appVersion="0.17.0"
              platform="web"
              nativeCapabilities={[]}
              loadErrors={new Map()}
              enablePlugin={async () => {}}
              disablePlugin={() => {}}
              isProtected={() => false}
              runAction={async (_id, task) => {
                await task()
              }}
              uninstallPlugin={async () => {}}
              installFromUrl={async () => {
                throw new Error("unused")
              }}
              openPluginDetail={() => {}}
              navigateBack={() => {}}
            />
          </DialogScopeProvider>
        )
      })

      await vi.waitFor(() => {
        let found = false
        container.walk((n) => {
          if (n.attributes.has("data-detail-readme")) found = true
        })
        expect(found).toBe(true)
      })

      container.walk((n) => {
        if (n.tagName === "A" || n.tagName === "IMG") {
          elements.push({
            tag: n.tagName,
            attrs: Object.fromEntries(n.attributes.entries()),
            text: n.textContent,
          })
        }
      })

      const links = elements.filter((e) => e.tag === "A")
      const imgs = elements.filter((e) => e.tag === "IMG")

      // Safe relative link rewritten to GitHub blob URL; javascript: link stripped to plain text
      expect(
        links.some(
          (a) =>
            a.attrs.href ===
            "https://github.com/alice/orahako-plugins/blob/main/plugins/demo/GUIDE.md"
        )
      ).toBe(true)
      expect(links.some((a) => (a.attrs.href ?? "").startsWith("javascript:"))).toBe(false)

      // Safe relative image rewritten to jsDelivr CDN; data: image dropped
      expect(imgs).toHaveLength(1)
      expect(imgs[0]?.attrs.src).toBe(
        "https://cdn.jsdelivr.net/gh/alice/orahako-plugins@main/plugins/demo/shot.png"
      )
    } finally {
      await act(async () => {
        root.unmount()
      })
    }
  })
})
