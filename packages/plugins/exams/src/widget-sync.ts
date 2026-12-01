import {
  buildExamWidgetSnapshot,
  createParameterizedQueryController,
  getAcademicClock,
  getExamStartTime,
} from "@orahako/academic-kit"
import type { Exam, QuerySnapshot } from "@orahako/academic-sdk"
import type { ObservableSource, PluginWidgetService, WidgetSnapshot } from "@orahako/sdk"

export const EXAM_WIDGET_IDS = ["exam", "exam-compact"] as const
export type ExamWidgetId = (typeof EXAM_WIDGET_IDS)[number]

export const DEFAULT_EXAM_SYNC_REMINDER_HOURS = 24

export function computeExamDayDiff(
  exam: Exam,
  now: Date = new Date(),
  timeZone?: string
): number | null {
  const startDate = getExamStartTime(exam, timeZone)
  if (!startDate) return null
  const todayMs = Date.parse(getAcademicClock(now, timeZone).date)
  const targetMs = Date.parse(getAcademicClock(startDate, timeZone).date)
  if (Number.isNaN(todayMs) || Number.isNaN(targetMs)) return null
  return Math.round((targetMs - todayMs) / 86_400_000)
}

export async function syncExamWidgetSnapshots(
  widgets: PluginWidgetService,
  exams: readonly Exam[],
  syncReminderHours = DEFAULT_EXAM_SYNC_REMINDER_HOURS
): Promise<void> {
  const built = buildExamWidgetSnapshot(exams)
  const snapshot: WidgetSnapshot = { exams: built.exams }
  const settings = { syncReminderHours }
  await Promise.allSettled(
    EXAM_WIDGET_IDS.map((widgetId) => widgets.update(widgetId, snapshot, settings))
  )
}

export async function clearExamWidgetSnapshots(widgets: PluginWidgetService): Promise<void> {
  await Promise.allSettled(EXAM_WIDGET_IDS.map((widgetId) => widgets.clear(widgetId)))
}

export interface ParameterizedExamQueryController {
  readonly source: ObservableSource<QuerySnapshot<Exam[]>>
  readonly term: ObservableSource<string>
  setTerm(nextTerm: string): void
  refresh(): Promise<Exam[] | undefined>
  dispose(): void
}

export function createParameterizedExamQueryController(
  buildSource: (term: string) => ObservableSource<QuerySnapshot<Exam[]>>
): ParameterizedExamQueryController {
  const controller = createParameterizedQueryController<string, Exam[]>("", buildSource)
  return {
    source: controller.source,
    term: controller.params,
    setTerm: controller.setParams,
    refresh: controller.refresh,
    dispose: controller.dispose,
  }
}

/**
 * Wraps an unfiltered exam `ObservableSource` so cached hydrations and fresh
 * query resolutions automatically sync home-screen exam widgets when active.
 */
export function observeExamQueryForWidgets(
  rawSource: ObservableSource<QuerySnapshot<Exam[]>>,
  onSuccess: (exams: readonly Exam[]) => void
): ObservableSource<QuerySnapshot<Exam[]>> {
  let lastSyncedRef: readonly Exam[] | undefined

  const checkSnapshot = (snap: QuerySnapshot<Exam[]>): void => {
    if (snap.data !== undefined && snap.data !== lastSyncedRef) {
      lastSyncedRef = snap.data
      onSuccess(snap.data)
    }
  }

  return {
    getSnapshot: () => rawSource.getSnapshot(),
    subscribe: (listener) => {
      const unsub = rawSource.subscribe(() => {
        checkSnapshot(rawSource.getSnapshot())
        listener()
      })
      checkSnapshot(rawSource.getSnapshot())
      return unsub
    },
  }
}
