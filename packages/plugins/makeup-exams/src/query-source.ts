import { createParameterizedQueryController } from "@orahako/academic-kit"
import type { MakeupExamCourse, QuerySnapshot } from "@orahako/academic-sdk"
import type { ObservableSource } from "@orahako/sdk"

export interface MakeupCourseFilter {
  readonly batchId: string | undefined
  readonly registered: boolean
}

export interface MakeupCourseQueryController {
  readonly source: ObservableSource<QuerySnapshot<MakeupExamCourse[]>>
  getFilter(): MakeupCourseFilter
  setFilter(next: MakeupCourseFilter): void
  refresh(): Promise<MakeupExamCourse[] | undefined>
  dispose(): void
}

function sameFilter(left: MakeupCourseFilter, right: MakeupCourseFilter): boolean {
  return left.batchId === right.batchId && left.registered === right.registered
}

export function createMakeupCourseQueryController(
  buildSource: (filter: MakeupCourseFilter) => ObservableSource<QuerySnapshot<MakeupExamCourse[]>>
): MakeupCourseQueryController {
  const controller = createParameterizedQueryController<MakeupCourseFilter, MakeupExamCourse[]>(
    { batchId: undefined, registered: false },
    buildSource,
    { equals: sameFilter }
  )
  return {
    source: controller.source,
    getFilter: controller.getParams,
    setFilter: controller.setParams,
    refresh: controller.refresh,
    dispose: controller.dispose,
  }
}
