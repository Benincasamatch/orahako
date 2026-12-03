import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"
import { Tabs as TabsPrimitive } from "radix-ui"

import { useHaptics } from "./haptics"
import { cn } from "./utils"

function Tabs({
  className,
  orientation = "horizontal",
  swipeable = true,
  haptics = true,
  value,
  defaultValue,
  onValueChange,
  onTouchStart,
  onTouchMove,
  onTouchEnd,
  onTouchCancel,
  onClickCapture,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Root> & {
  /** Enable touch left/right swipe switching between horizontal tabs (default: true). */
  swipeable?: boolean
  haptics?: boolean
}) {
  const performHaptic = useHaptics()
  const isSwipeable = swipeable && orientation === "horizontal"
  const [uncontrolledValue, setUncontrolledValue] = React.useState(defaultValue ?? "")
  const currentValue = value !== undefined ? value : uncontrolledValue
  const rootRef = React.useRef<HTMLDivElement>(null)
  const activePanelRef = React.useRef<HTMLElement | null>(null)
  const gestureRef = React.useRef<SwipeGestureState | null>(null)
  const gestureTabsRef = React.useRef<{ values: string[]; activeIndex: number } | null>(null)
  const lastDragEndRef = React.useRef(0)
  const pendingSlideDirRef = React.useRef<-1 | 0 | 1>(0)

  const handleValueChange = React.useCallback(
    (next: string) => {
      if (haptics && next !== currentValue) {
        performHaptic("segmentTick")
      }
      if (value === undefined) {
        setUncontrolledValue(next)
      }
      onValueChange?.(next)
    },
    [currentValue, haptics, onValueChange, performHaptic, value]
  )

  const getActivePanel = React.useCallback((): HTMLElement | null => {
    const root = rootRef.current
    if (!root || typeof root.querySelector !== "function") return null
    return root.querySelector<HTMLElement>('[data-slot="tabs-content"][data-state="active"]')
  }, [])

  const getTabValues = React.useCallback((): string[] => {
    const root = rootRef.current
    if (!root || typeof root.querySelectorAll !== "function") return []
    const triggers = root.querySelectorAll<HTMLElement>(
      '[data-slot="tabs-trigger"]:not([disabled])'
    )
    const values: string[] = []
    triggers.forEach((trigger) => {
      const val = trigger.getAttribute("data-tab-value")
      if (val && trigger.closest('[data-slot="tabs"]') === root) {
        values.push(val)
      }
    })
    return values
  }, [])

  const settlePanel = React.useCallback((el: HTMLElement | null, animate: boolean) => {
    if (!el) return
    el.style.transition = animate
      ? "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms cubic-bezier(0.22, 1, 0.36, 1)"
      : "none"
    el.style.transform = "translate3d(0, 0, 0)"
    el.style.opacity = "1"
  }, [])

  React.useEffect(() => {
    const dir = pendingSlideDirRef.current
    pendingSlideDirRef.current = 0
    const el = getActivePanel()
    if (!el) return
    if (dir === 0) {
      settlePanel(el, false)
      return
    }
    el.style.transition = "none"
    el.style.transform = `translate3d(${dir * 28}px, 0, 0)`
    el.style.opacity = "0.75"
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        settlePanel(el, true)
      })
    })
    return () => {
      cancelAnimationFrame(raf1)
      if (raf2) cancelAnimationFrame(raf2)
    }
  }, [currentValue, getActivePanel, settlePanel])

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    onTouchStart?.(event)
    if (!isSwipeable) return
    const target = event.target instanceof Element ? event.target : null
    if (target?.closest('[role="tablist"]')) {
      gestureRef.current = null
      return
    }
    const values = getTabValues()
    if (values.length < 2) return
    const touch = event.touches[0]
    if (!touch) return
    activePanelRef.current = getActivePanel()
    gestureTabsRef.current = {
      values,
      activeIndex: values.indexOf(currentValue),
    }
    gestureRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      dx: 0,
      dragging: false,
      target: event.target,
    }
  }

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    onTouchMove?.(event)
    const g = gestureRef.current
    const el = activePanelRef.current
    if (!g || !el) return
    const touch = event.touches[0]
    if (!touch) return

    const dx = touch.clientX - g.startX
    const dy = touch.clientY - g.startY
    if (!g.dragging) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      if (Math.abs(dy) >= Math.abs(dx)) {
        gestureRef.current = null
        gestureTabsRef.current = null
        return
      }
      if (hasHorizontalScrollableAncestor(g.target, rootRef.current)) {
        gestureRef.current = null
        gestureTabsRef.current = null
        return
      }
      g.dragging = true
      el.style.transition = "none"
    }

    const cached = gestureTabsRef.current
    const values = cached ? cached.values : getTabValues()
    const activeIndex = cached ? cached.activeIndex : values.indexOf(currentValue)
    const atStart = activeIndex <= 0 && dx > 0
    const atEnd = activeIndex >= values.length - 1 && dx < 0
    const offset = atStart || atEnd ? dx * 0.25 : dx * 0.85
    g.dx = dx
    el.style.transform = `translate3d(${offset}px, 0, 0)`
  }

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    onTouchEnd?.(event)
    const g = gestureRef.current
    const el = activePanelRef.current
    const cached = gestureTabsRef.current
    gestureRef.current = null
    activePanelRef.current = null
    gestureTabsRef.current = null
    if (!g || !g.dragging) return
    lastDragEndRef.current = Date.now()

    const values = cached ? cached.values : getTabValues()
    const activeIndex = cached ? cached.activeIndex : values.indexOf(currentValue)
    const width = rootRef.current?.clientWidth ?? 360
    const dt = Math.max(Date.now() - g.startTime, 1)
    const velocity = g.dx / dt
    const shouldNext =
      activeIndex >= 0 &&
      activeIndex < values.length - 1 &&
      (g.dx < -width * 0.18 || velocity < -0.3)
    const shouldPrev = activeIndex > 0 && (g.dx > width * 0.18 || velocity > 0.3)

    if (shouldNext) {
      pendingSlideDirRef.current = 1
      handleValueChange(values[activeIndex + 1]!)
    } else if (shouldPrev) {
      pendingSlideDirRef.current = -1
      handleValueChange(values[activeIndex - 1]!)
    } else {
      settlePanel(el, true)
    }
  }

  const handleTouchCancel = (event: React.TouchEvent<HTMLDivElement>) => {
    onTouchCancel?.(event)
    const el = activePanelRef.current
    gestureRef.current = null
    activePanelRef.current = null
    settlePanel(el, true)
  }

  const handleClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    onClickCapture?.(event)
    if (Date.now() - lastDragEndRef.current < 240) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  return (
    <TabsPrimitive.Root
      ref={rootRef}
      data-slot="tabs"
      data-orientation={orientation}
      value={value}
      defaultValue={defaultValue}
      onValueChange={handleValueChange}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      onClickCapture={handleClickCapture}
      className={cn(
        "group/tabs flex gap-2 data-horizontal:flex-col",
        isSwipeable &&
          "-mx-1 touch-pan-y overflow-x-clip px-1 has-[[data-slot=tabs-content]]:min-h-[calc(100dvh-11rem)] md:min-h-0",
        className
      )}
      {...props}
    />
  )
}

const tabsListVariants = cva(
  "group/tabs-list inline-flex w-fit items-center justify-center rounded-xl p-1 text-muted-foreground group-data-horizontal/tabs:h-10 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col data-[variant=line]:rounded-none",
  {
    variants: {
      variant: {
        default: "bg-muted/75",
        line: "gap-1 bg-transparent",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

function TabsList({
  className,
  variant = "default",
  ...props
}: React.ComponentProps<typeof TabsPrimitive.List> & VariantProps<typeof tabsListVariants>) {
  return (
    <TabsPrimitive.List
      data-slot="tabs-list"
      data-variant={variant}
      className={cn(tabsListVariants({ variant }), className)}
      {...props}
    />
  )
}

function TabsTrigger({
  className,
  value,
  ...props
}: React.ComponentProps<typeof TabsPrimitive.Trigger>) {
  return (
    <TabsPrimitive.Trigger
      data-slot="tabs-trigger"
      data-tab-value={value}
      value={value}
      className={cn(
        "relative inline-flex h-full flex-1 items-center justify-center gap-1.5 rounded-lg border border-transparent px-2.5 py-1 text-sm font-medium whitespace-nowrap text-muted-foreground transition-all group-data-vertical/tabs:w-full group-data-vertical/tabs:justify-start hover:text-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-1 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 dark:text-muted-foreground dark:hover:text-foreground group-data-[variant=default]/tabs-list:data-active:shadow-[0_1px_2px_oklch(0_0_0/0.06)] group-data-[variant=line]/tabs-list:data-active:shadow-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        "group-data-[variant=line]/tabs-list:bg-transparent group-data-[variant=line]/tabs-list:data-active:bg-transparent dark:group-data-[variant=line]/tabs-list:data-active:border-transparent dark:group-data-[variant=line]/tabs-list:data-active:bg-transparent",
        "data-active:bg-card data-active:text-primary dark:data-active:border-transparent dark:data-active:bg-primary/16 dark:data-active:text-primary dark:data-active:shadow-none",
        "after:absolute after:bg-primary after:opacity-0 after:transition-opacity group-data-horizontal/tabs:after:inset-x-0 group-data-horizontal/tabs:after:bottom-[-5px] group-data-horizontal/tabs:after:h-0.5 group-data-vertical/tabs:after:inset-y-0 group-data-vertical/tabs:after:-right-1 group-data-vertical/tabs:after:w-0.5 group-data-[variant=line]/tabs-list:data-active:after:opacity-100",
        className
      )}
      {...props}
    />
  )
}

function TabsContent({ className, ...props }: React.ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      data-slot="tabs-content"
      className={cn("flex-1 text-sm outline-none", className)}
      {...props}
    />
  )
}

interface SwipeGestureState {
  startX: number
  startY: number
  startTime: number
  dx: number
  dragging: boolean
  target: EventTarget | null
}

function hasHorizontalScrollableAncestor(
  target: EventTarget | null,
  boundary: HTMLElement | null
): boolean {
  let node = target instanceof Element ? target : null
  while (node && node !== boundary) {
    if (node.hasAttribute("data-swipe-ignore")) return true
    if (node instanceof HTMLElement && node.scrollWidth > node.clientWidth + 2) {
      const style = window.getComputedStyle(node)
      if (style.overflowX === "auto" || style.overflowX === "scroll") {
        return true
      }
    }
    node = node.parentElement
  }
  return false
}

export interface SwipeableTabsPanelsProps<
  T extends string = string,
> extends React.ComponentProps<"div"> {
  readonly values: readonly T[]
  readonly value: T
  readonly onValueChange: (value: T) => void
  readonly disabled?: boolean
}

/**
 * Adds natural touch left/right swipe switching around tab panels with axis-lock
 * and automatic yield for nested horizontal scrollers or `[data-swipe-ignore]` subtrees.
 */
function SwipeableTabsPanels<T extends string = string>({
  values,
  value,
  onValueChange,
  disabled = false,
  className,
  children,
  ...props
}: SwipeableTabsPanelsProps<T>) {
  const containerRef = React.useRef<HTMLDivElement>(null)
  const contentRef = React.useRef<HTMLDivElement>(null)
  const gestureRef = React.useRef<SwipeGestureState | null>(null)
  const lastDragEndRef = React.useRef(0)
  const pendingSlideDirRef = React.useRef<-1 | 0 | 1>(0)
  const activeIndex = values.indexOf(value)

  const settleToOrigin = React.useCallback((animate: boolean) => {
    const el = contentRef.current
    if (!el) return
    const alreadyAtOrigin =
      el.style.transform === "" ||
      el.style.transform === "translate3d(0px, 0px, 0px)" ||
      el.style.transform === "translate3d(0, 0, 0)"
    el.style.transition =
      animate && !alreadyAtOrigin
        ? "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms cubic-bezier(0.22, 1, 0.36, 1)"
        : "none"
    el.style.transform = "translate3d(0, 0, 0)"
    el.style.opacity = "1"
    if (!animate || alreadyAtOrigin) {
      el.style.willChange = ""
    }
  }, [])

  React.useLayoutEffect(() => {
    const el = contentRef.current
    const dir = pendingSlideDirRef.current
    pendingSlideDirRef.current = 0
    if (!el) return
    if (dir === 0) {
      settleToOrigin(false)
      return
    }
    el.style.willChange = "transform"
    el.style.transition = "none"
    el.style.transform = `translate3d(${dir * 28}px, 0, 0)`
    el.style.opacity = "0.75"
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        settleToOrigin(true)
      })
    })
    return () => {
      cancelAnimationFrame(raf1)
      if (raf2) cancelAnimationFrame(raf2)
    }
  }, [value, settleToOrigin])

  const handleTouchStart = (event: React.TouchEvent<HTMLDivElement>) => {
    props.onTouchStart?.(event)
    if (disabled || values.length < 2 || activeIndex < 0) return
    const touch = event.touches[0]
    if (!touch) return
    gestureRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      startTime: Date.now(),
      dx: 0,
      dragging: false,
      target: event.target,
    }
  }

  const handleTouchMove = (event: React.TouchEvent<HTMLDivElement>) => {
    props.onTouchMove?.(event)
    const g = gestureRef.current
    const el = contentRef.current
    if (!g || !el) return
    const touch = event.touches[0]
    if (!touch) return

    const dx = touch.clientX - g.startX
    const dy = touch.clientY - g.startY
    if (!g.dragging) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      if (Math.abs(dy) >= Math.abs(dx)) {
        gestureRef.current = null
        return
      }
      if (hasHorizontalScrollableAncestor(g.target, containerRef.current)) {
        gestureRef.current = null
        return
      }
      g.dragging = true
      el.style.willChange = "transform"
      el.style.transition = "none"
    }

    const atStart = activeIndex === 0 && dx > 0
    const atEnd = activeIndex === values.length - 1 && dx < 0
    const offset = atStart || atEnd ? dx * 0.25 : dx * 0.85
    g.dx = dx
    el.style.transform = `translate3d(${offset}px, 0, 0)`
  }

  const handleTouchEnd = (event: React.TouchEvent<HTMLDivElement>) => {
    props.onTouchEnd?.(event)
    const g = gestureRef.current
    gestureRef.current = null
    if (!g || !g.dragging) return
    lastDragEndRef.current = Date.now()

    const width = containerRef.current?.clientWidth ?? 360
    const dt = Math.max(Date.now() - g.startTime, 1)
    const velocity = g.dx / dt
    const shouldNext = activeIndex < values.length - 1 && (g.dx < -width * 0.18 || velocity < -0.3)
    const shouldPrev = activeIndex > 0 && (g.dx > width * 0.18 || velocity > 0.3)

    if (shouldNext) {
      pendingSlideDirRef.current = 1
      onValueChange(values[activeIndex + 1]!)
    } else if (shouldPrev) {
      pendingSlideDirRef.current = -1
      onValueChange(values[activeIndex - 1]!)
    } else {
      settleToOrigin(true)
    }
  }

  const handleTouchCancel = (event: React.TouchEvent<HTMLDivElement>) => {
    props.onTouchCancel?.(event)
    const wasDragging = gestureRef.current?.dragging === true
    gestureRef.current = null
    if (wasDragging) {
      settleToOrigin(true)
    }
  }

  const handleClickCapture = (event: React.MouseEvent<HTMLDivElement>) => {
    props.onClickCapture?.(event)
    if (Date.now() - lastDragEndRef.current < 240) {
      event.preventDefault()
      event.stopPropagation()
    }
  }

  return (
    <div
      ref={containerRef}
      data-slot="swipeable-tabs-panels"
      className={cn(
        "-mx-1 min-h-[calc(100dvh-11rem)] min-w-0 flex-1 touch-pan-y overflow-x-clip px-1",
        className
      )}
      {...props}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      onTouchCancel={handleTouchCancel}
      onClickCapture={handleClickCapture}
    >
      <div
        ref={contentRef}
        className="min-w-0"
        onTransitionEnd={(event) => {
          if (event.target === event.currentTarget && event.propertyName === "transform") {
            event.currentTarget.style.willChange = ""
          }
        }}
      >
        {children}
      </div>
    </div>
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, SwipeableTabsPanels, tabsListVariants }
