import { useEffect, useRef, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import type { HapticEffect, PagePullRefresh, PullRefreshIndicatorConfig } from "@orahako/sdk"

const START_THRESHOLD_PX = 6
const ARM_THRESHOLD_PX = 48
const INDICATOR_SIZE_PX = 64
const INDICATOR_GAP_PX = 8
const MAX_OVERSHOOT_PX = 48
const OVERSHOOT_RESISTANCE = 0.5
const BUBBLE_TRANSITION_MS = 250
const BUBBLE_RETRACT_FALLBACK_MS = BUBBLE_TRANSITION_MS + 50
const MIN_REFRESH_DURATION_MS = 500

const INDICATOR_ASSET = "pull-refresh.webp"

/**
 * Resolves the host indicator asset against the deployed base path. Returns
 * undefined during server rendering or when spinner mode is active.
 */
function useIndicatorSrc(indicator?: PullRefreshIndicatorConfig): string | undefined {
  const [defaultSrc, setDefaultSrc] = useState<string | undefined>(undefined)
  useEffect(() => {
    try {
      setDefaultSrc(new URL(INDICATOR_ASSET, document.baseURI).href)
    } catch {
      setDefaultSrc(undefined)
    }
  }, [])
  if (indicator?.mode === "spinner") return undefined
  if (indicator?.mode === "custom" && indicator.customSrc) return indicator.customSrc
  return defaultSrc
}

type Phase = "idle" | "pulling" | "armed" | "refreshing"

interface GestureState {
  tracking: boolean
  pulling: boolean
  startX: number
  startY: number
}

function hasScrolledAncestor(target: EventTarget | null): boolean {
  let node = target instanceof HTMLElement ? target : null
  while (node && node !== document.body) {
    if (node.scrollTop > 0 && node.scrollHeight > node.clientHeight) {
      const style = window.getComputedStyle(node)
      if (/(auto|scroll)/.test(style.overflowY)) {
        return true
      }
    }
    node = node.parentElement
  }
  return false
}

/**
 * Host-owned pull-to-refresh for pages that declare `pullRefresh`.
 *
 * The gesture is bound to this root, so it follows the page under any shell.
 * The bubble is portalled to `document.body` on purpose: a page transition
 * animates `transform` on the outlet, and any transformed ancestor becomes
 * the containing block for `position: fixed` descendants. Rendering inside
 * the page subtree would make the bubble jump by the outlet's own offset
 * for as long as that transform is composited.
 */
export function PullRefreshSurface({
  refresh,
  performHaptic,
  indicator,
  children,
}: {
  readonly refresh: PagePullRefresh
  readonly performHaptic: (effect: HapticEffect) => void
  readonly indicator?: PullRefreshIndicatorConfig
  readonly children: ReactNode
}) {
  const rootRef = useRef<HTMLDivElement>(null)
  const anchorRef = useRef<HTMLDivElement>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)
  const indicatorSrc = useIndicatorSrc(indicator)
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
  }, [])
  const [phase, setPhase] = useState<Phase>("idle")
  const [indicatorActive, setIndicatorActive] = useState(false)
  const onRefreshRef = useRef(refresh.onRefresh)
  const hapticsEnabledRef = useRef(refresh.haptics !== false)
  const performHapticRef = useRef(performHaptic)
  const phaseRef = useRef<Phase>("idle")
  const refreshingRef = useRef(false)
  const armedRef = useRef(false)
  const gestureRef = useRef<GestureState>({
    tracking: false,
    pulling: false,
    startX: 0,
    startY: 0,
  })

  useEffect(() => {
    onRefreshRef.current = refresh.onRefresh
  }, [refresh.onRefresh])

  useEffect(() => {
    hapticsEnabledRef.current = refresh.haptics !== false
  }, [refresh.haptics])

  useEffect(() => {
    performHapticRef.current = performHaptic
  }, [performHaptic])

  useEffect(() => {
    const root = rootRef.current
    const anchor = anchorRef.current
    const bubble = bubbleRef.current
    if (!root || !anchor || !bubble) return

    // The bubble emerges from the bottom edge of whatever chrome sits above the
    // page, which is the page root's top in viewport coordinates. Measuring it
    // absorbs chrome height, safe-area insets and outlet padding across shells.
    const measureOrigin = (): void => {
      anchor.style.top = `${root.getBoundingClientRect().top}px`
    }
    measureOrigin()
    window.addEventListener("resize", measureOrigin)
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measureOrigin) : null
    observer?.observe(root)
    observer?.observe(document.documentElement)

    let hideTimer: ReturnType<typeof setTimeout> | null = null
    const cancelHide = (): void => {
      if (hideTimer !== null) {
        clearTimeout(hideTimer)
        hideTimer = null
      }
    }
    const scheduleHide = (): void => {
      cancelHide()
      hideTimer = setTimeout(() => {
        hideTimer = null
        if (!disposed && phaseRef.current === "idle") {
          setIndicatorActive(false)
        }
      }, BUBBLE_RETRACT_FALLBACK_MS)
    }

    const applyPhase = (next: Phase): void => {
      if (phaseRef.current === next) return
      phaseRef.current = next
      root.dataset.ptrState = next
      // While the finger drives the bubble it must track 1:1 with no easing;
      // the settle phases animate back. Toggled synchronously here so it lands
      // in the same style recalc as the geometry written right after it.
      bubble.style.transition = next === "pulling" || next === "armed" ? "none" : BUBBLE_TRANSITION
      if (next !== "idle") {
        cancelHide()
        setIndicatorActive(true)
      } else {
        scheduleHide()
      }
      setPhase(next)
    }
    // Geometry is written straight to the portalled bubble so touchmove never
    // re-renders React.
    const setGeometry = (progress: number, reveal: number): void => {
      bubble.style.opacity = String(progress)
      bubble.style.transform = `translateY(calc(-100% + ${reveal}px + ${INDICATOR_GAP_PX}px)) scale(${0.7 + progress * 0.3})`
      bubble.style.setProperty("--ptr-rotate", `${Math.round(progress * 270)}deg`)
    }
    const reset = (): void => {
      applyPhase("idle")
      setGeometry(0, 0)
      measureOrigin()
    }
    const disarm = (): void => {
      if (!armedRef.current) return
      armedRef.current = false
      if (hapticsEnabledRef.current) performHapticRef.current("gestureThresholdDeactivate")
    }

    let disposed = false
    let dwellTimer: ReturnType<typeof setTimeout> | null = null
    let dwellResolve: (() => void) | null = null
    const cancelDwell = (): void => {
      if (dwellTimer !== null) {
        clearTimeout(dwellTimer)
        dwellTimer = null
      }
      if (dwellResolve !== null) {
        const resolve = dwellResolve
        dwellResolve = null
        resolve()
      }
    }
    const waitMinDwell = (ms: number): Promise<void> =>
      new Promise((resolve) => {
        dwellResolve = resolve
        dwellTimer = setTimeout(() => {
          dwellTimer = null
          dwellResolve = null
          resolve()
        }, ms)
      })

    const runRefresh = async (): Promise<void> => {
      refreshingRef.current = true
      // A triggered refresh ends the armed state with `gestureEnd`; only a
      // retracted or cancelled pull reports `gestureThresholdDeactivate`.
      armedRef.current = false
      applyPhase("refreshing")
      setGeometry(1, INDICATOR_SIZE_PX)
      const startedAt = Date.now()
      let succeeded = false
      try {
        await onRefreshRef.current()
        succeeded = true
      } catch {
        // The owning page reports refresh errors.
      }
      if (!disposed) {
        const remaining = MIN_REFRESH_DURATION_MS - (Date.now() - startedAt)
        if (remaining > 0) {
          await waitMinDwell(remaining)
        }
      }
      refreshingRef.current = false
      if (!disposed) {
        if (succeeded && hapticsEnabledRef.current) performHapticRef.current("gestureEnd")
        reset()
      }
    }

    let moveListenerAttached = false
    const attachMoveListener = (): void => {
      if (moveListenerAttached) return
      moveListenerAttached = true
      root.addEventListener("touchmove", handleMove, { passive: false })
    }
    const detachMoveListener = (): void => {
      if (!moveListenerAttached) return
      moveListenerAttached = false
      root.removeEventListener("touchmove", handleMove)
    }

    const handleStart = (event: TouchEvent): void => {
      if (refreshingRef.current || event.touches.length !== 1) return
      if (window.scrollY > 0) return
      if (hasScrolledAncestor(event.target)) return
      const touch = event.touches[0]
      if (!touch) return
      measureOrigin()
      gestureRef.current = {
        tracking: true,
        pulling: false,
        startX: touch.clientX,
        startY: touch.clientY,
      }
      attachMoveListener()
    }

    const handleMove = (event: TouchEvent): void => {
      const gesture = gestureRef.current
      if (!gesture.tracking) {
        detachMoveListener()
        return
      }
      const touch = event.touches[0]
      if (!touch) return
      const deltaX = touch.clientX - gesture.startX
      const deltaY = touch.clientY - gesture.startY

      if (!gesture.pulling) {
        if (
          deltaY < -START_THRESHOLD_PX ||
          (Math.abs(deltaX) > Math.abs(deltaY) && Math.abs(deltaX) > START_THRESHOLD_PX)
        ) {
          gesture.tracking = false
          detachMoveListener()
          return
        }
        if (deltaY <= START_THRESHOLD_PX || Math.abs(deltaX) > Math.abs(deltaY)) return
        gesture.pulling = true
        measureOrigin()
      }

      event.preventDefault()
      const progress = Math.min(1, deltaY / ARM_THRESHOLD_PX)
      const overshoot = Math.min(
        MAX_OVERSHOOT_PX,
        Math.max(0, deltaY - ARM_THRESHOLD_PX) * OVERSHOOT_RESISTANCE
      )
      const nextArmed = deltaY >= ARM_THRESHOLD_PX
      applyPhase(nextArmed ? "armed" : "pulling")
      setGeometry(progress, progress * INDICATOR_SIZE_PX + overshoot)
      if (nextArmed !== armedRef.current) {
        armedRef.current = nextArmed
        if (hapticsEnabledRef.current) {
          performHapticRef.current(
            nextArmed ? "gestureThresholdActivate" : "gestureThresholdDeactivate"
          )
        }
      }
    }

    const handleEnd = (): void => {
      detachMoveListener()
      const gesture = gestureRef.current
      if (!gesture.tracking) return
      const wasPulling = gesture.pulling
      gesture.tracking = false
      gesture.pulling = false
      if (!wasPulling) return
      if (armedRef.current && !refreshingRef.current) {
        void runRefresh()
      } else {
        disarm()
        reset()
      }
    }

    const handleCancel = (): void => {
      detachMoveListener()
      const gesture = gestureRef.current
      if (!gesture.tracking) return
      gesture.tracking = false
      gesture.pulling = false
      disarm()
      reset()
    }

    const handleTransitionEnd = (event: TransitionEvent): void => {
      if (event.target !== bubble || phaseRef.current !== "idle") return
      cancelHide()
      setIndicatorActive(false)
    }

    bubble.addEventListener("transitionend", handleTransitionEnd)
    root.addEventListener("touchstart", handleStart, { passive: true })
    root.addEventListener("touchend", handleEnd, { passive: true })
    root.addEventListener("touchcancel", handleCancel, { passive: true })
    return () => {
      disposed = true
      cancelDwell()
      cancelHide()
      observer?.disconnect()
      window.removeEventListener("resize", measureOrigin)
      bubble.removeEventListener("transitionend", handleTransitionEnd)
      root.removeEventListener("touchstart", handleStart)
      detachMoveListener()
      root.removeEventListener("touchend", handleEnd)
      root.removeEventListener("touchcancel", handleCancel)
    }
  }, [mounted])

  const refreshing = phase === "refreshing"
  const indicatorNode = (
    <div
      ref={anchorRef}
      data-ptr-indicator=""
      className="pointer-events-none fixed inset-x-0 z-20 flex justify-center md:hidden"
      aria-hidden="true"
    >
      <div
        ref={bubbleRef}
        data-ptr-bubble=""
        data-ptr-active={indicatorActive ? "" : undefined}
        className={
          indicatorSrc
            ? "flex size-16 items-center justify-center overflow-hidden rounded-full border bg-background shadow-lg data-[ptr-active]:will-change-transform"
            : "flex size-11 items-center justify-center overflow-hidden rounded-full border bg-background shadow-lg data-[ptr-active]:will-change-transform"
        }
        style={{
          opacity: 0,
          transform: `translateY(calc(-100% + ${INDICATOR_GAP_PX}px)) scale(0.7)`,
        }}
      >
        {indicatorSrc ? (
          indicatorActive ? (
            // eslint-disable-next-line @next/next/no-img-element -- animated WebP must not be optimized away
            <img
              src={indicatorSrc}
              alt=""
              draggable={false}
              className="size-[88%] rounded-full object-contain"
            />
          ) : null
        ) : (
          <span
            className={
              refreshing
                ? "size-5 animate-spin rounded-full border-[2.5px] border-muted-foreground/25 border-t-muted-foreground"
                : "size-5 rounded-full border-[2.5px] border-muted-foreground/25 border-t-muted-foreground"
            }
            style={refreshing ? undefined : { transform: "rotate(var(--ptr-rotate, 0deg))" }}
          />
        )}
      </div>
    </div>
  )

  return (
    <div
      ref={rootRef}
      data-ptr-root=""
      data-ptr-state={phase}
      className="relative flex min-h-0 flex-1 flex-col"
      style={{ overscrollBehaviorY: "contain" }}
    >
      {mounted ? createPortal(indicatorNode, document.body) : null}
      {children}
    </div>
  )
}

const BUBBLE_TRANSITION = `transform ${BUBBLE_TRANSITION_MS}ms cubic-bezier(0.34, 1.56, 0.64, 1), opacity ${BUBBLE_TRANSITION_MS}ms cubic-bezier(0.34, 1.56, 0.64, 1)`
