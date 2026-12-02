import { act } from "react"
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { PullRefreshIndicatorConfig } from "@orahako/sdk"
import { PullRefreshSurface } from "../src/page-pull-refresh"

interface TouchLike {
  readonly clientX: number
  readonly clientY: number
}

interface TouchEventStub {
  readonly type: string
  readonly touches: readonly TouchLike[]
  readonly target: NodeStub | null
  preventDefault(): void
}

/** Minimal DOM node: only what React needs to mount and the gesture handlers touch. */
class NodeStub {
  readonly nodeType: number
  readonly nodeName: string
  readonly tagName?: string
  readonly childNodes: NodeStub[] = []
  parentNode: NodeStub | null = null
  ownerDocument: NodeStub | null = null
  readonly dataset: Record<string, string> = {}
  readonly cssProps = new Map<string, string>()
  readonly attributes = new Map<string, string>()
  readonly style = {
    top: "",
    opacity: "",
    transform: "",
    setProperty: (name: string, value: string): void => {
      this.cssProps.set(name, value)
    },
  }
  parentElement: NodeStub | null = null
  scrollTop = 0
  scrollHeight = 0
  clientHeight = 0
  overflowY = "visible"
  /** Simulates the page root sitting below the viewport top (chrome + outlet padding). */
  viewportTop = 48
  private readonly listeners = new Map<string, Set<(event: TouchEventStub) => void>>()
  private rawText = ""

  constructor(nodeType: number, nodeName: string) {
    this.nodeType = nodeType
    this.nodeName = nodeName
    if (nodeType === 1) this.tagName = nodeName
  }

  getBoundingClientRect(): { top: number } {
    return { top: this.viewportTop }
  }

  get firstChild(): NodeStub | null {
    return this.childNodes[0] ?? null
  }

  get nextSibling(): NodeStub | null {
    if (!this.parentNode) return null
    const index = this.parentNode.childNodes.indexOf(this)
    return this.parentNode.childNodes[index + 1] ?? null
  }

  appendChild(child: NodeStub): NodeStub {
    child.parentNode?.removeChild(child)
    child.parentNode = this
    this.childNodes.push(child)
    return child
  }

  insertBefore(child: NodeStub, before: NodeStub | null): NodeStub {
    if (!before) return this.appendChild(child)
    child.parentNode?.removeChild(child)
    child.parentNode = this
    const index = this.childNodes.indexOf(before)
    if (index >= 0) this.childNodes.splice(index, 0, child)
    else this.childNodes.push(child)
    return child
  }

  removeChild(child: NodeStub): NodeStub {
    const index = this.childNodes.indexOf(child)
    if (index >= 0) {
      this.childNodes.splice(index, 1)
      child.parentNode = null
    }
    return child
  }

  set textContent(value: string) {
    this.childNodes.length = 0
    this.rawText = value
  }

  get textContent(): string {
    if (this.nodeType === 3) return this.rawText
    return this.childNodes.map((child) => child.textContent).join("")
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value))
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name)
  }

  getAttribute(name: string): string | undefined {
    return this.attributes.get(name)
  }

  hasAttribute(name: string): boolean {
    return this.attributes.has(name)
  }

  addEventListener(type: string, listener: (event: TouchEventStub) => void): void {
    const set = this.listeners.get(type) ?? new Set()
    set.add(listener)
    this.listeners.set(type, set)
  }

  removeEventListener(type: string, listener: (event: TouchEventStub) => void): void {
    this.listeners.get(type)?.delete(listener)
  }

  dispatch(type: string, x: number, y: number): void {
    const event: TouchEventStub = {
      type,
      touches: [{ clientX: x, clientY: y }],
      target: this,
      preventDefault: vi.fn(),
    }
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event)
  }

  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0
  }

  find(predicate: (node: NodeStub) => boolean): NodeStub[] {
    const found: NodeStub[] = []
    const walk = (node: NodeStub): void => {
      if (predicate(node)) found.push(node)
      node.childNodes.forEach(walk)
    }
    walk(this)
    return found
  }
}

interface Mounted {
  readonly root: NodeStub
  readonly surface: NodeStub
  readonly anchor: NodeStub
  readonly bubble: NodeStub
  readonly performHaptic: ReturnType<typeof vi.fn>
}

const GLOBAL_KEYS = [
  "window",
  "document",
  "HTMLElement",
  "HTMLIFrameElement",
  "IS_REACT_ACT_ENVIRONMENT",
] as const

let restoreGlobals: () => void = () => {}
let unmount: (() => Promise<void>) | undefined
const windowEvents = new NodeStub(1, "WINDOW")
let win: {
  scrollY: number
  HTMLIFrameElement: new () => object
  getComputedStyle: (node: NodeStub) => { overflowY: string }
  addEventListener: NodeStub["addEventListener"]
  removeEventListener: NodeStub["removeEventListener"]
}

beforeEach(() => {
  const saved = new Map<string, unknown>()
  for (const key of GLOBAL_KEYS) saved.set(key, Reflect.get(globalThis, key))

  const doc = new NodeStub(9, "#document")
  const createElement = (tag: string): NodeStub => {
    const el = new NodeStub(1, tag.toUpperCase())
    el.ownerDocument = doc
    return el
  }
  Object.assign(doc, {
    createElement,
    createTextNode: (_text: string) => new NodeStub(3, "#text"),
    createComment: (_text: string) => new NodeStub(8, "#comment"),
    body: createElement("body"),
  })
  class FakeIFrame {}
  win = {
    scrollY: 0,
    HTMLIFrameElement: FakeIFrame,
    getComputedStyle: (node: NodeStub) => ({ overflowY: node.overflowY }),
    addEventListener: windowEvents.addEventListener.bind(windowEvents),
    removeEventListener: windowEvents.removeEventListener.bind(windowEvents),
  }
  Object.assign(globalThis, {
    window: win,
    document: doc,
    HTMLElement: NodeStub,
    HTMLIFrameElement: class {},
    IS_REACT_ACT_ENVIRONMENT: true,
  })
  restoreGlobals = () => {
    for (const key of GLOBAL_KEYS) Reflect.set(globalThis, key, saved.get(key))
  }
})

afterEach(async () => {
  await unmount?.()
  unmount = undefined
  restoreGlobals()
})

async function mount(
  refresh: {
    onRefresh: () => Promise<void>
    haptics?: boolean
  },
  indicator?: PullRefreshIndicatorConfig
): Promise<Mounted> {
  const performHaptic = vi.fn()
  const container = document.createElement("div") as unknown as NodeStub
  const reactRoot = createRoot(container as never)
  await act(async () => {
    reactRoot.render(
      <PullRefreshSurface refresh={refresh} performHaptic={performHaptic} indicator={indicator}>
        <div>CONTENT</div>
      </PullRefreshSurface>
    )
  })
  unmount = async () => {
    await act(async () => {
      reactRoot.unmount()
    })
  }
  const surface = container.find((node) => node.hasAttribute("data-ptr-root"))[0]
  const body = document.body as unknown as NodeStub
  const anchor = body.find((node) => node.hasAttribute("data-ptr-indicator"))[0]
  const bubble = anchor.find((node) => node.hasAttribute("data-ptr-bubble"))[0]
  if (!surface || !anchor || !bubble) throw new Error("surface or indicator not rendered")
  return { root: container, surface, anchor, bubble, performHaptic }
}

const touch =
  (surface: NodeStub, type: string, y: number, x = 100): (() => Promise<void>) =>
  async () => {
    await act(async () => {
      surface.dispatch(type, x, y)
    })
  }

describe("PullRefreshSurface", () => {
  it("arms at the threshold, holds refreshing for the minimum dwell, fires completion haptic, then resets", async () => {
    vi.useFakeTimers()
    try {
      const onRefresh = vi.fn(async () => {})
      const { surface, bubble, performHaptic } = await mount({ onRefresh })

      await touch(surface, "touchstart", 200)()
      await touch(surface, "touchmove", 230)()
      expect(surface.dataset.ptrState).toBe("pulling")
      expect(performHaptic).not.toHaveBeenCalled()

      await touch(surface, "touchmove", 260)()
      expect(surface.dataset.ptrState).toBe("armed")
      expect(performHaptic).toHaveBeenNthCalledWith(1, "gestureThresholdActivate")

      await touch(surface, "touchend", 260)()
      expect(onRefresh).toHaveBeenCalledTimes(1)
      // Even though `onRefresh` resolved immediately, the indicator stays visible
      // for the minimum dwell duration so the user perceives the refresh.
      expect(surface.dataset.ptrState).toBe("refreshing")
      expect(performHaptic).toHaveBeenCalledTimes(1)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(499)
      })
      expect(surface.dataset.ptrState).toBe("refreshing")
      expect(performHaptic).toHaveBeenCalledTimes(1)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1)
      })
      expect(performHaptic).toHaveBeenNthCalledWith(2, "gestureEnd")
      expect(bubble.style.transform).toContain("+ 0px +")
      expect(surface.dataset.ptrState).toBe("idle")
    } finally {
      vi.useRealTimers()
    }
  })

  it("does not add extra dwell time when refresh already exceeds the minimum duration", async () => {
    vi.useFakeTimers()
    try {
      const { promise, resolve } = Promise.withResolvers<void>()
      const onRefresh = vi.fn(() => promise)
      const { surface, performHaptic } = await mount({ onRefresh })

      await touch(surface, "touchstart", 200)()
      await touch(surface, "touchmove", 260)()
      await touch(surface, "touchend", 260)()
      expect(surface.dataset.ptrState).toBe("refreshing")

      await act(async () => {
        await vi.advanceTimersByTimeAsync(600)
      })
      expect(surface.dataset.ptrState).toBe("refreshing")

      await act(async () => {
        resolve()
        await Promise.resolve()
      })
      expect(surface.dataset.ptrState).toBe("idle")
      expect(performHaptic).toHaveBeenNthCalledWith(2, "gestureEnd")
    } finally {
      vi.useRealTimers()
    }
  })

  it("cancels the minimum dwell timer on unmount without firing gestureEnd", async () => {
    vi.useFakeTimers()
    try {
      const onRefresh = vi.fn(async () => {})
      const { surface, performHaptic } = await mount({ onRefresh })

      await touch(surface, "touchstart", 200)()
      await touch(surface, "touchmove", 260)()
      await touch(surface, "touchend", 260)()
      expect(surface.dataset.ptrState).toBe("refreshing")
      performHaptic.mockClear()

      await unmount?.()
      unmount = undefined
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_000)
      })
      expect(performHaptic).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it("retracts without refreshing when released below the threshold", async () => {
    const onRefresh = vi.fn(async () => {})
    const { surface, performHaptic } = await mount({ onRefresh })

    await touch(surface, "touchstart", 200)()
    await touch(surface, "touchmove", 230)()
    await touch(surface, "touchend", 230)()

    expect(onRefresh).not.toHaveBeenCalled()
    expect(surface.dataset.ptrState).toBe("idle")
    expect(performHaptic).not.toHaveBeenCalled()
  })

  it("fires the deactivate haptic when an armed pull is cancelled", async () => {
    const onRefresh = vi.fn(async () => {})
    const { surface, performHaptic } = await mount({ onRefresh })

    await touch(surface, "touchstart", 200)()
    await touch(surface, "touchmove", 260)()
    await touch(surface, "touchcancel", 260)()

    expect(onRefresh).not.toHaveBeenCalled()
    expect(surface.dataset.ptrState).toBe("idle")
    expect(performHaptic).toHaveBeenNthCalledWith(2, "gestureThresholdDeactivate")
  })

  it("skips haptics when disabled and still resets after a rejected refresh", async () => {
    vi.useFakeTimers()
    try {
      const onRefresh = vi.fn(async () => {
        throw new Error("offline")
      })
      const { surface, performHaptic } = await mount({ onRefresh, haptics: false })

      await touch(surface, "touchstart", 200)()
      await touch(surface, "touchmove", 260)()
      await touch(surface, "touchend", 260)()

      await act(async () => {
        await vi.advanceTimersByTimeAsync(500)
      })
      expect(surface.dataset.ptrState).toBe("idle")
      expect(onRefresh).toHaveBeenCalledTimes(1)
      expect(performHaptic).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it("ignores the gesture while a refresh is in flight", async () => {
    vi.useFakeTimers()
    try {
      const { promise, resolve } = Promise.withResolvers<void>()
      const onRefresh = vi.fn(() => promise)
      const { surface } = await mount({ onRefresh })

      await touch(surface, "touchstart", 200)()
      await touch(surface, "touchmove", 260)()
      await touch(surface, "touchend", 260)()
      expect(surface.dataset.ptrState).toBe("refreshing")

      await touch(surface, "touchstart", 200)()
      await touch(surface, "touchmove", 260)()
      await touch(surface, "touchend", 260)()
      expect(onRefresh).toHaveBeenCalledTimes(1)

      await act(async () => {
        resolve()
        await vi.advanceTimersByTimeAsync(500)
      })
      expect(surface.dataset.ptrState).toBe("idle")
    } finally {
      vi.useRealTimers()
    }
  })

  it("does not start when a scrollable ancestor is scrolled or the page is scrolled", async () => {
    vi.useFakeTimers()
    try {
      const onRefresh = vi.fn(async () => {})
      const { surface } = await mount({ onRefresh })

      await touch(surface, "touchstart", 200)()
      await touch(surface, "touchmove", 260)()
      await touch(surface, "touchend", 260)()
      expect(onRefresh).toHaveBeenCalledTimes(1)

      await act(async () => {
        await vi.advanceTimersByTimeAsync(500)
      })

      win.scrollY = 40
      await touch(surface, "touchstart", 200)()
      await touch(surface, "touchmove", 260)()
      expect(surface.dataset.ptrState).toBe("idle")
      expect(onRefresh).toHaveBeenCalledTimes(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it("portals the indicator to document.body so a transformed outlet cannot capture it", async () => {
    const { root, anchor } = await mount({ onRefresh: async () => {} })
    // A page transition's `transform` on the outlet makes it the containing block
    // for any fixed descendant; the bubble must live outside the page subtree.
    expect(anchor.parentNode).toBe(document.body)
    expect(root.find((node) => node.hasAttribute("data-ptr-indicator"))).toHaveLength(0)
  })

  it("anchors the indicator to the measured viewport top of the page root", async () => {
    const { surface, anchor } = await mount({ onRefresh: async () => {} })
    // 48px is the root's own offset (title bar + outlet padding). The fixed
    // anchor must adopt it, otherwise the bubble drops below the chrome edge.
    expect(anchor.style.top).toBe("48px")

    surface.viewportTop = 60
    await act(async () => {
      windowEvents.dispatch("resize", 0, 0)
    })
    expect(anchor.style.top).toBe("60px")
  })

  it("re-measures at gesture start so a page transition's translate is not baked in", async () => {
    const { surface, anchor } = await mount({ onRefresh: async () => {} })
    // Mounted mid-transition: the ancestor's translate3d(0, 0.5rem, 0) inflates
    // the measured top by 8px. ResizeObserver never fires for a transform.
    expect(anchor.style.top).toBe("48px")

    // The transition settles before the user touches the page.
    surface.viewportTop = 40
    await touch(surface, "touchstart", 200)()
    expect(anchor.style.top).toBe("40px")
  })

  it("removes its touch listeners on unmount", async () => {
    const { surface } = await mount({ onRefresh: async () => {} })
    expect(surface.listenerCount("touchstart")).toBe(1)
    await unmount?.()
    unmount = undefined
    expect(surface.listenerCount("touchstart")).toBe(0)
    expect(surface.listenerCount("touchmove")).toBe(0)
  })

  it("skips gestureEnd haptic when unmounted before an in-flight refresh settles", async () => {
    let finish!: () => void
    const { surface, performHaptic } = await mount({
      onRefresh: () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    })

    await touch(surface, "touchstart", 200)()
    await touch(surface, "touchmove", 260)()
    await touch(surface, "touchend", 260)()
    expect(performHaptic).toHaveBeenCalledWith("gestureThresholdActivate")
    performHaptic.mockClear()

    await unmount?.()
    unmount = undefined
    await act(async () => finish())
    expect(performHaptic).not.toHaveBeenCalled()
  })

  it("keeps the custom image indicator mounted during the retract transition and unmounts it on transitionend", async () => {
    const { surface, bubble } = await mount(
      { onRefresh: async () => {} },
      { mode: "custom", customSrc: "https://example.test/pull.webp" }
    )

    expect(bubble.find((node) => node.tagName === "IMG")).toHaveLength(0)
    expect(bubble.hasAttribute("data-ptr-active")).toBe(false)

    await touch(surface, "touchstart", 200)()
    await touch(surface, "touchmove", 230)()
    expect(bubble.find((node) => node.tagName === "IMG")).toHaveLength(1)
    expect(bubble.hasAttribute("data-ptr-active")).toBe(true)

    // Releasing below threshold starts the retract transition: image must stay
    // mounted while retracting instead of disappearing immediately.
    await touch(surface, "touchend", 230)()
    expect(surface.dataset.ptrState).toBe("idle")
    expect(bubble.find((node) => node.tagName === "IMG")).toHaveLength(1)
    expect(bubble.hasAttribute("data-ptr-active")).toBe(true)

    // Once the retract transition finishes, the animated image is unmounted.
    await act(async () => {
      bubble.dispatch("transitionend", 0, 0)
    })
    expect(bubble.find((node) => node.tagName === "IMG")).toHaveLength(0)
    expect(bubble.hasAttribute("data-ptr-active")).toBe(false)
  })
})
