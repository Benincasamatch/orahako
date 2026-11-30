import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react"
import confetti from "canvas-confetti"
import { Sparkles, X } from "lucide-react"
import { AnimatePresence, motion } from "motion/react"
import type { ProviderGradeScale } from "@orahako/academic-sdk"
import type { HapticEffect, Translator } from "@orahako/sdk"
import { BACK_PRIORITY, Button, cn, useBackHandler } from "@orahako/ui-primitives"
import type { GradesDictionary } from "./dictionary"
import { resolveGradeLetter, tierOfLetter, type GachaTier } from "./gpa-band"
import type { PendingGrade } from "./store"

interface TierVisual {
  readonly ring: string
  readonly text: string
  readonly badgeBg: string
  readonly surface: string
  readonly aura: string
  readonly chargeGlow: string
  readonly glare: string
  readonly rank: number
}

const TIER_STYLE: Readonly<Record<GachaTier, TierVisual>> = {
  aplus: {
    ring: "",
    text: "bg-gradient-to-r from-amber-300 via-fuchsia-400 to-sky-400 bg-clip-text text-transparent",
    badgeBg: "bg-fuchsia-500/15 ring-1 ring-fuchsia-400/35",
    surface:
      "bg-[radial-gradient(ellipse_at_top,oklch(0.75_0.16_320/0.16),transparent_60%),linear-gradient(180deg,var(--card),var(--card))]",
    aura: "bg-gradient-to-tr from-amber-400/55 via-fuchsia-500/55 to-sky-400/55",
    chargeGlow: "from-amber-400 via-fuchsia-500 to-sky-400",
    glare: "rgba(244, 114, 182, 0.32)",
    rank: 5,
  },
  a: {
    ring: "border-amber-400/85",
    text: "text-amber-400",
    badgeBg: "bg-amber-400/15 ring-1 ring-amber-400/35",
    surface:
      "bg-[radial-gradient(ellipse_at_top,oklch(0.8_0.15_85/0.16),transparent_62%),linear-gradient(180deg,var(--card),var(--card))]",
    aura: "bg-amber-400/50",
    chargeGlow: "from-amber-300 via-amber-400 to-yellow-200",
    glare: "rgba(251, 191, 36, 0.28)",
    rank: 4,
  },
  b: {
    ring: "border-violet-400/75",
    text: "text-violet-400",
    badgeBg: "bg-violet-400/12 ring-1 ring-violet-400/30",
    surface:
      "bg-[radial-gradient(ellipse_at_top,oklch(0.68_0.16_295/0.12),transparent_60%),linear-gradient(180deg,var(--card),var(--card))]",
    aura: "bg-violet-400/40",
    chargeGlow: "from-violet-400 via-purple-400 to-indigo-400",
    glare: "rgba(167, 139, 250, 0.2)",
    rank: 3,
  },
  c: {
    ring: "border-sky-400/70",
    text: "text-sky-400",
    badgeBg: "bg-sky-400/12 ring-1 ring-sky-400/25",
    surface:
      "bg-[radial-gradient(ellipse_at_top,oklch(0.72_0.12_235/0.1),transparent_58%),linear-gradient(180deg,var(--card),var(--card))]",
    aura: "bg-sky-400/35",
    chargeGlow: "from-sky-400 via-cyan-300 to-blue-400",
    glare: "rgba(56, 189, 248, 0.16)",
    rank: 2,
  },
  d: {
    ring: "border-zinc-500/45",
    text: "text-zinc-400",
    badgeBg: "bg-zinc-500/12 ring-1 ring-zinc-500/25",
    surface: "bg-card",
    aura: "",
    chargeGlow: "from-zinc-400 to-zinc-500",
    glare: "rgba(161, 161, 170, 0.12)",
    rank: 1,
  },
  f: {
    ring: "border-red-500/75",
    text: "text-red-400",
    badgeBg: "bg-red-500/12 ring-1 ring-red-500/30",
    surface:
      "bg-[radial-gradient(ellipse_at_top,oklch(0.62_0.2_25/0.14),transparent_60%),linear-gradient(180deg,var(--card),var(--card))]",
    aura: "bg-red-500/40",
    chargeGlow: "from-red-500 via-rose-500 to-orange-500",
    glare: "rgba(248, 113, 113, 0.16)",
    rank: 0,
  },
}

const SPRING = { type: "spring", stiffness: 280, damping: 26 } as const
const FLIP_SPRING = { type: "spring", stiffness: 185, damping: 21 } as const
const CHARGE_DURATION_MS = 480
const CHARGE_PULSE_INTERVAL_MS = 95
const CHARGE_CANCEL_MOVE_PX = 14

function findCardElement(key: string): HTMLElement | null {
  if (typeof document === "undefined" || typeof document.querySelector !== "function") {
    return null
  }
  const escaped =
    typeof CSS !== "undefined" && typeof CSS.escape === "function"
      ? CSS.escape(key)
      : key.replace(/["\\]/g, "\\$&")
  return document.querySelector<HTMLElement>(`[data-card-key="${escaped}"]`)
}

function fireTierConfetti(
  tier: GachaTier,
  el: HTMLElement | null,
  schedule: (fn: () => void, ms: number) => void
): void {
  if (!el || (tier !== "aplus" && tier !== "a")) return
  if (typeof window === "undefined" || !window.innerWidth || !window.innerHeight) return
  if (typeof el.getBoundingClientRect !== "function") return

  const rect = el.getBoundingClientRect()
  const origin = {
    x: (rect.left + rect.width / 2) / window.innerWidth,
    y: (rect.top + rect.height / 2) / window.innerHeight,
  }
  if (tier === "aplus") {
    void confetti({
      particleCount: 110,
      spread: 95,
      startVelocity: 38,
      origin,
      zIndex: 80,
    })
    schedule(() => {
      void confetti({
        particleCount: 65,
        spread: 120,
        startVelocity: 28,
        scalar: 0.9,
        origin,
        colors: ["#f472b6", "#fbbf24", "#60a5fa", "#a78bfa", "#34d399"],
        zIndex: 80,
      })
    }, 160)
    return
  }
  void confetti({
    particleCount: 85,
    spread: 75,
    startVelocity: 32,
    origin,
    colors: ["#fbbf24", "#f59e0b", "#fde68a", "#ffffff"],
    zIndex: 80,
  })
}

function playTierHaptic(
  tier: GachaTier,
  performHaptic: (effect: HapticEffect) => void,
  schedule: (fn: () => void, ms: number) => void
): void {
  if (tier === "aplus") {
    performHaptic("segmentFrequentTick")
    schedule(() => performHaptic("segmentFrequentTick"), 80)
    schedule(() => performHaptic("confirm"), 175)
    return
  }
  if (tier === "a") {
    performHaptic("toggleOn")
    schedule(() => performHaptic("confirm"), 90)
    return
  }
  if (tier === "b") {
    performHaptic("segmentTick")
    return
  }
  if (tier === "c") {
    performHaptic("tap")
    return
  }
  if (tier === "d") {
    performHaptic("gestureEnd")
    return
  }
  performHaptic("reject")
}

function ScoreDisplay({
  scoreText,
  numericScore,
  flipped,
}: {
  readonly scoreText: string
  readonly numericScore?: number
  readonly flipped: boolean
}): ReactNode {
  const parsed =
    numericScore !== undefined && Number.isFinite(numericScore)
      ? numericScore
      : /^\d+(\.\d+)?$/.test(scoreText.trim())
        ? Number(scoreText.trim())
        : null
  const decimals = parsed !== null && scoreText.includes(".") ? 1 : 0
  const [shown, setShown] = useState<string>(scoreText)

  useEffect(() => {
    if (!flipped || parsed === null || typeof requestAnimationFrame !== "function") {
      return
    }
    let rafId = 0
    const startDelay = 150
    const duration = 300
    const timer = setTimeout(() => {
      const startAt = performance.now()
      const startValue = Math.max(0, parsed - Math.min(28, Math.max(12, Math.round(parsed * 0.25))))
      const step = (now: number) => {
        const progress = Math.min(1, (now - startAt) / duration)
        const eased = 1 - (1 - progress) ** 3
        const current = startValue + (parsed - startValue) * eased
        setShown(progress >= 1 ? scoreText : current.toFixed(decimals))
        if (progress < 1) {
          rafId = requestAnimationFrame(step)
        }
      }
      rafId = requestAnimationFrame(step)
    }, startDelay)
    return () => {
      clearTimeout(timer)
      if (rafId) cancelAnimationFrame(rafId)
    }
  }, [decimals, flipped, parsed, scoreText])

  return (
    <motion.span
      className="text-3xl font-bold tracking-tight tabular-nums"
      animate={flipped ? { scale: [1.35, 1], opacity: [0, 1] } : undefined}
      transition={{
        type: "spring",
        stiffness: 320,
        damping: 20,
        delay: 0.16,
      }}
    >
      {flipped ? shown : scoreText}
    </motion.span>
  )
}

function GachaCard({
  item,
  index,
  flipped,
  gradeScale,
  performHaptic,
  t,
  onFlip,
}: {
  readonly item: PendingGrade
  readonly index: number
  readonly flipped: boolean
  readonly gradeScale?: ProviderGradeScale
  readonly performHaptic: (effect: HapticEffect) => void
  readonly t: Translator<GradesDictionary>
  readonly onFlip: (el: HTMLElement | null, charged: boolean) => void
}): ReactNode {
  const letter = resolveGradeLetter(item, gradeScale)
  const tier = tierOfLetter(letter)
  const style = TIER_STYLE[tier]
  const scoreText = item.score || item.gradeLevel || "—"

  const [charging, setCharging] = useState(false)
  const [tilt, setTilt] = useState<{ rx: number; ry: number; gx: number; gy: number } | null>(null)

  const chargeRef = useRef<{
    pointerId: number
    startX: number
    startY: number
    timeout: ReturnType<typeof setTimeout>
    interval: ReturnType<typeof setInterval>
    el: HTMLElement | null
    completed: boolean
  } | null>(null)
  const suppressClickRef = useRef(false)

  const clearCharge = useCallback(() => {
    const active = chargeRef.current
    if (!active) return
    clearTimeout(active.timeout)
    clearInterval(active.interval)
    chargeRef.current = null
    setCharging(false)
  }, [])

  useEffect(() => () => clearCharge(), [clearCharge])

  function handlePointerDown(event: React.PointerEvent<HTMLButtonElement>): void {
    if (flipped) {
      updateTilt(event)
      return
    }
    if (event.button !== 0 && event.pointerType === "mouse") return
    clearCharge()
    const el = event.currentTarget
    setCharging(true)
    performHaptic("tap")
    const interval = setInterval(() => {
      performHaptic("segmentFrequentTick")
    }, CHARGE_PULSE_INTERVAL_MS)
    const timeout = setTimeout(() => {
      const current = chargeRef.current
      if (!current) return
      current.completed = true
      suppressClickRef.current = true
      clearCharge()
      onFlip(el, true)
    }, CHARGE_DURATION_MS)
    chargeRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      timeout,
      interval,
      el,
      completed: false,
    }
  }

  function updateTilt(event: React.PointerEvent<HTMLButtonElement>): void {
    const rect = event.currentTarget.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const px = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width))
    const py = Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height))
    setTilt({
      rx: (0.5 - py) * 16,
      ry: (px - 0.5) * 16,
      gx: px * 100,
      gy: py * 100,
    })
  }

  function handlePointerMove(event: React.PointerEvent<HTMLButtonElement>): void {
    if (flipped) {
      if (event.pointerType === "mouse" || event.buttons > 0) {
        updateTilt(event)
      }
      return
    }
    const active = chargeRef.current
    if (!active || active.pointerId !== event.pointerId) return
    if (
      Math.hypot(event.clientX - active.startX, event.clientY - active.startY) >
      CHARGE_CANCEL_MOVE_PX
    ) {
      clearCharge()
    }
  }

  function handlePointerUp(event: React.PointerEvent<HTMLButtonElement>): void {
    if (flipped) {
      setTilt(null)
      return
    }
    const active = chargeRef.current
    if (!active || active.pointerId !== event.pointerId) return
    const el = active.el
    const wasCompleted = active.completed
    clearCharge()
    if (!wasCompleted) {
      suppressClickRef.current = true
      onFlip(el, false)
    }
  }

  function handlePointerCancel(): void {
    clearCharge()
    setTilt(null)
  }

  function handleClick(event: React.MouseEvent<HTMLButtonElement>): void {
    if (suppressClickRef.current) {
      suppressClickRef.current = false
      return
    }
    if (!flipped) {
      onFlip(event.currentTarget, false)
    }
  }

  const showAura = Boolean(style.aura) && (flipped || charging)

  return (
    <motion.button
      type="button"
      aria-label={
        flipped ? `${item.courseName} ${scoreText}` : `${item.courseName} ${t("gacha.tapToReveal")}`
      }
      className={cn(
        "relative w-38 select-none [perspective:1200px] sm:w-42",
        flipped ? "cursor-default" : "cursor-pointer touch-manipulation"
      )}
      initial={{ opacity: 0, y: 28, scale: 0.9 }}
      animate={
        charging
          ? { opacity: 1, y: -4, scale: 1.05, x: [-1.2, 1.2, -1.6, 1.6, 0] }
          : flipped && tier === "f"
            ? { opacity: 1, y: 0, scale: 1, x: [0, -6, 6, -4, 4, -2, 0] }
            : { opacity: 1, y: 0, scale: 1, x: 0 }
      }
      exit={{ opacity: 0, y: 16, scale: 0.94 }}
      transition={
        charging
          ? {
              x: { repeat: Number.POSITIVE_INFINITY, duration: 0.22, ease: "linear" },
              scale: { duration: 0.2 },
              y: { duration: 0.2 },
            }
          : flipped && tier === "f"
            ? {
                x: { duration: 0.42, delay: 0.34, ease: "easeInOut" },
                opacity: { duration: 0.2 },
              }
            : { ...SPRING, delay: 0.08 + Math.min(index, 8) * 0.06 }
      }
      whileHover={flipped || charging ? undefined : { scale: 1.03, y: -2 }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onPointerLeave={() => {
        clearCharge()
        setTilt(null)
      }}
      onClick={handleClick}
      data-card-key={item.key}
    >
      {style.aura && (
        <div
          aria-hidden
          className={cn(
            "pointer-events-none absolute -inset-1 rounded-2xl blur-2xl transition-opacity duration-500",
            style.aura,
            showAura ? (charging ? "opacity-80" : "opacity-100") : "opacity-0"
          )}
        />
      )}
      <motion.div
        className="relative h-56 [transform-style:preserve-3d] sm:h-60"
        animate={{
          rotateY: flipped ? 180 + (tilt?.ry ?? 0) : 0,
          rotateX: flipped ? (tilt?.rx ?? 0) : 0,
        }}
        transition={tilt ? { type: "spring", stiffness: 320, damping: 28 } : FLIP_SPRING}
      >
        {/* Card Back */}
        <div className="absolute inset-0 flex flex-col items-center justify-between overflow-hidden rounded-2xl border border-white/15 bg-[radial-gradient(circle_at_50%_20%,oklch(0.32_0.03_265),oklch(0.16_0.025_265))] p-3.5 text-center shadow-lg [backface-visibility:hidden]">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-2 rounded-xl border border-white/10"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -inset-x-8 -top-12 h-24 rotate-12 bg-gradient-to-b from-white/10 to-transparent blur-xl"
          />
          <div className="relative flex w-full items-center justify-between text-[10px] font-medium text-white/55">
            <Sparkles
              className={cn(
                "size-3.5 transition-colors",
                charging ? "text-amber-300" : "text-white/45"
              )}
            />
            {item.credit ? (
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/75">
                {t("gacha.credit", { credit: item.credit })}
              </span>
            ) : (
              <span />
            )}
          </div>

          <div className="relative flex flex-col items-center gap-2 px-1">
            <span className="line-clamp-3 text-sm leading-snug font-semibold text-white/92">
              {item.courseName}
            </span>
            {item.semester && <span className="text-[10px] text-white/45">{item.semester}</span>}
          </div>

          <div className="relative flex w-full flex-col items-center">
            <div
              className={cn(
                "h-1 w-full overflow-hidden rounded-full bg-white/12 transition-opacity duration-150",
                charging ? "opacity-100" : "opacity-0"
              )}
            >
              <motion.div
                className={cn("h-full rounded-full bg-gradient-to-r", style.chargeGlow)}
                initial={false}
                animate={{ width: charging ? "100%" : "0%" }}
                transition={
                  charging
                    ? { duration: CHARGE_DURATION_MS / 1000, ease: "linear" }
                    : { duration: 0.15 }
                }
              />
            </div>
          </div>
        </div>

        {/* Card Front */}
        <div
          className={cn(
            "absolute inset-0 [transform:rotateY(180deg)] overflow-hidden rounded-2xl bg-card shadow-xl [backface-visibility:hidden]",
            tier === "aplus" ? "p-[2px]" : cn("border-2", style.ring)
          )}
        >
          {tier === "aplus" && (
            <motion.div
              aria-hidden
              className="absolute inset-0 rounded-2xl bg-[conic-gradient(from_0deg,#f87171,#fbbf24,#34d399,#60a5fa,#a78bfa,#f472b6,#f87171)]"
              animate={{ filter: ["hue-rotate(0deg)", "hue-rotate(360deg)"] }}
              transition={{ repeat: Number.POSITIVE_INFINITY, duration: 4, ease: "linear" }}
            />
          )}
          <div
            className={cn(
              "relative flex h-full w-full flex-col items-center justify-between overflow-hidden px-3 py-3.5 text-center",
              style.surface,
              tier === "aplus" && "rounded-[14px]"
            )}
          >
            {/* Reveal sheen sweep for A+ / A */}
            {flipped && (tier === "aplus" || tier === "a") && (
              <motion.div
                aria-hidden
                className="pointer-events-none absolute inset-y-0 -left-full w-2/3 skew-x-[-20deg] bg-gradient-to-r from-transparent via-white/30 to-transparent"
                initial={{ x: "0%" }}
                animate={{ x: "420%" }}
                transition={{ duration: 0.85, delay: 0.25, ease: [0.22, 1, 0.36, 1] }}
              />
            )}

            {/* Interactive 3D specular holo glare */}
            {tilt && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 transition-opacity duration-150"
                style={{
                  background: `radial-gradient(circle at ${tilt.gx}% ${tilt.gy}%, ${style.glare}, transparent 62%)`,
                }}
              />
            )}

            <span
              className={cn(
                "relative inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold tracking-[0.16em]",
                style.badgeBg
              )}
            >
              {(tier === "aplus" || tier === "a") && (
                <Sparkles
                  className={cn("size-3", tier === "aplus" ? "text-fuchsia-400" : "text-amber-400")}
                />
              )}
              <span className={style.text}>{letter}</span>
            </span>

            <div className="relative flex flex-col items-center gap-1">
              <span className="line-clamp-2 text-xs leading-snug font-medium text-foreground/85">
                {item.courseName}
              </span>
              <ScoreDisplay
                scoreText={scoreText}
                numericScore={item.numericScore}
                flipped={flipped}
              />
            </div>

            <span className="relative text-[11px] text-muted-foreground">
              {[item.credit ? t("gacha.credit", { credit: item.credit }) : "", item.semester ?? ""]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        </div>
      </motion.div>
    </motion.button>
  )
}

export interface GradeGachaModalProps {
  readonly open: boolean
  readonly pending: readonly PendingGrade[]
  readonly gradeScale?: ProviderGradeScale
  readonly isPlay?: boolean
  readonly onCommit?: () => void
  readonly onClose: () => void
  readonly performHaptic: (effect: HapticEffect) => void
  readonly t: Translator<GradesDictionary>
}

export function GradeGachaModal({
  open,
  pending,
  gradeScale,
  isPlay = false,
  onCommit,
  onClose,
  performHaptic,
  t,
}: GradeGachaModalProps): ReactNode {
  const [flipped, setFlipped] = useState<ReadonlySet<string>>(new Set())
  const [flashTier, setFlashTier] = useState<"aplus" | "a" | null>(null)
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())

  const clearTimers = useCallback(() => {
    for (const id of timersRef.current) {
      clearTimeout(id)
    }
    timersRef.current.clear()
  }, [])

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      timersRef.current.delete(id)
      fn()
    }, ms)
    timersRef.current.add(id)
  }, [])

  useEffect(() => {
    if (open) {
      clearTimers()
      setFlipped(new Set())
      setFlashTier(null)
    }
    return () => clearTimers()
  }, [open, clearTimers])

  const allFlipped = pending.length > 0 && pending.every((item) => flipped.has(item.key))

  const summary = useMemo(() => {
    if (!allFlipped || pending.length === 0) return null
    let aplusCount = 0
    let aCount = 0
    let numericSum = 0
    let numericCount = 0
    for (const item of pending) {
      const tier = tierOfLetter(resolveGradeLetter(item, gradeScale))
      if (tier === "aplus") aplusCount += 1
      else if (tier === "a") aCount += 1
      const num =
        item.numericScore !== undefined && Number.isFinite(item.numericScore)
          ? item.numericScore
          : item.score !== undefined && /^\d+(\.\d+)?$/.test(item.score.trim())
            ? Number(item.score.trim())
            : Number.NaN
      if (Number.isFinite(num)) {
        numericSum += num
        numericCount += 1
      }
    }
    const parts: string[] = []
    if (numericCount > 0) {
      parts.push(t("gacha.summaryAvg", { avg: (numericSum / numericCount).toFixed(1) }))
    }
    if (aplusCount > 0) {
      parts.push(t("gacha.summaryHighlight", { count: String(aplusCount), tier: "A+" }))
    }
    if (aCount > 0) {
      parts.push(t("gacha.summaryHighlight", { count: String(aCount), tier: "A" }))
    }
    return parts.length > 0 ? parts.join(" · ") : null
  }, [allFlipped, gradeScale, pending, t])

  function triggerFlash(tier: GachaTier): void {
    if (tier !== "aplus" && tier !== "a") return
    setFlashTier(tier)
    schedule(() => setFlashTier(null), 550)
  }

  function flip(key: string, el: HTMLElement | null, charged: boolean): void {
    if (flipped.has(key)) return
    performHaptic(charged ? "gestureStart" : "tap")
    setFlipped((prev) => new Set(prev).add(key))

    schedule(() => {
      performHaptic("segmentTick")
    }, 180)

    const item = pending.find((entry) => entry.key === key)
    if (item) {
      const tier = tierOfLetter(resolveGradeLetter(item, gradeScale))
      schedule(() => {
        playTierHaptic(tier, performHaptic, schedule)
        fireTierConfetti(tier, el, schedule)
        triggerFlash(tier)
      }, 370)
    }
  }

  function flipAll(): void {
    const remaining = pending.filter((item) => !flipped.has(item.key))
    if (remaining.length === 0) return

    performHaptic("gestureStart")
    const stepMs = Math.min(95, Math.max(40, Math.floor(900 / remaining.length)))
    let bestTier: GachaTier = "f"

    remaining.forEach((item, idx) => {
      const tier = tierOfLetter(resolveGradeLetter(item, gradeScale))
      if (TIER_STYLE[tier].rank > TIER_STYLE[bestTier].rank) {
        bestTier = tier
      }
      schedule(() => {
        setFlipped((prev) => {
          if (prev.has(item.key)) return prev
          const next = new Set(prev)
          next.add(item.key)
          return next
        })
        performHaptic("segmentFrequentTick")
        schedule(() => {
          fireTierConfetti(tier, findCardElement(item.key), schedule)
        }, 320)
      }, idx * stepMs)
    })

    const finaleDelay = (remaining.length - 1) * stepMs + 380
    schedule(() => {
      playTierHaptic(bestTier, performHaptic, schedule)
      triggerFlash(bestTier)
    }, finaleDelay)
  }

  function close(): void {
    clearTimers()
    if (!isPlay) {
      onCommit?.()
    }
    onClose()
  }

  useBackHandler(close, open && pending.length > 0, BACK_PRIORITY.foreground)

  return (
    <AnimatePresence>
      {open && pending.length > 0 && (
        <motion.div
          role="dialog"
          aria-modal="true"
          aria-label={t("gacha.title")}
          data-grade-gacha-modal=""
          className="fixed inset-0 z-[70] flex flex-col bg-background/95 backdrop-blur-md"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: { duration: 0.25 } }}
        >
          {/* Ambient celebration flash for A+ / A */}
          <AnimatePresence>
            {flashTier && (
              <motion.div
                aria-hidden
                className={cn(
                  "pointer-events-none fixed inset-0 z-[71]",
                  flashTier === "aplus"
                    ? "bg-[radial-gradient(circle_at_50%_45%,rgba(232,121,249,0.22),transparent_65%)]"
                    : "bg-[radial-gradient(circle_at_50%_45%,rgba(251,191,36,0.18),transparent_65%)]"
                )}
                initial={{ opacity: 0 }}
                animate={{ opacity: [0, 1, 0] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.55, ease: "easeOut" }}
              />
            )}
          </AnimatePresence>

          <motion.header
            className="flex items-center justify-between px-4 pt-[calc(0.75rem+var(--safe-area-inset-top,env(safe-area-inset-top,0px)))] pb-3"
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={SPRING}
          >
            <div className="flex flex-col">
              <h2 className="text-lg font-semibold">
                {isPlay ? t("gacha.playTitle") : t("gacha.title")}
              </h2>
              <p className="text-xs text-muted-foreground">
                {flipped.size > 0 && !allFlipped
                  ? t("gacha.progress", {
                      revealed: String(flipped.size),
                      total: String(pending.length),
                    })
                  : isPlay
                    ? t("gacha.playSubtitle", { count: String(pending.length) })
                    : t("gacha.subtitle", { count: String(pending.length) })}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={close}
              aria-label={t("gacha.skip")}
            >
              <X className="size-5" />
            </Button>
          </motion.header>

          <div className="flex flex-1 flex-col overflow-y-auto px-4 py-6">
            <div className="m-auto flex w-full max-w-2xl flex-wrap items-center justify-center gap-4">
              {pending.map((item, index) => (
                <GachaCard
                  key={item.key}
                  item={item}
                  index={index}
                  flipped={flipped.has(item.key)}
                  gradeScale={gradeScale}
                  performHaptic={performHaptic}
                  t={t}
                  onFlip={(el, charged) => flip(item.key, el, charged)}
                />
              ))}
            </div>
          </div>

          <motion.footer
            className="flex flex-col items-center gap-2.5 px-4 pt-2 pb-[calc(1rem+var(--safe-area-inset-bottom,env(safe-area-inset-bottom,0px)))]"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...SPRING, delay: 0.12 }}
          >
            <AnimatePresence>
              {summary && (
                <motion.div
                  initial={{ opacity: 0, y: 8, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: 6 }}
                  transition={SPRING}
                  className="rounded-full border border-border/60 bg-card/85 px-3.5 py-1 text-xs font-medium text-muted-foreground shadow-sm backdrop-blur-md"
                >
                  {summary}
                </motion.div>
              )}
            </AnimatePresence>

            <div className="flex items-center justify-center gap-3">
              {allFlipped ? (
                <Button
                  type="button"
                  className="min-w-36 rounded-full"
                  onClick={() => {
                    performHaptic("confirm")
                    close()
                  }}
                >
                  {t("gacha.collect")}
                </Button>
              ) : (
                <>
                  <Button
                    type="button"
                    variant="outline"
                    className="rounded-full"
                    onClick={flipAll}
                  >
                    {t("gacha.revealAll")}
                  </Button>
                  <Button type="button" variant="ghost" className="rounded-full" onClick={close}>
                    {t("gacha.skip")}
                  </Button>
                </>
              )}
            </div>
          </motion.footer>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
