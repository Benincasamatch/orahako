import { useState, type ReactNode } from "react"
import { ChevronDown, Eye, EyeOff } from "lucide-react"
import type { GPAStats, ProviderGPAScale } from "@orahako/academic-sdk"
import type { Translator } from "@orahako/sdk"
import { Badge, Button, Card, CardContent } from "@orahako/ui-primitives"
import type { GradesDictionary } from "./dictionary"
import { gpaBandIndex } from "./gpa-band"
import { resolvePrimaryGpa, type GpaDisplayMode } from "./store"

function toNumber(numericValue: number | undefined, rawText?: string): number | null {
  if (typeof numericValue === "number" && Number.isFinite(numericValue)) {
    return numericValue
  }
  if (!rawText) return null
  const parsed = Number.parseFloat(rawText)
  return Number.isNaN(parsed) ? null : parsed
}

function GpaBandRuler({
  value,
  scale,
  t,
}: {
  readonly value: number
  readonly scale: ProviderGPAScale
  readonly t: Translator<GradesDictionary>
}): ReactNode {
  const pct = Math.min(100, Math.max(0, (value / scale.max) * 100))
  const current = gpaBandIndex(value, scale.bands)
  const next = current + 1 < scale.bands.length ? scale.bands[current + 1]! : null

  const segments = scale.bands.slice(0, -1).map((band, index) => ({
    letter: band.letter,
    widthPct: ((scale.bands[index + 1]!.min - band.min) / scale.max) * 100,
    current: index === current,
  }))

  return (
    <div data-gpa-band-ruler="" className="flex flex-col gap-1.5">
      <div className="relative">
        <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full">
          {segments.map((seg) => (
            <div
              key={seg.letter}
              className={seg.current ? "bg-primary transition-colors" : "bg-muted/80"}
              style={{ width: `${seg.widthPct}%` }}
            />
          ))}
        </div>
        <div
          className="absolute top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground ring-2 ring-card transition-[left] duration-300"
          style={{ left: `${pct}%` }}
        />
      </div>
      <div className="flex items-baseline justify-between gap-2 text-xs text-muted-foreground">
        <span>{t("gpa.bandEquivalent", { letter: scale.bands[current]!.letter })}</span>
        {next ? (
          <span className="tabular-nums">
            {t("gpa.toNextBand", {
              letter: next.letter,
              delta: (next.min - value).toFixed(2),
            })}
          </span>
        ) : (
          <span>{t("gpa.topBand")}</span>
        )}
      </div>
    </div>
  )
}

function StatRow({ label, value }: { readonly label: string; readonly value?: string }): ReactNode {
  return (
    <div className="flex items-baseline justify-between gap-2 py-2">
      <span className="text-[13px] text-muted-foreground">{label}</span>
      <span className="text-sm font-semibold text-foreground tabular-nums">{value || "-"}</span>
    </div>
  )
}

interface CreditSegment {
  readonly label: string
  readonly value: number
  readonly className: string
}

export interface GpaSummaryProps {
  readonly gpa: GPAStats | undefined
  readonly gpaScale?: ProviderGPAScale
  readonly termWeightedGpa: string | null
  readonly gpaVisible: boolean
  readonly gpaDisplayMode?: GpaDisplayMode
  readonly onSetGpaVisible: (visible: boolean) => void
  readonly t: Translator<GradesDictionary>
}

export function GpaSummary({
  gpa,
  gpaScale,
  termWeightedGpa,
  gpaVisible,
  gpaDisplayMode = "initial",
  onSetGpaVisible,
  t,
}: GpaSummaryProps): ReactNode {
  const [expanded, setExpanded] = useState(false)

  const credits: CreditSegment[] = [
    {
      label: t("gpa.requiredEarned"),
      value: toNumber(gpa?.numericRequiredCreditEarned, gpa?.requiredCreditEarned) ?? 0,
      className: "bg-chart-4",
    },
    {
      label: t("gpa.electiveEarned"),
      value: toNumber(gpa?.numericElectiveCreditEarned, gpa?.electiveCreditEarned) ?? 0,
      className: "bg-chart-3",
    },
  ].filter((segment) => segment.value > 0)

  const totalCredits = credits.reduce((sum, segment) => sum + segment.value, 0)
  const failedCredits = toNumber(gpa?.numericRequiredCreditFailed, gpa?.requiredCreditFailed) ?? 0

  const primaryGpa = resolvePrimaryGpa(gpa, gpaDisplayMode)
  const gpaValue = primaryGpa.numeric
  const band =
    gpaValue === null || !gpaScale ? null : gpaScale.bands[gpaBandIndex(gpaValue, gpaScale.bands)]!

  const toggleExpanded = () => {
    if (!expanded) onSetGpaVisible(true)
    setExpanded((prev) => !prev)
  }

  return (
    <Card data-gpa-summary="" className="gap-0 py-0">
      <CardContent className="flex flex-col px-5 py-4">
        {/* Header row */}
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={toggleExpanded}
            aria-expanded={expanded}
            className="flex min-w-0 flex-1 items-center text-left text-xs font-medium tracking-wide text-muted-foreground uppercase transition-colors hover:text-foreground md:text-sm md:normal-case"
          >
            {t("grades.gpaTitle")}
          </button>
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              onClick={() => onSetGpaVisible(!gpaVisible)}
              aria-label={t("gpa.toggleVisibility")}
              className="size-7 rounded-full text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            >
              {gpaVisible ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-expanded={expanded}
              className="size-7 rounded-full text-muted-foreground hover:bg-muted/60 hover:text-foreground"
              onClick={toggleExpanded}
            >
              <ChevronDown
                className={`size-4 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                  expanded ? "rotate-180" : ""
                }`}
              />
            </Button>
          </div>
        </div>

        {/* Hero GPA number + band badge */}
        <button
          type="button"
          onClick={toggleExpanded}
          className="mt-2.5 flex w-full items-baseline justify-between gap-2 text-left"
        >
          <span className="text-4xl leading-none font-bold tracking-tight text-foreground tabular-nums sm:text-5xl">
            {gpaVisible && gpaValue !== null ? gpaValue.toFixed(2) : "***"}
          </span>
          {gpaVisible && band && (
            <Badge variant="secondary" className="rounded-full px-2.5 py-0.5 text-xs font-semibold">
              {band.letter}
            </Badge>
          )}
        </button>

        {/* Band ruler */}
        {gpaVisible && gpaValue !== null && gpaScale && (
          <div className="mt-3.5">
            <GpaBandRuler value={gpaValue} scale={gpaScale} t={t} />
          </div>
        )}

        {/* Failed credits warning */}
        {failedCredits > 0 && (
          <div className="mt-3 rounded-xl bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
            {t("gpa.requiredFailed")} {failedCredits}
          </div>
        )}

        {/* Smoothly animated expandable details */}
        <div
          aria-hidden={!expanded}
          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            expanded ? "grid-rows-[1fr] opacity-100" : "grid-rows-[0fr] opacity-0"
          }`}
        >
          <div className="overflow-hidden">
            <div className="mt-4 flex flex-col gap-3.5 border-t border-border/50 pt-4">
              {/* Highlighted averages */}
              <div
                className={`grid gap-2 ${termWeightedGpa !== null ? "grid-cols-3" : "grid-cols-2"}`}
              >
                <div className="rounded-xl bg-muted/55 px-3 py-2.5">
                  <div className="truncate text-[11px] text-muted-foreground">
                    {t("grades.weightedAvg")}
                  </div>
                  <div className="mt-0.5 text-base font-bold text-foreground tabular-nums">
                    {gpa?.weightedAvg || "-"}
                  </div>
                </div>
                <div className="rounded-xl bg-muted/55 px-3 py-2.5">
                  <div className="truncate text-[11px] text-muted-foreground">
                    {t("grades.arithmeticAvg")}
                  </div>
                  <div className="mt-0.5 text-base font-bold text-foreground tabular-nums">
                    {gpa?.arithmeticAvg || "-"}
                  </div>
                </div>
                {termWeightedGpa !== null && (
                  <div className="rounded-xl bg-muted/55 px-3 py-2.5">
                    <div className="truncate text-[11px] text-muted-foreground">
                      {t("grades.termWeightedGpa")}
                    </div>
                    <div className="mt-0.5 text-base font-bold text-foreground tabular-nums">
                      {termWeightedGpa}
                    </div>
                  </div>
                )}
              </div>

              {/* Credit progress bar */}
              {totalCredits > 0 && (
                <div className="flex flex-col gap-1.5">
                  <div className="flex h-2 w-full gap-0.5 overflow-hidden rounded-full bg-muted/80">
                    {credits.map((segment) => (
                      <div
                        key={segment.label}
                        className={`${segment.className} first:rounded-l-full last:rounded-r-full`}
                        style={{ width: `${(segment.value / totalCredits) * 100}%` }}
                      />
                    ))}
                  </div>
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span>
                      {t("gpa.totalEarned")}{" "}
                      <span className="font-semibold text-foreground tabular-nums">
                        {totalCredits.toFixed(1)}
                      </span>
                    </span>
                    <div className="flex items-center gap-2.5">
                      {credits.map((segment) => (
                        <span key={segment.label} className="flex items-center gap-1 text-[11px]">
                          <span className={`size-1.5 rounded-full ${segment.className}`} />
                          <span className="tabular-nums">{segment.value}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Detailed breakdown */}
              <div className="flex flex-col divide-y divide-border/50">
                {primaryGpa.mode === "highest" ? (
                  <StatRow label={t("grades.gpaInitial")} value={gpa?.gpaInitial} />
                ) : (
                  <StatRow label={t("grades.gpaHighest")} value={gpa?.gpaHighest} />
                )}
                <StatRow label={t("grades.requiredGpaHighest")} value={gpa?.requiredGpaHighest} />
                <StatRow label={t("grades.degreeGpaInitial")} value={gpa?.degreeGpaInitial} />
                <StatRow label={t("gpa.degreeGpaHighest")} value={gpa?.degreeGpaHighest} />
                <StatRow label={t("grades.degreeWeightedAvg")} value={gpa?.degreeWeightedAvg} />
                <StatRow label={t("gpa.degreeEarned")} value={gpa?.degreeCreditEarned} />
                {credits.map((segment) => (
                  <div
                    key={segment.label}
                    className="flex items-baseline justify-between gap-2 py-2"
                  >
                    <span className="flex items-center gap-1.5 text-[13px] text-muted-foreground">
                      <span className={`size-2 rounded-full ${segment.className}`} />
                      {segment.label}
                    </span>
                    <span className="text-sm font-semibold text-foreground tabular-nums">
                      {segment.value}
                    </span>
                  </div>
                ))}
              </div>

              {gpa?.planName && (
                <p className="text-[11px] text-muted-foreground/80">
                  {[gpa.planName, gpa.studyType].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
