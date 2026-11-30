import { useEffect, useMemo, useState } from "react"
import { Clock, FilePenLine, School } from "lucide-react"
import { toast } from "sonner"
import { formatTimeRange } from "@orahako/academic-kit"
import type {
  MakeupExamBatch,
  MakeupExamCourse,
  MakeupExamSignupInput,
  QuerySnapshot,
} from "@orahako/academic-sdk"
import type { DerivedComponentProps, ObservableSource, SlotComponent } from "@orahako/sdk"
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  FilterChips,
  GroupedList,
  LoadingCards,
  Skeleton,
  Spinner,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useErrorToast,
  ValidatingList,
} from "@orahako/ui-primitives"
import type { MakeupExamsDictionary } from "./dictionary"
import type { MakeupCourseFilter } from "./query-source"

export interface MakeupExamsPageInject {
  readonly hooks: {
    readonly batches: ObservableSource<QuerySnapshot<MakeupExamBatch[]>>
    readonly courses: ObservableSource<QuerySnapshot<MakeupExamCourse[]>>
  }
  readonly selectCourseFilter: (filter: MakeupCourseFilter) => void
  readonly signupMakeupExam: (input: MakeupExamSignupInput) => Promise<void>
}

export type MakeupExamsPageProps = DerivedComponentProps<
  Record<string, never>,
  MakeupExamsDictionary,
  undefined,
  undefined,
  MakeupExamsPageInject
>

export const MakeupExamsPage: SlotComponent<MakeupExamsPageProps> = (props) => {
  const { t } = props
  const batchesQuery = props.useBatches()
  const coursesQuery = props.useCourses()

  const [selectedBatchId, setSelectedBatchId] = useState<string | undefined>(undefined)
  const [tab, setTab] = useState<"available" | "registered">("available")
  const [signupTarget, setSignupTarget] = useState<MakeupExamCourse | null>(null)
  const [signingUp, setSigningUp] = useState(false)

  const batches = useMemo(() => batchesQuery.data ?? [], [batchesQuery.data])
  const effectiveBatchId = selectedBatchId ?? batches[0]?.batchId

  useEffect(() => {
    if (!selectedBatchId && batches.length > 0) {
      setSelectedBatchId(batches[0]!.batchId)
    }
  }, [batches, selectedBatchId])

  const { selectCourseFilter } = props
  useEffect(() => {
    selectCourseFilter({
      batchId: effectiveBatchId,
      registered: tab === "registered",
    })
  }, [effectiveBatchId, tab, selectCourseFilter])

  const courses = coursesQuery.data ?? []

  useErrorToast(batchesQuery.error ?? undefined)
  useErrorToast(coursesQuery.error ?? undefined)

  async function handleSignupConfirm(): Promise<void> {
    const targetBatchId = signupTarget?.batchId ?? effectiveBatchId
    if (!signupTarget?.taskId || !targetBatchId) return
    setSigningUp(true)
    try {
      await props.signupMakeupExam({
        taskId: signupTarget.taskId,
        batchId: targetBatchId,
      })
      toast.success(t("makeupExams.signupSuccess"))
      setSignupTarget(null)
    } catch (err) {
      const message = err instanceof Error ? err.message : ""
      toast.error(message || t("updating"))
    } finally {
      setSigningUp(false)
    }
  }

  const selectedBatch = batches.find((batch) => batch.batchId === effectiveBatchId)
  const loading =
    batchesQuery.isLoading ||
    batchesQuery.isRefreshing ||
    (coursesQuery.isLoading && courses.length === 0)

  if (batchesQuery.isLoading && batches.length === 0) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-24" />
        <Skeleton className="h-10" />
        <LoadingCards className="h-28" />
      </div>
    )
  }

  return (
    <div data-page="makeup-exams" className="flex flex-col gap-6">
      {batches.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("makeupExams.noBatch")}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <FilterChips
            items={batches.map((batch) => ({ value: batch.batchId, label: batch.name }))}
            value={effectiveBatchId}
            onChange={setSelectedBatchId}
          />
          {selectedBatch && (
            <div className="flex flex-col gap-1.5 text-sm text-muted-foreground">
              {(selectedBatch.signupStart || selectedBatch.signupEnd) && (
                <div className="flex items-center gap-2">
                  <Clock className="size-4 shrink-0" />
                  <span>
                    {t("makeupExams.signupWindow")}:{" "}
                    {formatTimeRange(selectedBatch.signupStart, selectedBatch.signupEnd)}
                  </span>
                </div>
              )}
              <div className="flex gap-2">
                <Badge variant="outline">
                  {t("makeupExams.availableCount", {
                    count: selectedBatch.availableCount,
                  })}
                </Badge>
                <Badge variant="outline">
                  {t("makeupExams.registeredCount", {
                    count: selectedBatch.registeredCount,
                  })}
                </Badge>
              </div>
            </div>
          )}
        </div>
      )}

      {batches.length > 0 && (
        <Tabs
          value={tab}
          onValueChange={(val) => {
            if (val === "available" || val === "registered") {
              setTab(val)
            }
          }}
          className="gap-4"
        >
          <TabsList className="w-full">
            <TabsTrigger value="available">{t("makeupExams.availableTab")}</TabsTrigger>
            <TabsTrigger value="registered">{t("makeupExams.registeredTab")}</TabsTrigger>
          </TabsList>

          <TabsContent value={tab} className="mt-0">
            {loading && courses.length === 0 ? (
              <LoadingCards className="h-28" />
            ) : courses.length === 0 ? (
              <EmptyState
                title={
                  tab === "available" ? t("makeupExams.noAvailable") : t("makeupExams.noRegistered")
                }
              />
            ) : (
              <ValidatingList validating={coursesQuery.isRefreshing}>
                <GroupedList inset="edge">
                  {courses.map((course, idx) => {
                    const meta = [course.code, course.examSeq].filter(Boolean).join(" · ")
                    const metrics = [
                      course.credit ? `${t("makeupExams.credit")}: ${course.credit}` : "",
                      course.hours ? `${t("makeupExams.hours")}: ${course.hours}` : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")
                    return (
                      <div
                        key={`${course.taskId || course.code || course.name}-${idx}`}
                        data-makeup-course={course.name}
                        className="flex flex-col gap-1.5 px-4 py-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div className="text-[15px] leading-snug font-semibold text-foreground">
                              {course.name}
                            </div>
                            {meta && (
                              <div className="mt-0.5 text-xs text-muted-foreground">{meta}</div>
                            )}
                          </div>
                          {course.status && (
                            <Badge
                              variant={tab === "registered" ? "default" : "secondary"}
                              className="shrink-0"
                            >
                              {course.status}
                            </Badge>
                          )}
                        </div>
                        <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                          {metrics && <span>{metrics}</span>}
                          {course.department && (
                            <span className="inline-flex items-center gap-1.5">
                              <School className="size-3.5 shrink-0" />
                              {course.department}
                            </span>
                          )}
                          {(course.signupStart || course.signupEnd) && (
                            <span className="inline-flex items-center gap-1.5 tabular-nums">
                              <Clock className="size-3.5 shrink-0" />
                              {formatTimeRange(course.signupStart, course.signupEnd)}
                            </span>
                          )}
                          {course.note && (
                            <span className="inline-flex items-center gap-1.5">
                              <FilePenLine className="size-3.5 shrink-0" />
                              {course.note}
                            </span>
                          )}
                        </div>
                        {tab === "available" &&
                          course.taskId &&
                          (course.batchId || effectiveBatchId) && (
                            <Button
                              type="button"
                              size="sm"
                              data-makeup-signup-trigger={course.taskId}
                              className="mt-1 self-start"
                              onClick={() => setSignupTarget(course)}
                            >
                              {t("makeupExams.signup")}
                            </Button>
                          )}
                      </div>
                    )
                  })}
                </GroupedList>
              </ValidatingList>
            )}
          </TabsContent>
        </Tabs>
      )}

      <Dialog
        open={signupTarget !== null}
        onOpenChange={(open) => {
          if (!open && !signingUp) setSignupTarget(null)
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{t("makeupExams.signupTitle")}</DialogTitle>
            <DialogDescription>
              {t("makeupExams.signupDesc", { name: signupTarget?.name ?? "" })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={signingUp}
              onClick={() => setSignupTarget(null)}
            >
              {t("makeupExams.cancel")}
            </Button>
            <Button
              type="button"
              data-makeup-signup-confirm=""
              onClick={() => void handleSignupConfirm()}
              disabled={signingUp}
            >
              {signingUp && <Spinner data-icon="inline-start" />}
              {t("makeupExams.signup")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
