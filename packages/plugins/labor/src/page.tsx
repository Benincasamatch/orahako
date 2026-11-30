import type { ReactNode } from "react"
import { Clock, MapPin, ScrollText, User } from "lucide-react"
import { formatTimeRange } from "@orahako/academic-kit"
import type {
  EnrollableActivity,
  LaborRecord,
  LaborSummary,
  QuerySnapshot,
} from "@orahako/academic-sdk"
import {
  defineStore,
  type DerivedComponentProps,
  type ObservableSource,
  type SlotComponent,
  type Translator,
} from "@orahako/sdk"
import {
  Badge,
  Card,
  CardContent,
  cn,
  EmptyState,
  GroupedList,
  LoadingCards,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useErrorToast,
  ValidatingList,
} from "@orahako/ui-primitives"
import type { LaborDictionary } from "./dictionary"

export type LaborTab = "records" | "activities"

export interface LaborUiState {
  readonly tab: LaborTab
}

function isLaborTab(value: string): value is LaborTab {
  return value === "records" || value === "activities"
}

export const laborUiStore = defineStore({
  init: (): LaborUiState => ({
    tab: "records",
  }),
  actions: {
    setTab(ctx, tab: string) {
      if (!isLaborTab(tab)) return
      ctx.set((prev) => (prev.tab === tab ? prev : { tab }))
    },
  },
})

export type LaborUiStoreInstance = ReturnType<typeof laborUiStore.create>

export interface LaborPageInject {
  readonly hooks: {
    readonly summary: ObservableSource<QuerySnapshot<LaborSummary>>
    readonly records: ObservableSource<QuerySnapshot<LaborRecord[]>>
    readonly activities: ObservableSource<QuerySnapshot<EnrollableActivity[]>>
  }
}

export type LaborPageProps = DerivedComponentProps<
  Record<string, never>,
  LaborDictionary,
  undefined,
  LaborUiStoreInstance,
  LaborPageInject
>

function RecordsPanel({
  useRecords,
  t,
}: {
  readonly useRecords: LaborPageProps["useRecords"]
  readonly t: Translator<LaborDictionary>
}): ReactNode {
  const recordsQuery = useRecords()
  const records = recordsQuery.data ?? []
  useErrorToast(recordsQuery.error ?? undefined)

  if ((recordsQuery.isLoading || recordsQuery.isRefreshing) && records.length === 0) {
    return <LoadingCards className="h-28" />
  }
  if (records.length === 0) {
    return <EmptyState title={t("labor.noRecords")} />
  }

  return (
    <ValidatingList validating={recordsQuery.isRefreshing}>
      <GroupedList inset="edge">
        {records.map((record, idx) => {
          const rangeText = formatTimeRange(record.timeStart, record.timeEnd)
          const meta = [record.term, record.category].filter(Boolean).join(" · ")
          return (
            <div
              key={`${record.name}-${record.timeStart ?? idx}`}
              className="flex flex-col gap-1.5 px-4 py-3.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[15px] leading-snug font-semibold text-foreground">
                      {record.name}
                    </span>
                    {record.enrollType && (
                      <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                        {record.enrollType}
                      </Badge>
                    )}
                  </div>
                  {meta && <div className="mt-0.5 text-xs text-muted-foreground">{meta}</div>}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {record.hours !== undefined && (
                    <span className="text-base leading-none font-bold text-foreground tabular-nums">
                      {record.hours}
                      <span className="ml-0.5 text-xs font-normal text-muted-foreground">
                        {t("labor.hoursUnit")}
                      </span>
                    </span>
                  )}
                  {record.status && (
                    <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                      {record.status}
                    </Badge>
                  )}
                </div>
              </div>
              {(record.teacher || rangeText) && (
                <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                  {rangeText && (
                    <span className="inline-flex items-center gap-1.5 tabular-nums">
                      <Clock className="size-3.5 shrink-0" />
                      {rangeText}
                    </span>
                  )}
                  {record.teacher && (
                    <span className="inline-flex items-center gap-1.5">
                      <User className="size-3.5 shrink-0" />
                      {record.teacher}
                    </span>
                  )}
                </div>
              )}
            </div>
          )
        })}
      </GroupedList>
    </ValidatingList>
  )
}

function ActivitiesPanel({
  useActivities,
  t,
}: {
  readonly useActivities: LaborPageProps["useActivities"]
  readonly t: Translator<LaborDictionary>
}): ReactNode {
  const activitiesQuery = useActivities()
  const activities = activitiesQuery.data ?? []
  useErrorToast(activitiesQuery.error ?? undefined)

  if ((activitiesQuery.isLoading || activitiesQuery.isRefreshing) && activities.length === 0) {
    return <LoadingCards className="h-28" />
  }
  if (activities.length === 0) {
    return <EmptyState title={t("labor.noActivities")} />
  }

  return (
    <ValidatingList validating={activitiesQuery.isRefreshing}>
      <GroupedList inset="edge">
        {activities.map((activity, idx) => {
          const activityTime = formatTimeRange(activity.timeStart, activity.timeEnd)
          const enrollWindow = formatTimeRange(activity.enrollStart, activity.enrollEnd)
          const meta = [activity.category, activity.department].filter(Boolean).join(" · ")
          return (
            <div
              key={`${activity.name}-${activity.timeStart ?? idx}`}
              className="flex flex-col gap-1.5 px-4 py-3.5"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] leading-snug font-semibold text-foreground">
                    {activity.name}
                  </div>
                  {meta && <div className="mt-0.5 text-xs text-muted-foreground">{meta}</div>}
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  {activity.hours !== undefined && (
                    <span className="text-base leading-none font-bold text-foreground tabular-nums">
                      {activity.hours}
                      <span className="ml-0.5 text-xs font-normal text-muted-foreground">
                        {t("labor.hoursUnit")}
                      </span>
                    </span>
                  )}
                  {activity.isEnrolled && (
                    <Badge variant="default" className="h-5 px-1.5 text-[10px]">
                      {t("labor.enrolled")}
                    </Badge>
                  )}
                </div>
              </div>
              <div className="flex flex-col gap-1 text-xs text-muted-foreground">
                {activityTime && (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <Clock className="size-3.5 shrink-0" />
                    {t("labor.activityTime")}: {activityTime}
                  </span>
                )}
                {activity.location && (
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="size-3.5 shrink-0" />
                    {activity.location}
                  </span>
                )}
                {enrollWindow && (
                  <span className="inline-flex items-center gap-1.5 tabular-nums">
                    <ScrollText className="size-3.5 shrink-0" />
                    {t("labor.enrollWindow")}: {enrollWindow}
                  </span>
                )}
                {activity.operation && (
                  <p className="text-muted-foreground/80">{activity.operation}</p>
                )}
              </div>
            </div>
          )
        })}
      </GroupedList>
    </ValidatingList>
  )
}

export const LaborPage: SlotComponent<LaborPageProps> = (props) => {
  const { t, useStore, actions, useSummary, useRecords, useActivities } = props
  const tab = useStore((s) => s.tab)

  const summaryQuery = useSummary()
  const summary = summaryQuery.data
  useErrorToast(summaryQuery.error ?? undefined)

  return (
    <div className="flex flex-col gap-6" data-labor-page="">
      <Card>
        <CardContent className="py-4">
          {summaryQuery.isLoading && !summary ? (
            <div className="flex gap-8">
              <LoadingCards count={1} className="h-12 w-24" />
              <LoadingCards count={1} className="h-12 w-24" />
            </div>
          ) : summary ? (
            <div
              className={cn(
                "flex gap-8 transition-opacity",
                summaryQuery.isRefreshing && "opacity-50"
              )}
            >
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">{t("labor.totalHours")}</span>
                <span className="text-2xl font-semibold tabular-nums">
                  {summary.totalHours ?? "-"}
                  <span className="ml-1 text-sm font-normal text-muted-foreground">
                    {t("labor.hoursUnit")}
                  </span>
                </span>
              </div>
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">{t("labor.totalCredits")}</span>
                <span className="text-2xl font-semibold tabular-nums">
                  {summary.totalCredits ?? "-"}
                </span>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Tabs value={tab} onValueChange={actions.setTab}>
        <TabsList className="w-full">
          <TabsTrigger value="records">{t("labor.recordsTab")}</TabsTrigger>
          <TabsTrigger value="activities">{t("labor.activitiesTab")}</TabsTrigger>
        </TabsList>

        <TabsContent value="records" className="mt-4">
          <RecordsPanel useRecords={useRecords} t={t} />
        </TabsContent>
        <TabsContent value="activities" className="mt-4">
          <ActivitiesPanel useActivities={useActivities} t={t} />
        </TabsContent>
      </Tabs>
    </div>
  )
}
