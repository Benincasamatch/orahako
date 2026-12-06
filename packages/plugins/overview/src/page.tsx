import { useEffect, useState, type ReactNode } from "react"
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  EyeOff,
  LayoutDashboard,
  RotateCcw,
  SlidersHorizontal,
  UserRound,
} from "lucide-react"
import {
  createDefaultOverviewLayout,
  moveOverviewWidget,
  normalizeOverviewLayout,
  partitionOverviewDesktopContent,
  pluginOverviewWidgetId,
  setOverviewWidgetColumn,
  type DynamicOverviewWidget,
  type OverviewDesktopColumn,
  type OverviewLayout,
  type OverviewWidgetId,
} from "@orahako/academic-kit"
import {
  hasSlice,
  supportsPlugin,
  type AcademicSliceKey,
  type OverviewWidgetContribution,
  type ProviderRuntimeSnapshot,
  type SchoolProvider,
} from "@orahako/academic-sdk"
import type {
  DerivedComponentProps,
  ObservableSource,
  PluginLocale,
  SlotComponent,
} from "@orahako/sdk"
import {
  Button,
  cn,
  type CSSCustomProperties,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  Skeleton,
  Switch,
  useIsMobile,
} from "@orahako/ui-primitives"
import { AddLibrary, DesktopColumnSelector, type ResolvedWidgetMeta } from "./editor"
import { overviewWidgetSlotKey } from "./registry"
import "./slots"
import type { OverviewDictionary, OverviewLayoutStoreInstance } from "./store"

export const OVERVIEW_PAGE_CHILDREN = {
  "overview.widget": { kind: "keyed" },
} as const

export const OVERVIEW_PROFILE_WIDGET_ID = "profile"
export const OVERVIEW_WEEK_SUMMARY_WIDGET_ID = "week-summary"

export function isWidgetSupportedByProvider(
  widget: OverviewWidgetContribution,
  provider: SchoolProvider | null
): boolean {
  if (!widget.providerIndependent && !supportsPlugin(provider?.supportedPlugins, widget.pluginId)) {
    return false
  }
  if (widget.slice !== undefined && !hasSlice(provider, widget.slice)) {
    return false
  }
  if (
    widget.capability !== undefined &&
    !hasSlice(provider, widget.capability as AcademicSliceKey)
  ) {
    return false
  }
  return true
}

export interface OverviewPageInject {
  readonly hooks: {
    readonly layoutHydrated: ObservableSource<boolean>
    readonly widgets: ObservableSource<readonly OverviewWidgetContribution[]>
    readonly provider: ObservableSource<ProviderRuntimeSnapshot>
  }
  readonly pluginId: string
  readonly resolveWidgetTitle: (widget: OverviewWidgetContribution, locale: PluginLocale) => string
  readonly resolveWidgetMeta: (
    widget: OverviewWidgetContribution,
    locale: PluginLocale
  ) => ResolvedWidgetMeta
  readonly openSettings: () => void
}

export type OverviewPageProps = DerivedComponentProps<
  Record<string, never>,
  OverviewDictionary,
  typeof OVERVIEW_PAGE_CHILDREN,
  OverviewLayoutStoreInstance,
  OverviewPageInject
>

export const OverviewPage: SlotComponent<OverviewPageProps> = (props) => {
  const { t, locale, useStore, actions, renderSlot } = props
  const hydrated = props.useLayoutHydrated()
  const widgets = props.useWidgets()
  const providerSnap = props.useProvider()
  const storedLayout = useStore((s) => s.overviewLayout)
  const compact = useIsMobile()
  const [editMode, setEditMode] = useState(false)
  const [draft, setDraft] = useState<OverviewLayout | null>(null)

  const isDesktopEditing = !compact && editMode

  useEffect(() => {
    if (isDesktopEditing) {
      setDraft(storedLayout)
    } else {
      setDraft(null)
    }
  }, [isDesktopEditing, storedLayout])

  if (!hydrated) {
    return (
      <div className="flex flex-col gap-3" role="status" aria-label={t("layout.loading")}>
        <Skeleton className="h-8 w-32" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }

  const activeProvider = providerSnap.provider
  const available = widgets.filter((widget) => isWidgetSupportedByProvider(widget, activeProvider))

  const dynamicWidgets: DynamicOverviewWidget[] = available.map((widget) => ({
    id: pluginOverviewWidgetId(widget.pluginId, widget.id),
    region: widget.region,
    defaultVisible: widget.defaultVisible,
    ...(widget.wide === true ? { defaultWide: true } : {}),
  }))

  const contributionMap = new Map<OverviewWidgetId, OverviewWidgetContribution>()
  const metaById = new Map<OverviewWidgetId, ResolvedWidgetMeta>()
  for (const widget of available) {
    const id = pluginOverviewWidgetId(widget.pluginId, widget.id)
    contributionMap.set(id, widget)
    metaById.set(id, props.resolveWidgetMeta(widget, locale))
  }

  const activeSourceLayout = isDesktopEditing && draft ? draft : storedLayout
  const effective = normalizeOverviewLayout(activeSourceLayout, dynamicWidgets)
  const profileLayoutId = pluginOverviewWidgetId(props.pluginId, OVERVIEW_PROFILE_WIDGET_ID)

  const updateDraft = (updater: (current: OverviewLayout) => OverviewLayout) => {
    setDraft((current) => updater(normalizeOverviewLayout(current ?? storedLayout, dynamicWidgets)))
  }

  let profileId: OverviewWidgetId | null = null
  const summary: Array<{
    readonly id: OverviewWidgetId
    readonly title: string
    readonly node: ReactNode
  }> = []
  const content: Array<{
    readonly id: OverviewWidgetId
    readonly title: string
    readonly column: OverviewDesktopColumn
    readonly node: ReactNode
  }> = []

  for (const item of effective.items) {
    if (!item.visible) continue
    const contribution = contributionMap.get(item.id)
    if (!contribution) continue
    if (item.id === profileLayoutId && !effective.profileVisible) {
      continue
    }

    const slotKey = overviewWidgetSlotKey(contribution.pluginId, contribution.id)
    if (item.id === profileLayoutId) {
      profileId = item.id
      continue
    }

    const rendered = renderSlot("overview.widget", {}, { key: slotKey })
    const title = props.resolveWidgetTitle(contribution, locale)
    if (contribution.region === "summary") {
      summary.push({ id: item.id, title, node: rendered })
    } else {
      content.push({
        id: item.id,
        title,
        column: item.column ?? "auto",
        node: rendered,
      })
    }
  }

  const showFallback =
    !isDesktopEditing && profileId === null && summary.length === 0 && content.length === 0

  const singleInlineSummary = summary.length === 1 && profileId !== null

  const inlineSummaries =
    summary.length > 0 ? (
      singleInlineSummary ? (
        <div data-overview-inline="pill" className="shrink-0 pr-2.5 text-right">
          <div
            key={summary[0].id}
            data-overview-widget={summary[0].id}
            className="min-w-0 [&_[data-overview-summary-item]]:items-end"
          >
            {summary[0].node}
          </div>
        </div>
      ) : (
        <div
          data-overview-inline=""
          className="grid divide-x divide-border/60 py-1"
          style={{ gridTemplateColumns: `repeat(${Math.min(3, summary.length)}, minmax(0, 1fr))` }}
        >
          {summary.map(({ id, node }, index) => (
            <div
              key={id}
              data-overview-widget={id}
              className={cn("min-w-0 px-3", index === 0 && "pl-0")}
            >
              {node}
            </div>
          ))}
        </div>
      )
    ) : null

  const profileNode = profileId
    ? {
        id: profileId,
        node: renderSlot(
          "overview.widget",
          { children: compact ? inlineSummaries : undefined },
          { key: overviewWidgetSlotKey(props.pluginId, OVERVIEW_PROFILE_WIDGET_ID) }
        ),
      }
    : null

  const summaryGridStyle: CSSCustomProperties = {
    "--summary-columns": summary.length === 4 ? 2 : summary.length,
  }

  const desktopSegments = partitionOverviewDesktopContent(content, effective.items, dynamicWidgets)

  const renderDesktopContentEntry = (
    entry: (typeof content)[number],
    indexInAll: number,
    isFullWidth: boolean
  ) => {
    const first = indexInAll === 0
    const last = indexInAll === content.length - 1
    if (!isDesktopEditing) {
      return (
        <section
          key={entry.id}
          aria-label={entry.title}
          data-overview-widget={entry.id}
          data-overview-column={isFullWidth ? "full" : entry.column}
          className="min-w-0 empty:hidden"
        >
          {entry.node}
        </section>
      )
    }

    return (
      <section
        key={entry.id}
        aria-label={entry.title}
        data-overview-widget={entry.id}
        data-overview-column={isFullWidth ? "full" : entry.column}
        className="flex min-w-0 flex-col gap-2 rounded-2xl bg-primary/[0.025] p-2.5 ring-1 ring-primary/25"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <span className="truncate text-xs font-medium text-foreground">{entry.title}</span>
          <div className="flex flex-wrap items-center gap-1.5">
            <DesktopColumnSelector
              value={entry.column}
              compact
              t={t}
              onChange={(column) =>
                updateDraft((current) => setOverviewWidgetColumn(current, entry.id, column))
              }
            />
            <div className="flex items-center gap-0.5">
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className="size-7 text-muted-foreground"
                disabled={first}
                aria-label={t("layout.moveUp", { title: entry.title })}
                onClick={() => {
                  const prev = content[indexInAll - 1]
                  if (prev) {
                    updateDraft((current) =>
                      moveOverviewWidget(current, entry.id, prev.id, dynamicWidgets)
                    )
                  }
                }}
              >
                <ArrowUp className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className="size-7 text-muted-foreground"
                disabled={last}
                aria-label={t("layout.moveDown", { title: entry.title })}
                onClick={() => {
                  const next = content[indexInAll + 1]
                  if (next) {
                    updateDraft((current) =>
                      moveOverviewWidget(current, entry.id, next.id, dynamicWidgets)
                    )
                  }
                }}
              >
                <ArrowDown className="size-3.5" />
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                className="size-7 text-muted-foreground hover:text-destructive"
                aria-label={t("layout.hide", { title: entry.title })}
                onClick={() =>
                  updateDraft((current) => ({
                    ...current,
                    items: current.items.map((item) =>
                      item.id === entry.id ? { ...item, visible: false } : item
                    ),
                  }))
                }
              >
                <EyeOff className="size-3.5" />
              </Button>
            </div>
          </div>
        </div>
        {entry.node}
      </section>
    )
  }

  const contentIndexById = new Map(content.map((entry, idx) => [entry.id, idx]))

  return (
    <div data-overview-root="" className="flex min-w-0 flex-col gap-5 md:gap-4">
      {isDesktopEditing && (
        <div
          data-overview-diy-bar=""
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-card/90 p-3 shadow-xs ring-1 ring-primary/20 backdrop-blur-md"
        >
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-muted/60 px-3 py-1.5 text-xs font-medium text-foreground">
              <UserRound className="size-3.5 text-muted-foreground" />
              <span>{t("layout.profile")}</span>
              <Switch
                checked={effective.profileVisible}
                aria-label={t("layout.profile")}
                onCheckedChange={(checked) =>
                  updateDraft((current) => ({
                    ...current,
                    profileVisible: checked,
                    items: current.items.map((item) =>
                      item.id === profileLayoutId ? { ...item, visible: checked } : item
                    ),
                  }))
                }
              />
            </label>
            <AddLibrary
              layout={effective}
              profileLayoutId={profileLayoutId}
              metaById={metaById}
              t={t}
              onAdd={(id) =>
                updateDraft((current) => ({
                  ...current,
                  items: current.items.map((item) =>
                    item.id === id ? { ...item, visible: true } : item
                  ),
                }))
              }
            />
            <span className="hidden text-xs text-muted-foreground xl:inline">
              {t("layout.editBannerHint")}
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="size-9 rounded-xl text-muted-foreground"
              aria-label={t("layout.reset")}
              title={t("layout.reset")}
              onClick={() => setDraft(createDefaultOverviewLayout(dynamicWidgets))}
            >
              <RotateCcw className="size-4" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-9 rounded-xl text-muted-foreground"
              onClick={() => setEditMode(false)}
            >
              {t("layout.cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              className="h-9 rounded-xl"
              onClick={() => {
                actions.setOverviewLayout(effective)
                setEditMode(false)
              }}
            >
              <Check className="size-4" />
              {t("layout.save")}
            </Button>
          </div>
        </div>
      )}

      {compact ? (
        <div className="flex min-w-0 flex-col gap-3">
          {profileNode && (
            <div data-overview-widget={profileNode.id} className="min-w-0">
              {profileNode.node}
            </div>
          )}
          {!profileNode && inlineSummaries}
        </div>
      ) : (
        (profileNode !== null || summary.length > 0) && (
          <div
            className={cn(
              "grid gap-4",
              profileNode !== null &&
                summary.length === 1 &&
                "lg:grid-cols-[minmax(0,2fr)_minmax(15rem,1fr)]",
              profileNode !== null &&
                summary.length >= 2 &&
                "lg:grid-cols-[minmax(16rem,1.1fr)_minmax(0,1.9fr)]"
            )}
          >
            {profileNode && (
              <div data-overview-widget={profileNode.id} className="min-w-0 [&>*]:h-full">
                {profileNode.node}
              </div>
            )}
            {summary.length > 0 && (
              <div
                className="grid grid-cols-2 gap-3 xl:grid-cols-[repeat(var(--summary-columns),minmax(0,1fr))]"
                style={summaryGridStyle}
              >
                {summary.map(({ id, title, node }, index) => {
                  const oddLast = summary.length % 2 === 1 && index === summary.length - 1
                  return (
                    <div
                      key={id}
                      data-overview-widget={id}
                      className={cn(
                        "min-w-0",
                        !isDesktopEditing && "[&>*]:h-full",
                        isDesktopEditing &&
                          "flex flex-col gap-1.5 rounded-2xl bg-primary/[0.025] p-2 ring-1 ring-primary/25",
                        oddLast && "col-span-2 xl:col-span-1"
                      )}
                    >
                      {isDesktopEditing && (
                        <div className="flex items-center justify-between gap-1 px-1">
                          <span className="truncate text-xs font-medium text-foreground">
                            {title}
                          </span>
                          <div className="flex items-center gap-0.5">
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              className="size-6 text-muted-foreground"
                              disabled={index === 0}
                              aria-label={t("layout.moveUp", { title })}
                              onClick={() => {
                                const prev = summary[index - 1]
                                if (prev) {
                                  updateDraft((current) =>
                                    moveOverviewWidget(current, id, prev.id, dynamicWidgets)
                                  )
                                }
                              }}
                            >
                              <ArrowLeft className="size-3" />
                            </Button>
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              className="size-6 text-muted-foreground"
                              disabled={index === summary.length - 1}
                              aria-label={t("layout.moveDown", { title })}
                              onClick={() => {
                                const next = summary[index + 1]
                                if (next) {
                                  updateDraft((current) =>
                                    moveOverviewWidget(current, id, next.id, dynamicWidgets)
                                  )
                                }
                              }}
                            >
                              <ArrowRight className="size-3" />
                            </Button>
                            <Button
                              type="button"
                              size="icon-sm"
                              variant="ghost"
                              className="size-6 text-muted-foreground hover:text-destructive"
                              aria-label={t("layout.hide", { title })}
                              onClick={() =>
                                updateDraft((current) => ({
                                  ...current,
                                  items: current.items.map((item) =>
                                    item.id === id ? { ...item, visible: false } : item
                                  ),
                                }))
                              }
                            >
                              <EyeOff className="size-3" />
                            </Button>
                          </div>
                        </div>
                      )}
                      {node}
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        )
      )}

      {!compact && !isDesktopEditing && !showFallback && (
        <div className="-my-1 hidden items-center justify-end md:flex">
          <Button
            type="button"
            data-overview-customize-btn=""
            size="sm"
            variant="ghost"
            className="h-7 gap-1.5 rounded-lg px-2 text-xs text-muted-foreground hover:text-foreground"
            onClick={() => setEditMode(true)}
          >
            <SlidersHorizontal className="size-3.5" />
            <span>{t("layout.editModeBtn")}</span>
          </Button>
        </div>
      )}

      {content.length > 0 &&
        (compact ? (
          <div data-overview-content="" className="grid grid-cols-1 items-start gap-4">
            {content.map(({ id, title, node }) => (
              <section
                key={id}
                aria-label={title}
                data-overview-widget={id}
                className="min-w-0 empty:hidden"
              >
                {node}
              </section>
            ))}
          </div>
        ) : (
          <div data-overview-content="" className="flex flex-col gap-4">
            {desktopSegments.map((segment, segIndex) =>
              segment.kind === "full" ? (
                renderDesktopContentEntry(
                  segment.entry,
                  contentIndexById.get(segment.entry.id) ?? 0,
                  true
                )
              ) : (
                <div
                  key={`lanes-${segIndex}`}
                  className="grid grid-cols-1 items-start gap-4 xl:grid-cols-2"
                >
                  <div data-overview-lane="left" className="flex min-w-0 flex-col gap-4">
                    {segment.left.map((entry) =>
                      renderDesktopContentEntry(entry, contentIndexById.get(entry.id) ?? 0, false)
                    )}
                  </div>
                  <div data-overview-lane="right" className="flex min-w-0 flex-col gap-4">
                    {segment.right.map((entry) =>
                      renderDesktopContentEntry(entry, contentIndexById.get(entry.id) ?? 0, false)
                    )}
                  </div>
                </div>
              )
            )}
          </div>
        ))}

      {showFallback && (
        <div data-overview-fallback="">
          <Empty className="py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <LayoutDashboard />
              </EmptyMedia>
              <EmptyTitle>{t("layout.empty")}</EmptyTitle>
              <EmptyDescription>{t("layout.emptyDescription")}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={props.openSettings}>{t("settingsTitle")}</Button>
              <Button
                variant="outline"
                onClick={() =>
                  actions.setOverviewLayout(createDefaultOverviewLayout(dynamicWidgets))
                }
              >
                <RotateCcw data-icon="inline-start" />
                {t("layout.reset")}
              </Button>
            </EmptyContent>
          </Empty>
        </div>
      )}
    </div>
  )
}
