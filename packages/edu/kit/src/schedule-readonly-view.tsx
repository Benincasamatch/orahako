import { useMemo, useState, type ReactNode } from "react"
import { ArrowLeft, ChevronLeft, ChevronRight, Star } from "lucide-react"
import type {
  AcademicScheduleRules,
  ClassPeriod,
  Course,
  CurrentWeek,
  TermCalendar,
} from "@orahako/academic-sdk"
import {
  Badge,
  Button,
  cn,
  ResponsiveModal,
  ResponsiveModalBody,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalHeader,
  ResponsiveModalTitle,
  useIsMobile,
} from "@orahako/ui-primitives"
import { getAcademicClock, resolveAcademicWeek } from "./academic-time"
import { buildCourseColorMap } from "./course-color"
import { ScheduleMobile } from "./schedule-mobile"
import { ScheduleTablet } from "./schedule-tablet"
import { isCourseActiveInWeek, periodIsInUse } from "./schedule-utils"
import type { ScheduleLabels } from "./schedule-view-shared"

export interface ReadonlyScheduleViewText {
  readonly backToList: string
  readonly favoriteAdd: string
  readonly favoriteRemove: string
  readonly weekPrev: string
  readonly weekNext: string
  readonly weekShort: (week: number) => string
  readonly currentWeekBadge: (week: number) => string
  readonly courseDetail: string
  readonly teacher: string
  readonly weeks: string
  readonly sectionsLabel: string
  readonly sectionsRange: (start: number, end: number) => string
  readonly classroom: string
}

export interface ReadonlyScheduleViewProps {
  readonly title: string
  readonly subtitle?: string
  readonly courses: readonly Course[]
  readonly isLoading: boolean
  readonly isFavorite: boolean
  readonly onToggleFavorite: () => void
  readonly snapshot: CurrentWeek | null
  readonly calendar: TermCalendar | undefined
  readonly periods: readonly ClassPeriod[]
  readonly clockTick: number
  readonly timeZone?: string
  readonly scheduleRules?: AcademicScheduleRules
  readonly weekOverride: number | null
  readonly initialWeek?: number
  readonly resetOverrideOnCurrentWeek?: boolean
  readonly onWeekOverrideChange: (week: number | null) => void
  readonly onBack: () => void
  readonly labels: ScheduleLabels
  readonly text: ReadonlyScheduleViewText
  readonly loadingFallback: ReactNode
  readonly emptyFallback: ReactNode
  readonly containerDataAttr?: string
}

/**
 * Shared read-only weekly timetable view with back bar, favorite toggle,
 * week switcher, mobile/tablet schedule grid, and course detail modal.
 */
export function ReadonlyScheduleView({
  title,
  subtitle,
  courses,
  isLoading,
  isFavorite,
  onToggleFavorite,
  snapshot,
  calendar,
  periods: rawPeriods,
  clockTick,
  timeZone,
  scheduleRules,
  weekOverride,
  initialWeek,
  resetOverrideOnCurrentWeek = false,
  onWeekOverrideChange,
  onBack,
  labels,
  text,
  loadingFallback,
  emptyFallback,
  containerDataAttr,
}: ReadonlyScheduleViewProps): ReactNode {
  const isMobile = useIsMobile()
  const effectiveTimeZone = timeZone ?? scheduleRules?.timeZone
  const clock = useMemo(
    () => getAcademicClock(new Date(clockTick), effectiveTimeZone),
    [clockTick, effectiveTimeZone]
  )
  const currentWeek = useMemo(
    () => resolveAcademicWeek(snapshot, calendar, clock.date),
    [snapshot, calendar, clock.date]
  )
  const termStartDate =
    snapshot?.semester && calendar?.semester && snapshot.semester !== calendar.semester
      ? undefined
      : calendar?.startDate
  const periods = useMemo(
    () => rawPeriods.filter(periodIsInUse).sort((a, b) => a.section - b.section),
    [rawPeriods]
  )

  const selectedWeek = weekOverride ?? initialWeek ?? currentWeek?.week ?? 1
  const colorMap = useMemo(() => buildCourseColorMap(courses), [courses])
  const weekCourses = useMemo(
    () => courses.filter((course) => isCourseActiveInWeek(course, selectedWeek)),
    [courses, selectedWeek]
  )
  const [detailCourse, setDetailCourse] = useState<Course | null>(null)
  const isCurrentWeek = currentWeek?.week === selectedWeek

  const shiftWeek = (delta: number): void => {
    const nextWeek = Math.max(1, selectedWeek + delta)
    onWeekOverrideChange(
      resetOverrideOnCurrentWeek && nextWeek === currentWeek?.week ? null : nextWeek
    )
  }

  const detailRows = useMemo(() => {
    if (!detailCourse) return []
    const rows: Array<{ label: string; value: string }> = []
    if (detailCourse.teacher) {
      rows.push({ label: text.teacher, value: detailCourse.teacher })
    }
    if (detailCourse.weeks) {
      rows.push({ label: text.weeks, value: detailCourse.weeks })
    }
    rows.push({
      label: text.sectionsLabel,
      value: text.sectionsRange(detailCourse.startSection, detailCourse.endSection),
    })
    if (detailCourse.classroom) {
      rows.push({ label: text.classroom, value: detailCourse.classroom })
    }
    return rows
  }, [detailCourse, text])

  const dataAttrProps = containerDataAttr ? { [containerDataAttr]: "" } : undefined

  return (
    <div className="flex flex-col gap-3" {...dataAttrProps}>
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onBack}
            aria-label={text.backToList}
          >
            <ArrowLeft className="size-4" />
          </Button>
          <div className="flex min-w-0 flex-col">
            <span className="truncate text-base font-semibold">{title}</span>
            {subtitle && <span className="truncate text-xs text-muted-foreground">{subtitle}</span>}
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onToggleFavorite}
          aria-label={isFavorite ? text.favoriteRemove : text.favoriteAdd}
        >
          <Star
            className={cn(
              "size-4",
              isFavorite ? "fill-amber-400 text-amber-400" : "text-muted-foreground"
            )}
          />
        </Button>
      </div>

      <div className="flex items-center gap-1">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          onClick={() => shiftWeek(-1)}
          aria-label={text.weekPrev}
        >
          <ChevronLeft />
        </Button>
        <span className="min-w-16 text-center text-sm font-medium">
          {text.weekShort(selectedWeek)}
        </span>
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          onClick={() => shiftWeek(1)}
          aria-label={text.weekNext}
        >
          <ChevronRight />
        </Button>
        {isCurrentWeek && <Badge variant="secondary">{text.currentWeekBadge(selectedWeek)}</Badge>}
      </div>

      {isLoading ? (
        loadingFallback
      ) : courses.length === 0 ? (
        emptyFallback
      ) : (
        <div className="flex min-h-[60dvh] flex-col">
          {isMobile ? (
            <ScheduleMobile
              courses={courses}
              colorMap={colorMap}
              periods={periods}
              scheduleRules={scheduleRules}
              currentWeekday={clock.weekday}
              currentWeek={currentWeek}
              weekAnchor={snapshot}
              selectedWeek={selectedWeek}
              termStartDate={termStartDate}
              nowMinutes={clock.minutes}
              labels={labels}
              onPrevWeek={() => shiftWeek(-1)}
              onNextWeek={() => shiftWeek(1)}
              onCourseTap={setDetailCourse}
            />
          ) : (
            <ScheduleTablet
              courses={weekCourses}
              colorMap={colorMap}
              periods={periods}
              scheduleRules={scheduleRules}
              currentWeekday={clock.weekday}
              currentWeek={currentWeek}
              weekAnchor={snapshot}
              selectedWeek={selectedWeek}
              termStartDate={termStartDate}
              nowMinutes={clock.minutes}
              labels={labels}
              onCourseTap={setDetailCourse}
            />
          )}
        </div>
      )}

      <ResponsiveModal
        open={detailCourse !== null}
        onOpenChange={(open) => {
          if (!open) setDetailCourse(null)
        }}
      >
        <ResponsiveModalContent className="sm:max-w-md">
          <ResponsiveModalHeader>
            <ResponsiveModalTitle>{detailCourse?.name}</ResponsiveModalTitle>
            <ResponsiveModalDescription>{text.courseDetail}</ResponsiveModalDescription>
          </ResponsiveModalHeader>
          {detailCourse && (
            <ResponsiveModalBody>
              <div className="flex flex-col gap-2 text-sm">
                {detailRows.map((row) => (
                  <div key={row.label} className="flex items-center justify-between">
                    <span className="text-muted-foreground">{row.label}</span>
                    <span>{row.value}</span>
                  </div>
                ))}
              </div>
            </ResponsiveModalBody>
          )}
        </ResponsiveModalContent>
      </ResponsiveModal>
    </div>
  )
}
