import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react"
import type { ShellMobileBackSlotOwner, ShellMobileNavSlotOwner } from "@orahako/sdk"
import type { ArkNode, MaterialClient, MaterialOptions, MaterialViewOptions } from "./client"
export * from "./client"

interface ViewProps {
  client: MaterialClient
  options: MaterialViewOptions
  onChange: (value: number, key: string) => void
  fallback: ReactNode
  style?: CSSProperties
}

export function NativeMaterialView({ client, options, onChange, fallback, style }: ViewProps) {
  const [id, setId] = useState("")
  const [ready, setReady] = useState(false)
  const anchor = useRef<HTMLDivElement>(null)
  const callback = useRef(onChange)
  useLayoutEffect(() => {
    callback.current = onChange
  }, [onChange])
  const { value, tree, ...appearance } = options
  const spec = JSON.stringify(appearance)
  const latest = useRef({ value, tree })
  const view = useRef<ReturnType<MaterialClient["mount"]> | null>(null)
  useLayoutEffect(() => {
    latest.current = { value, tree }
  }, [value, tree])
  useEffect(() => {
    let alive = true
    setReady(false)
    setId("")
    const control = client.mount(
      { ...JSON.parse(spec), ...latest.current },
      setId,
      () => {
        if (alive) {
          clearTimeout(timeout)
          setReady(true)
        }
      },
      (value, key) => callback.current(value, key),
      () => {
        setReady(false)
        setId("")
      }
    )
    view.current = control
    const timeout = setTimeout(() => {
      control.close()
      setId("")
      setReady(false)
    }, 3500)
    return () => {
      alive = false
      clearTimeout(timeout)
      control.close()
      view.current = null
    }
  }, [client, spec])
  useEffect(() => {
    view.current?.setValue(value, tree)
  }, [value, tree])
  useLayoutEffect(() => {
    const el = anchor.current
    if (!el || !id || !ready) return
    let frame = 0
    const sync = () => {
      frame = 0
      const rect = el.getBoundingClientRect()
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
      view.current?.setVisible(hit === el)
    }
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(sync)
    }
    const mutations = new MutationObserver(schedule)
    mutations.observe(document.body, {
      attributes: true,
      attributeFilter: ["class", "style", "open", "inert", "data-state"],
      childList: true,
      subtree: true,
    })
    window.addEventListener("resize", schedule)
    sync()
    return () => {
      mutations.disconnect()
      window.removeEventListener("resize", schedule)
      cancelAnimationFrame(frame)
    }
  }, [id, ready])
  if (options.floating && options.kind === "tabs")
    return ready ? <div ref={anchor} style={style} aria-hidden="true" /> : fallback
  return (
    <>
      {!ready && fallback}
      {id && (
        <object
          key={id}
          type="orahakomaterial"
          id={id}
          aria-label={options.labels[0]}
          style={{
            display: "block",
            height: 44,
            width: "100%",
            ...style,
            ...(!ready ? { position: "absolute", opacity: 0.01, pointerEvents: "none" } : {}),
          }}
        />
      )}
    </>
  )
}

export function ArkUIView({
  client,
  tree,
  label,
  material,
  onEvent,
  ...props
}: {
  client: MaterialClient
  tree: ArkNode
  label: string
  material?: MaterialOptions
  onEvent: (key: string, value: number) => void
  fallback: ReactNode
  style?: CSSProperties
}) {
  return (
    <NativeMaterialView
      {...props}
      client={client}
      options={{ ...material, kind: "arkui", tree, value: 0, labels: [label] }}
      onChange={(value, key) => onEvent(key, value)}
    />
  )
}

function useIsMobileViewport(): boolean {
  const [mobile, setMobile] = useState(false)
  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)")
    const update = () => setMobile(media.matches)
    update()
    media.addEventListener("change", update)
    return () => media.removeEventListener("change", update)
  }, [])
  return mobile
}

export function createNativeMobileNav(client: MaterialClient) {
  return function NativeMobileNav({ tabs, activeIndex, fallback }: ShellMobileNavSlotOwner) {
    const mobile = useIsMobileViewport()
    if (!mobile || tabs.length === 0 || tabs.length > 8) return fallback
    return (
      <NativeMaterialView
        client={client}
        options={{
          kind: "tabs",
          labels: tabs.map((tab) => tab.label),
          value: activeIndex,
          floating: true,
        }}
        style={{
          gridColumn: "1 / -1",
          width: "calc(100% + 16px)",
          margin: "-8px -8px 0",
          height: 66,
        }}
        onChange={(index) => tabs[index]?.onNavigate()}
        fallback={fallback}
      />
    )
  }
}

export function createNativeMobileBack(client: MaterialClient) {
  return function NativeMobileBack({ visible, label, onBack, fallback }: ShellMobileBackSlotOwner) {
    const mobile = useIsMobileViewport()
    if (!mobile || !visible) return fallback
    return (
      <NativeMaterialView
        client={client}
        options={{ kind: "back", labels: [label], value: 0 }}
        style={{ position: "absolute", left: -4, width: 36, height: 36 }}
        onChange={() => onBack()}
        fallback={fallback}
      />
    )
  }
}
