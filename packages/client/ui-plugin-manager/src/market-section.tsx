import {
  ChevronRight,
  Compass,
  Cpu,
  Flame,
  FlaskConical,
  GraduationCap,
  Layers,
  Palette,
  Plug,
  Puzzle,
  Search,
  Skull,
  Sparkles,
  Store,
  Tag,
  Wrench,
  X,
  Zap,
} from "lucide-react"
import { useMemo, useState, type ComponentType, type ReactNode } from "react"
import semver from "semver"
import {
  selectCompatibleRelease,
  type MarketplaceBundle,
  type MarketplacePlugin,
  type PluginFormFactor,
  type PluginLocale,
  type PluginMarketResult,
  type PluginPlatform,
  type TranslationKeyOf,
} from "@orahako/sdk"
import {
  Badge,
  Button,
  Card,
  CardContent,
  cn,
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  FilterChips,
  GroupedList,
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  ResponsiveModal,
  ResponsiveModalBody,
  ResponsiveModalContent,
  ResponsiveModalDescription,
  ResponsiveModalFooter,
  ResponsiveModalHeader,
  ResponsiveModalTitle,
  SettingsSection,
  Skeleton,
  Spinner,
  useIsMobile,
} from "@orahako/ui-primitives"
import {
  groupByPluginCategory,
  pluginCategory,
  resolveCategoryIconName,
  resolveCategoryLabel,
  resolvePluginCategories,
  type PluginCategory,
} from "./categories"
import type { PluginsDictionary } from "./dictionary"
import { WithdrawnNotice } from "./shared"

type TranslateFn = (
  key: TranslationKeyOf<PluginsDictionary>,
  params?: Record<string, string | number>
) => string

type StatusKey = Extract<
  TranslationKeyOf<PluginsDictionary>,
  "registered" | "waiting" | "active" | "starting" | "disabled" | "failed"
>

const STATUS_KEYS: Readonly<Record<string, StatusKey>> = {
  registered: "registered",
  waiting: "waiting",
  active: "active",
  starting: "starting",
  disabled: "disabled",
  failed: "failed",
}

const CATEGORY_ICONS: Readonly<Record<string, ComponentType<{ className?: string }>>> = {
  palette: Palette,
  compass: Compass,
  sparkles: Sparkles,
  zap: Zap,
  "graduation-cap": GraduationCap,
  puzzle: Puzzle,
  plug: Plug,
  cpu: Cpu,
  flame: Flame,
  "flask-conical": FlaskConical,
  skull: Skull,
  wrench: Wrench,
  tag: Tag,
}

export interface MarketInstalledLookup {
  readonly id: string
  readonly name: string
  readonly version: string
  readonly status: string
  readonly formFactors?: readonly PluginFormFactor[]
}

export interface MarketSectionProps {
  readonly t: TranslateFn
  readonly locale: PluginLocale
  readonly market: PluginMarketResult | undefined
  readonly marketOffline: boolean
  readonly marketError: string | undefined
  readonly compatiblePlugins: readonly MarketplacePlugin[]
  readonly recommendedBundles: readonly MarketplaceBundle[]
  readonly installedRows: readonly MarketInstalledLookup[]
  readonly appVersion: string
  readonly platform: PluginPlatform
  readonly nativeCapabilities: readonly string[]
  readonly busyId: string | null
  readonly installing: readonly string[]
  readonly locked: boolean
  readonly onInstallRelease: (plugin: MarketplacePlugin, isUpdate: boolean) => void
  readonly onEnableBundle: (bundle: MarketplaceBundle) => void
  readonly onOpenPluginDetail?: (id: string) => void
  readonly renderAppearanceAction: (
    pluginId: string,
    status: string,
    pluginName: string,
    formFactors?: readonly PluginFormFactor[]
  ) => ReactNode
}

function exclusiveFormFactor(
  formFactors?: readonly PluginFormFactor[]
): PluginFormFactor | undefined {
  if (!formFactors || formFactors.length !== 1) return undefined
  return formFactors[0]
}

export function PluginIcon({
  icon,
  category,
  iconName,
  size = "md",
}: {
  readonly icon?: string
  readonly category: PluginCategory
  readonly iconName?: string
  readonly size?: "sm" | "md" | "lg"
}) {
  const [failedSrc, setFailedSrc] = useState<string | undefined>()
  const FallbackIcon =
    CATEGORY_ICONS[iconName ?? resolveCategoryIconName(category) ?? "puzzle"] ?? Puzzle
  const tone =
    category === "system"
      ? "bg-muted/70 text-muted-foreground"
      : "bg-primary/10 text-primary/85 dark:bg-primary/14 dark:text-primary/90"
  const boxSize =
    size === "sm"
      ? "size-8 rounded-lg"
      : size === "lg"
        ? "size-14 rounded-2xl"
        : "size-9 rounded-xl"
  const iconSize = size === "sm" ? "size-4" : size === "lg" ? "size-6" : "size-4.5"

  if (icon && icon !== failedSrc) {
    return (
      // eslint-disable-next-line @next/next/no-img-element -- external plugin icons inside package cannot use next/image
      <img
        src={icon}
        alt=""
        loading="lazy"
        onError={() => setFailedSrc(icon)}
        className={cn(boxSize, "shrink-0 bg-muted/60 object-cover")}
      />
    )
  }

  return (
    <span
      aria-hidden="true"
      className={cn("flex shrink-0 items-center justify-center", boxSize, tone)}
    >
      <FallbackIcon className={iconSize} />
    </span>
  )
}

export function MarketSection(props: MarketSectionProps) {
  const {
    t,
    locale,
    market,
    marketOffline,
    marketError,
    compatiblePlugins,
    recommendedBundles,
    installedRows,
    appVersion,
    platform,
    nativeCapabilities,
    busyId,
    installing,
    locked,
    onInstallRelease,
    onEnableBundle,
    onOpenPluginDetail,
    renderAppearanceAction,
  } = props

  const isMobile = useIsMobile()
  const [searchQuery, setSearchQuery] = useState("")
  const [selectedCategory, setSelectedCategory] = useState<PluginCategory | "all">("all")
  const [activeBundle, setActiveBundle] = useState<MarketplaceBundle | null>(null)
  const [renderedBundle, setRenderedBundle] = useState<MarketplaceBundle | null>(null)

  if (activeBundle !== null && activeBundle !== renderedBundle) {
    setRenderedBundle(activeBundle)
  }

  const installedById = useMemo(
    () => new Map(installedRows.map((row) => [row.id, row])),
    [installedRows]
  )

  const marketById = useMemo(
    () => new Map((market?.index.plugins ?? []).map((plugin) => [plugin.id, plugin])),
    [market]
  )

  const categories = useMemo(() => resolvePluginCategories(market?.index.categories), [market])

  const allCategoryGroups = useMemo(
    () => groupByPluginCategory(compatiblePlugins, categories),
    [compatiblePlugins, categories]
  )

  const effectiveCategory: PluginCategory | "all" =
    selectedCategory === "all" || allCategoryGroups.some((group) => group.id === selectedCategory)
      ? selectedCategory
      : "all"

  const normalizedQuery = searchQuery.trim().toLowerCase()
  const isFiltering = normalizedQuery.length > 0 || effectiveCategory !== "all"

  const categoryChipItems = useMemo(
    () => [
      { value: "all", label: `${t("marketCategoryAll")} ${compatiblePlugins.length}` },
      ...allCategoryGroups.map((group) => ({
        value: group.id,
        label: `${resolveCategoryLabel(group.id, locale, categories)} ${group.plugins.length}`,
      })),
    ],
    [allCategoryGroups, categories, compatiblePlugins.length, locale, t]
  )

  const filteredPlugins = useMemo(() => {
    return compatiblePlugins.filter((plugin) => {
      if (effectiveCategory !== "all" && pluginCategory(plugin, categories) !== effectiveCategory) {
        return false
      }
      if (normalizedQuery) {
        const haystack =
          `${plugin.name}\0${plugin.summary}\0${plugin.author}\0${plugin.id}`.toLowerCase()
        if (!haystack.includes(normalizedQuery)) return false
      }
      return true
    })
  }, [categories, compatiblePlugins, effectiveCategory, normalizedQuery])

  const filteredGroups = useMemo(
    () => groupByPluginCategory(filteredPlugins, categories),
    [categories, filteredPlugins]
  )

  const resetFilters = () => {
    setSearchQuery("")
    setSelectedCategory("all")
  }

  const getBundleStats = (bundle: MarketplaceBundle) => {
    let enabledCount = 0
    for (const id of bundle.pluginIds) {
      const row = installedById.get(id)
      if (row?.status === "active" || row?.status === "starting") {
        enabledCount += 1
      }
    }
    const totalCount = bundle.pluginIds.length
    const complete = totalCount > 0 && enabledCount === totalCount
    const names = bundle.pluginIds
      .map((id) => installedById.get(id)?.name ?? marketById.get(id)?.name ?? id)
      .join(" · ")
    return { enabledCount, totalCount, complete, names }
  }

  const renderPluginContent = (plugin: MarketplacePlugin, inGrid: boolean) => {
    const release = selectCompatibleRelease(plugin, appVersion, platform, nativeCapabilities)
    if (!release && !plugin.withdrawn) return null
    const installed = installedById.get(plugin.id)
    const hasUpdate = Boolean(
      installed && release && !plugin.withdrawn && semver.gt(release.version, installed.version)
    )
    const appearanceAction =
      installed && !hasUpdate
        ? renderAppearanceAction(
            plugin.id,
            installed.status,
            plugin.name,
            release?.formFactors ?? installed.formFactors
          )
        : null
    const exclusive = exclusiveFormFactor(release?.formFactors)
    const isPluginInstalling = installing.includes(plugin.id) || busyId === plugin.id
    const category = pluginCategory(plugin, categories)
    const categoryIconName = resolveCategoryIconName(category, categories)

    const actionControl = appearanceAction ?? (
      <Button
        size="sm"
        disabled={locked || Boolean(plugin.withdrawn) || (Boolean(installed) && !hasUpdate)}
        onClick={() => onInstallRelease(plugin, hasUpdate)}
      >
        {isPluginInstalling && <Spinner data-icon="inline-start" />}
        {t(
          isPluginInstalling
            ? hasUpdate
              ? "updating"
              : "installing"
            : hasUpdate
              ? "update"
              : installed
                ? "installedBadge"
                : "install"
        )}
      </Button>
    )

    const body = (
      <div className={cn("flex flex-col gap-2 px-4 py-3.5", inGrid && "h-full")}>
        <div className="flex items-center gap-3">
          <button
            type="button"
            data-market-detail={plugin.id}
            onClick={() => onOpenPluginDetail?.(plugin.id)}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 text-left transition-opacity hover:opacity-80"
          >
            <PluginIcon icon={plugin.icon} category={category} iconName={categoryIconName} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="truncate text-[15px] leading-snug font-medium text-foreground">
                  {plugin.name}
                </span>
                {plugin.trust === "unreviewed" && (
                  <Badge
                    variant="outline"
                    data-plugin-trust="unreviewed"
                    className="h-4.5 shrink-0 border-amber-500/35 bg-amber-500/12 px-1.5 text-[10px] font-medium text-amber-700 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-300"
                  >
                    {t("unreviewedBadge")}
                  </Badge>
                )}
                {plugin.withdrawn && (
                  <Badge
                    variant="outline"
                    data-plugin-withdrawn={plugin.id}
                    className="h-4.5 shrink-0 border-destructive/35 bg-destructive/10 px-1.5 text-[10px] font-medium text-destructive"
                  >
                    {t("withdrawnBadge")}
                  </Badge>
                )}
                {exclusive && (
                  <Badge variant="secondary" className="h-4.5 shrink-0 px-1.5 text-[10px]">
                    {t(exclusive === "desktop" ? "desktopOnly" : "mobileOnly")}
                  </Badge>
                )}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 font-mono text-xs text-muted-foreground">
                <span className="truncate">{plugin.author}</span>
                {release && (
                  <>
                    <span>·</span>
                    <span>
                      {hasUpdate && installed
                        ? `v${installed.version} → v${release.version}`
                        : `v${release.version}`}
                    </span>
                  </>
                )}
              </div>
            </div>
          </button>
          <div className="shrink-0">{actionControl}</div>
        </div>
        {plugin.summary && (
          <button
            type="button"
            onClick={() => onOpenPluginDetail?.(plugin.id)}
            className="line-clamp-2 w-full cursor-pointer text-left text-xs leading-relaxed text-muted-foreground transition-opacity hover:opacity-80"
          >
            {plugin.summary}
          </button>
        )}
        {plugin.withdrawn && (
          <WithdrawnNotice
            withdrawn={plugin.withdrawn}
            message={t("withdrawnReasonPrefix", { reason: plugin.withdrawn.reason })}
            t={t}
            onOpenReplacement={onOpenPluginDetail}
            className="py-2"
            dataAttr={{ "data-market-withdrawn-notice": plugin.id }}
          />
        )}
      </div>
    )

    if (inGrid) {
      return (
        <Card key={plugin.id} className="py-0">
          <CardContent className="h-full p-0">{body}</CardContent>
        </Card>
      )
    }

    return <div key={plugin.id}>{body}</div>
  }

  const singleBundle = recommendedBundles.length === 1
  const modalBundle = activeBundle ?? renderedBundle
  const modalBundleStats = modalBundle ? getBundleStats(modalBundle) : null

  return (
    <div className="flex flex-col gap-5">
      {market && compatiblePlugins.length > 0 && (
        <div className="flex flex-col gap-3">
          <InputGroup className="h-9 w-full rounded-xl bg-card">
            <InputGroupAddon align="inline-start">
              <Search className="size-4" />
            </InputGroupAddon>
            <InputGroupInput
              type="search"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={t("marketSearchPlaceholder")}
              aria-label={t("marketSearchPlaceholder")}
              data-market-search=""
            />
            {searchQuery.length > 0 && (
              <InputGroupAddon align="inline-end">
                <InputGroupButton
                  size="icon-xs"
                  aria-label={t("marketClearSearch")}
                  data-market-search-clear=""
                  onClick={() => setSearchQuery("")}
                >
                  <X className="size-3.5" />
                </InputGroupButton>
              </InputGroupAddon>
            )}
          </InputGroup>
          {allCategoryGroups.length > 1 && (
            <div
              data-market-category-filter=""
              data-swipe-ignore=""
              className="-mx-1 touch-auto [scrollbar-width:none] overflow-x-auto px-1 py-0.5 [&::-webkit-scrollbar]:hidden"
            >
              <FilterChips
                items={categoryChipItems}
                value={effectiveCategory}
                onChange={(next) => setSelectedCategory(next as PluginCategory | "all")}
                className="flex-nowrap sm:flex-wrap [&>button]:shrink-0"
              />
            </div>
          )}
        </div>
      )}

      {marketOffline && (
        <p className="rounded-xl bg-amber-500/12 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300">
          {t("staleMarket")}
        </p>
      )}
      {marketError && <p className="text-sm text-destructive">{marketError}</p>}
      {!market && !marketError && <Skeleton className="h-28 w-full rounded-2xl" />}

      {!isFiltering && recommendedBundles.length > 0 && (
        <SettingsSection title={t("recommendedBundles")} data-market-bundles="">
          <div
            data-swipe-ignore={singleBundle ? undefined : ""}
            className={
              singleBundle
                ? "block"
                : "-mx-1 flex touch-auto snap-x snap-mandatory [scrollbar-width:none] gap-3 overflow-x-auto px-1 py-0.5 md:mx-0 md:grid md:grid-cols-2 md:overflow-visible md:px-0 md:py-0 [&::-webkit-scrollbar]:hidden"
            }
          >
            {recommendedBundles.map((bundle) => {
              const { enabledCount, totalCount, complete, names } = getBundleStats(bundle)
              return (
                <Card
                  key={bundle.id}
                  data-market-bundle={bundle.id}
                  className={cn(
                    "py-0",
                    singleBundle
                      ? "w-full"
                      : "max-w-[300px] min-w-[260px] shrink-0 snap-start md:max-w-none md:min-w-0"
                  )}
                >
                  <CardContent className="flex h-full flex-col justify-between gap-3 p-4">
                    <button
                      type="button"
                      data-market-bundle-detail={bundle.id}
                      onClick={() => setActiveBundle(bundle)}
                      className="group flex w-full cursor-pointer items-start gap-3 text-left transition-opacity hover:opacity-85"
                    >
                      <span
                        aria-hidden="true"
                        className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary/85 dark:bg-primary/14 dark:text-primary/90"
                      >
                        <Layers className="size-4.5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[15px] font-medium text-foreground">
                            {bundle.name}
                          </span>
                          <Badge
                            variant="secondary"
                            className="h-5 shrink-0 rounded-full px-1.5 text-[10px] font-normal"
                          >
                            {t("bundlePluginCount", { count: totalCount })}
                          </Badge>
                        </div>
                        <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                          {names}
                        </p>
                      </div>
                      <ChevronRight className="mt-0.5 size-4 shrink-0 text-muted-foreground/70 transition-transform group-hover:translate-x-0.5" />
                    </button>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-xs text-muted-foreground">
                        {t("bundleEnabledProgress", {
                          enabled: enabledCount,
                          total: totalCount,
                        })}
                      </span>
                      <Button
                        size="sm"
                        disabled={complete || locked}
                        onClick={() => onEnableBundle(bundle)}
                      >
                        {busyId === bundle.id && <Spinner data-icon="inline-start" />}
                        {t(
                          busyId === bundle.id
                            ? "bundleWorking"
                            : complete
                              ? "bundleComplete"
                              : "enableBundle"
                        )}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )
            })}
          </div>
        </SettingsSection>
      )}

      {market && compatiblePlugins.length === 0 && (
        <Empty>
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Store />
            </EmptyMedia>
            <EmptyTitle>{t("noMarket")}</EmptyTitle>
            <EmptyDescription>{t("noMarketDesc")}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      )}

      {market && compatiblePlugins.length > 0 && filteredGroups.length === 0 && (
        <Empty data-market-empty-filter="">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Search />
            </EmptyMedia>
            <EmptyTitle>{t("marketNoMatches")}</EmptyTitle>
            <EmptyDescription>{t("marketNoMatchesDesc")}</EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button size="sm" variant="outline" onClick={resetFilters}>
              {t("marketResetFilters")}
            </Button>
          </EmptyContent>
        </Empty>
      )}

      {filteredGroups.map((group) => (
        <SettingsSection
          key={group.id}
          title={resolveCategoryLabel(group.id, locale, categories)}
          data-market-group={group.id}
        >
          {isMobile ? (
            <GroupedList inset="edge">
              {group.plugins.map((plugin) => renderPluginContent(plugin, false))}
            </GroupedList>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {group.plugins.map((plugin) => renderPluginContent(plugin, true))}
            </div>
          )}
        </SettingsSection>
      ))}

      <ResponsiveModal
        open={activeBundle !== null}
        onOpenChange={(open) => {
          if (!open) setActiveBundle(null)
        }}
      >
        {modalBundle && modalBundleStats && (
          <ResponsiveModalContent className="sm:max-w-md" data-market-bundle-modal={modalBundle.id}>
            <ResponsiveModalHeader>
              <ResponsiveModalTitle>{modalBundle.name}</ResponsiveModalTitle>
              <ResponsiveModalDescription>
                {t("bundleDetailDesc", { count: modalBundleStats.totalCount })}
              </ResponsiveModalDescription>
            </ResponsiveModalHeader>
            <ResponsiveModalBody>
              <GroupedList inset="icon">
                {modalBundle.pluginIds.map((pluginId) => {
                  const installed = installedById.get(pluginId)
                  const marketPlugin = marketById.get(pluginId)
                  const name = installed?.name ?? marketPlugin?.name ?? pluginId
                  const summary = marketPlugin?.summary
                  const category = marketPlugin
                    ? pluginCategory(marketPlugin, categories)
                    : "general"
                  const categoryIconName = resolveCategoryIconName(category, categories)
                  const statusLabel = installed
                    ? t(STATUS_KEYS[installed.status] ?? "disabled")
                    : t("bundlePluginNotInstalled")
                  const isActive =
                    installed?.status === "active" || installed?.status === "starting"

                  return (
                    <button
                      key={pluginId}
                      type="button"
                      data-bundle-plugin-item={pluginId}
                      onClick={() => {
                        setActiveBundle(null)
                        onOpenPluginDetail?.(pluginId)
                      }}
                      className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left transition-colors active:bg-muted/60"
                    >
                      <PluginIcon
                        icon={marketPlugin?.icon}
                        category={category}
                        iconName={categoryIconName}
                        size="sm"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="truncate text-[15px] font-medium text-foreground">
                            {name}
                          </span>
                          <Badge
                            variant={isActive ? "secondary" : "outline"}
                            className="h-4.5 shrink-0 rounded-full px-1.5 text-[10px] font-normal"
                          >
                            {statusLabel}
                          </Badge>
                        </div>
                        {summary && (
                          <p className="mt-0.5 line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                            {summary}
                          </p>
                        )}
                      </div>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" />
                    </button>
                  )
                })}
              </GroupedList>
            </ResponsiveModalBody>
            <ResponsiveModalFooter>
              <Button
                disabled={modalBundleStats.complete || locked}
                onClick={() => onEnableBundle(modalBundle)}
              >
                {busyId === modalBundle.id && <Spinner data-icon="inline-start" />}
                {t(
                  busyId === modalBundle.id
                    ? "bundleWorking"
                    : modalBundleStats.complete
                      ? "bundleComplete"
                      : "enableBundle"
                )}
              </Button>
            </ResponsiveModalFooter>
          </ResponsiveModalContent>
        )}
      </ResponsiveModal>
    </div>
  )
}
