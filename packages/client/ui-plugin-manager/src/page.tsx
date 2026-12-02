import {
  AlertTriangle,
  ArrowRight,
  Check,
  Download,
  Globe,
  Package,
  Palette,
  Puzzle,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Store,
  Trash2,
} from "lucide-react"
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react"
import semver from "semver"
import { toast } from "sonner"
import {
  findAvailableUpdates,
  loadCachedPluginMarket,
  loadPluginMarket,
  selectCompatibleRelease,
  type AvailablePluginUpdate,
  type DerivedComponentProps,
  type InstalledPluginSummary,
  type MarketplaceBundle,
  type MarketplaceIndex,
  type MarketplacePlugin,
  type MarketplacePluginWithdrawn,
  type MarketplaceRelease,
  type ObservableSource,
  type PluginEnvironmentSnapshot,
  type PluginFormFactor,
  type PluginHostPreferenceSnapshot,
  type PluginKind,
  type PluginManagerState,
  type PluginManifest,
  type PluginMarketResult,
  type PluginPlatform,
  type PluginUIServiceSnapshot,
  type SlotComponent,
  type TranslationKeyOf,
} from "@orahako/sdk"
import {
  Badge,
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  GroupedList,
  SettingsSection,
  Skeleton,
  Spinner,
  Switch,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useIsMobile,
} from "@orahako/ui-primitives"
import { groupByPluginCategory, pluginCategory, type PluginCategory } from "./categories"
import type { PluginManagerActivitySnapshot, PluginManagerTab } from "./controller"
import type { PluginsDictionary } from "./dictionary"
import type { PluginManagerPreferencesStore } from "./store"

const AUTO_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000

export interface PluginsPageInject {
  readonly enablePlugin: (id: string) => Promise<void>
  readonly disablePlugin: (id: string) => void
  readonly isProtected: (id: string) => boolean
  readonly refreshPackages: () => Promise<readonly InstalledPluginSummary[]>
  readonly runAction: (id: string, task: () => Promise<unknown>) => Promise<void>
  readonly installPackage: (input: Uint8Array | ArrayBuffer | Blob) => Promise<PluginManifest>
  readonly uninstallPlugin: (id: string) => Promise<void>
  readonly installFromUrl: (
    url: string,
    sha256: string,
    expected: { id: string; version: string; label?: string }
  ) => Promise<PluginManifest>
  readonly applyPluginBundle: (
    pluginIds: readonly string[],
    index: MarketplaceIndex,
    marketBaseUrl: string
  ) => Promise<PluginManifest>
  readonly getMarketUrl: () => string | undefined
  readonly getAppVersion: () => string
  readonly getNativeCapabilities: () => readonly string[]
  readonly getLoadErrors: () => ReadonlyMap<string, string>
  readonly getActiveShell: () => string | undefined
  readonly setActiveShell: (shellId: string | undefined) => void
  readonly getDefaultShell?: () => string | undefined
  readonly getActiveTheme?: () => string | undefined
  readonly setActiveTheme?: (themeId: string | undefined) => void
  readonly openThemeSettings?: () => void
  readonly openPluginDetail?: (id: string) => void
  readonly setActiveTab?: (tab: PluginManagerTab) => void
  readonly isSafeMode: () => boolean
  readonly getPlatform: () => PluginPlatform
  readonly confirmUninstall?: (message: string) => boolean
  readonly registerPullRefresh?: (handler: (() => Promise<void>) | undefined) => void
  readonly hooks: {
    readonly states: ObservableSource<readonly PluginManagerState[]>
    readonly ui: ObservableSource<PluginUIServiceSnapshot>
    readonly environment: ObservableSource<PluginEnvironmentSnapshot>
    readonly preference: ObservableSource<PluginHostPreferenceSnapshot>
    /** Plugin ids with an install in flight, owned by the host so it survives remounts. */
    readonly installing: ObservableSource<readonly string[]>
    /** Plugin-scoped mutation busy state and persisted package summaries. */
    readonly activity: ObservableSource<PluginManagerActivitySnapshot>
  }
}

export type PluginsPageProps = DerivedComponentProps<
  Record<string, never>,
  PluginsDictionary,
  undefined,
  PluginManagerPreferencesStore,
  PluginsPageInject
>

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

const CATEGORY_LABEL_KEYS: Readonly<
  Record<PluginCategory, Extract<TranslationKeyOf<PluginsDictionary>, `category.${string}`>>
> = {
  appearance: "category.appearance",
  campus: "category.campus",
  toybox: "category.toybox",
  academic: "category.academic",
  general: "category.general",
  provider: "category.provider",
  system: "category.system",
}

function isSupportedFeature(
  supportedPlugins: readonly string[] | undefined,
  manifest: Pick<PluginManifest, "id" | "kind" | "required" | "providerIndependent">
): boolean {
  if (manifest.kind !== "feature") return true
  if (manifest.required || manifest.providerIndependent) return true
  return supportedPlugins === undefined || supportedPlugins.includes(manifest.id)
}

interface InstalledRow {
  readonly id: string
  readonly name: string
  readonly version: string
  readonly kind: PluginKind
  readonly categories?: readonly string[]
  readonly formFactors?: readonly PluginFormFactor[]
  readonly required?: boolean
  readonly source: "builtin" | "external"
  readonly protected: boolean
  readonly supported: boolean
  readonly status: string
  readonly error?: string
  readonly withdrawn?: MarketplacePluginWithdrawn
}

function exclusiveFormFactor(
  formFactors?: readonly PluginFormFactor[]
): PluginFormFactor | undefined {
  if (!formFactors || formFactors.length !== 1) return undefined
  return formFactors[0]
}

export const PluginsPage: SlotComponent<PluginsPageProps> = (props) => {
  const {
    t,
    locale,
    useStore,
    actions,
    enablePlugin,
    disablePlugin,
    isProtected,
    refreshPackages,
    runAction,
    installPackage,
    uninstallPlugin,
    installFromUrl,
    applyPluginBundle,
    getMarketUrl,
    getAppVersion,
    getNativeCapabilities,
    getLoadErrors,
    getActiveShell,
    setActiveShell,
    getDefaultShell,
    getActiveTheme,
    setActiveTheme,
    openThemeSettings,
    openPluginDetail,
    setActiveTab: setControllerTab,
    isSafeMode,
    getPlatform,
    confirmUninstall,
    registerPullRefresh,
    useStates,
    useUi,
    useEnvironment,
    usePreference,
  } = props

  const states = useStates()
  const uiSnapshot = useUi()
  const environment = useEnvironment()
  const preference = usePreference()
  const autoCheckUpdates = useStore((s) => s.autoCheckUpdates)
  const lastUpdateCheck = useStore((s) => s.lastUpdateCheck)
  const showSystemPlugins = useStore((s) => s.showSystemPlugins)
  const marketEnabled = preference.marketEnabled ?? false
  const customMarketUrl = preference.customMarketUrl ?? ""
  const [defaultMarketUrl] = useState(() => getMarketUrl())
  const marketUrl = marketEnabled ? customMarketUrl.trim() || defaultMarketUrl : undefined

  const [market, setMarket] = useState<PluginMarketResult | undefined>(() =>
    marketUrl ? loadCachedPluginMarket(marketUrl) : undefined
  )
  // Only show the offline fallback notice when a network request actually failed
  // and fell back to cache — never simply because initial state hydrated from cache.
  const [marketOffline, setMarketOffline] = useState(false)
  const [marketError, setMarketError] = useState<string | undefined>()
  const [checking, setChecking] = useState(false)
  const [fallbackTab, setFallbackTab] = useState<PluginManagerTab>("installed")
  const [pendingInstall, setPendingInstall] = useState<{
    plugin: MarketplacePlugin
    release: MarketplaceRelease
    isUpdate: boolean
  } | null>(null)
  const checkingRef = useRef(false)
  const initialFetchUrlRef = useRef<string | undefined>(undefined)

  const { busyId, packages, activeTab: controllerTab } = props.useActivity()
  const activeTab: PluginManagerTab = setControllerTab ? controllerTab : fallbackTab
  const setActiveTab = (next: PluginManagerTab): void => {
    if (setControllerTab) {
      setControllerTab(next)
    } else {
      setFallbackTab(next)
    }
  }
  const installing = props.useInstalling()
  // Plugin- and host-owned states survive page remounts while actions are in flight.
  const locked = busyId !== null || installing.length > 0
  const platform = getPlatform()
  const isMobile = useIsMobile()
  const currentFormFactor: PluginFormFactor = isMobile ? "mobile" : "desktop"
  const appVersion = getAppVersion()
  const nativeCapabilities = getNativeCapabilities()
  const loadErrors = getLoadErrors()
  const safeMode = isSafeMode()

  const activeShellId = preference.activeShell ?? getActiveShell() ?? getDefaultShell?.()
  const activeThemeId = preference.activeTheme ?? getActiveTheme?.() ?? ""

  const refreshMarket = useCallback(async () => {
    if (checkingRef.current) return
    checkingRef.current = true
    setChecking(true)
    setMarketError(undefined)
    try {
      if (!marketUrl) {
        throw new Error("The active composition does not provide a plugin market")
      }
      const resolved = await loadPluginMarket(marketUrl)
      setMarket(resolved)
      setMarketOffline(resolved.stale)
      if (!resolved.stale) actions.setLastUpdateCheck(Date.now())
    } catch (error) {
      setMarketOffline(false)
      setMarketError(error instanceof Error ? error.message : String(error))
    } finally {
      checkingRef.current = false
      setChecking(false)
    }
  }, [actions, marketUrl])

  useEffect(() => {
    setMarket(marketUrl ? loadCachedPluginMarket(marketUrl) : undefined)
    setMarketOffline(false)
    setMarketError(undefined)
    if (!marketUrl) setActiveTab("installed")
  }, [marketUrl])

  useEffect(() => {
    void refreshPackages().catch((error) => {
      toast.error(error instanceof Error ? error.message : String(error))
    })
    if (!marketUrl) return
    const needsInitialFetch =
      initialFetchUrlRef.current !== marketUrl && !loadCachedPluginMarket(marketUrl)
    const autoCheckDue = autoCheckUpdates && Date.now() - lastUpdateCheck >= AUTO_CHECK_INTERVAL_MS
    if (needsInitialFetch || autoCheckDue) {
      initialFetchUrlRef.current = marketUrl
      void refreshMarket()
    }
  }, [autoCheckUpdates, lastUpdateCheck, marketUrl, refreshMarket, refreshPackages])

  useEffect(() => {
    if (!registerPullRefresh) return
    registerPullRefresh(async () => {
      await Promise.all([
        refreshPackages().catch((error) => {
          toast.error(error instanceof Error ? error.message : String(error))
        }),
        marketUrl ? refreshMarket() : Promise.resolve(),
      ])
    })
    return () => registerPullRefresh(undefined)
  }, [marketUrl, refreshMarket, refreshPackages, registerPullRefresh])

  const askConfirmFormFactor = (
    name: string,
    formFactors?: readonly PluginFormFactor[]
  ): boolean => {
    const exclusive = exclusiveFormFactor(formFactors)
    if (!exclusive || exclusive === currentFormFactor) return true
    const promptText = t(
      exclusive === "desktop" ? "formFactorConfirmDesktop" : "formFactorConfirmMobile",
      { name }
    )
    if (confirmUninstall) return confirmUninstall(promptText)
    if (typeof window !== "undefined" && typeof window.confirm === "function") {
      return window.confirm(promptText)
    }
    return true
  }

  async function executeInstallRelease(
    plugin: MarketplacePlugin,
    release: MarketplaceRelease
  ): Promise<void> {
    if (!marketUrl) return
    await runAction(plugin.id, async () => {
      await installFromUrl(new URL(release.zipUrl, marketUrl).toString(), release.sha256, {
        id: plugin.id,
        version: release.version,
        label: plugin.name,
      })
      toast.success(t("installedSuccess", { name: plugin.name }))
    })
  }

  async function handleInstallRelease(plugin: MarketplacePlugin, isUpdate = false): Promise<void> {
    if (!marketUrl || plugin.withdrawn) return
    const release = selectCompatibleRelease(plugin, appVersion, platform, nativeCapabilities)
    if (!release) return
    if (!askConfirmFormFactor(plugin.name, release.formFactors)) return
    const hasDeclaredHosts = Boolean(release.hosts && release.hosts.length > 0)
    if (hasDeclaredHosts || plugin.trust === "unreviewed") {
      setPendingInstall({ plugin, release, isUpdate })
      return
    }
    await executeInstallRelease(plugin, release)
  }

  async function confirmPendingInstall(): Promise<void> {
    const pending = pendingInstall
    if (!pending) return
    setPendingInstall(null)
    await executeInstallRelease(pending.plugin, pending.release)
  }

  async function handleUpdateAll(updates: readonly AvailablePluginUpdate[]): Promise<void> {
    await runAction("update-all", async () => {
      if (!marketUrl) throw new Error("The active composition does not provide a plugin market")
      for (const update of updates) {
        await installFromUrl(
          new URL(update.release.zipUrl, marketUrl).toString(),
          update.release.sha256,
          { id: update.plugin.id, version: update.release.version, label: update.plugin.name }
        )
      }
      toast.success(t("updatedAll", { count: updates.length }))
    })
  }

  async function handleEnableBundle(bundle: MarketplaceBundle): Promise<void> {
    await runAction(bundle.id, async () => {
      if (!marketUrl) throw new Error("The active composition does not provide a plugin market")
      const resolved = market ?? (await loadPluginMarket(marketUrl))
      setMarket(resolved)
      if (!market) setMarketOffline(resolved.stale)
      await applyPluginBundle(bundle.pluginIds, resolved.index, marketUrl)
      toast.success(t("bundleEnabled", { name: bundle.name }))
    })
  }

  const installedIds = new Set(packages.map((pkg) => pkg.manifest.id))
  const externalOnly = packages.filter(
    (pkg) => !states.some((state) => state.manifest.id === pkg.manifest.id)
  )

  const rows: InstalledRow[] = [
    ...states.map((state): InstalledRow => {
      const source: "builtin" | "external" =
        state.source ?? (installedIds.has(state.manifest.id) ? "external" : "builtin")
      const categories =
        state.manifest.categories ??
        market?.index.plugins.find((entry) => entry.id === state.manifest.id)?.categories
      const marketPlugin = market?.index.plugins.find((entry) => entry.id === state.manifest.id)
      const marketRelease = marketPlugin
        ? selectCompatibleRelease(marketPlugin, appVersion, platform, nativeCapabilities)
        : undefined
      const formFactors = state.manifest.formFactors ?? marketRelease?.formFactors
      const error = state.error ?? loadErrors.get(state.manifest.id)
      return {
        id: state.manifest.id,
        name: state.manifest.name,
        version: state.manifest.version,
        kind: state.manifest.kind,
        ...(categories !== undefined ? { categories } : {}),
        ...(formFactors !== undefined ? { formFactors } : {}),
        ...(state.manifest.required !== undefined ? { required: state.manifest.required } : {}),
        source,
        protected: isProtected(state.manifest.id),
        supported: isSupportedFeature(environment.supportedPlugins, state.manifest),
        status: state.status,
        ...(error !== undefined ? { error } : {}),
        ...(marketPlugin?.withdrawn ? { withdrawn: marketPlugin.withdrawn } : {}),
      }
    }),
    ...externalOnly.map((pkg): InstalledRow => {
      const categories =
        pkg.manifest.categories ??
        market?.index.plugins.find((entry) => entry.id === pkg.manifest.id)?.categories
      const marketPlugin = market?.index.plugins.find((entry) => entry.id === pkg.manifest.id)
      const marketRelease = marketPlugin
        ? selectCompatibleRelease(marketPlugin, appVersion, platform, nativeCapabilities)
        : undefined
      const formFactors = pkg.manifest.formFactors ?? marketRelease?.formFactors
      const error = loadErrors.get(pkg.manifest.id)
      return {
        id: pkg.manifest.id,
        name: pkg.manifest.name,
        version: pkg.manifest.version,
        kind: pkg.manifest.kind,
        ...(categories !== undefined ? { categories } : {}),
        ...(formFactors !== undefined ? { formFactors } : {}),
        ...(pkg.manifest.required !== undefined ? { required: pkg.manifest.required } : {}),
        source: "external",
        protected: isProtected(pkg.manifest.id),
        supported: isSupportedFeature(environment.supportedPlugins, pkg.manifest),
        status: error ? "failed" : "disabled",
        ...(error !== undefined ? { error } : {}),
        ...(marketPlugin?.withdrawn ? { withdrawn: marketPlugin.withdrawn } : {}),
      }
    }),
  ]

  const availableUpdates = market
    ? findAvailableUpdates(
        market.index,
        rows.filter((row) => row.source === "external"),
        appVersion,
        platform,
        nativeCapabilities
      )
    : []

  // External plugins are always visible so users can manage or uninstall anything they installed.
  const visibleRows = showSystemPlugins
    ? rows
    : rows.filter((row) => row.source === "external" || pluginCategory(row) !== "system")

  const installedGroups = groupByPluginCategory(visibleRows).map((group) => ({
    id: group.id,
    plugins: [...group.plugins].sort((left, right) => {
      if (left.source === right.source) return 0
      return left.source === "external" ? -1 : 1
    }),
  }))

  const compatibleMarketPlugins =
    market?.index.plugins.filter(
      (plugin) =>
        pluginCategory(plugin) !== "provider" &&
        (Boolean(plugin.withdrawn) ||
          Boolean(selectCompatibleRelease(plugin, appVersion, platform, nativeCapabilities)))
    ) ?? []
  const marketGroups = groupByPluginCategory(compatibleMarketPlugins)

  const recommendedBundles =
    market?.index.bundles?.filter(
      (bundle) =>
        bundle.schoolId === "*" ||
        (environment.scopeId !== null && bundle.schoolId === environment.scopeId)
    ) ?? []

  const lastCheckText =
    lastUpdateCheck > 0
      ? new Intl.DateTimeFormat(locale === "zh" ? "zh-CN" : "en", {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        }).format(lastUpdateCheck)
      : undefined

  const defaultShellId = getDefaultShell?.()
  const activeShellEntry =
    uiSnapshot.shells.find(
      (shell) =>
        activeShellId !== undefined &&
        (activeShellId === `${shell.pluginId}:${shell.id}` || activeShellId === shell.id)
    ) ?? uiSnapshot.shells[0]
  const activeShellSupportsThemes = activeShellEntry?.supportsThemes === true

  const renderAppearanceAction = (
    pluginId: string,
    status: string,
    pluginName: string,
    formFactors?: readonly PluginFormFactor[]
  ): ReactNode => {
    if (status !== "active") return null

    const pluginShells = uiSnapshot.shells.filter((shell) => shell.pluginId === pluginId)
    if (pluginShells.length > 0) {
      const shell = pluginShells[0]!
      const qualified = `${shell.pluginId}:${shell.id}`
      const isCurrent =
        activeShellId !== undefined && (activeShellId === qualified || activeShellId === shell.id)
      const isDefault = qualified === defaultShellId || shell.id === defaultShellId
      return (
        <Button
          size="sm"
          variant={isCurrent ? "secondary" : "outline"}
          disabled={isCurrent || locked}
          data-plugin-apply-shell={qualified}
          onClick={() => {
            if (!isDefault && !askConfirmFormFactor(pluginName, formFactors)) return
            setActiveShell(isDefault ? undefined : qualified)
          }}
        >
          {isCurrent && <Check data-icon="inline-start" />}
          {t(isCurrent ? "activeShellBadge" : "useShell")}
        </Button>
      )
    }

    if (!activeShellSupportsThemes) return null

    const pluginThemes = uiSnapshot.themes.filter((theme) => theme.pluginId === pluginId)
    if (pluginThemes.length > 1) {
      const anyActive = pluginThemes.some(
        (theme) => activeThemeId === `${theme.pluginId}:${theme.id}` || activeThemeId === theme.id
      )
      return (
        <Button
          size="sm"
          variant={anyActive ? "secondary" : "outline"}
          disabled={locked}
          data-plugin-choose-theme={pluginId}
          onClick={() => openThemeSettings?.()}
        >
          {anyActive ? <Check data-icon="inline-start" /> : <Palette data-icon="inline-start" />}
          {t("chooseTheme")}
        </Button>
      )
    }

    if (pluginThemes.length === 1) {
      const theme = pluginThemes[0]!
      const isDefaultTheme = theme.css.trim().length === 0
      const qualified = isDefaultTheme ? "" : `${theme.pluginId}:${theme.id}`
      const isCurrent = isDefaultTheme
        ? !activeThemeId ||
          activeThemeId === "default" ||
          activeThemeId === `${theme.pluginId}:${theme.id}`
        : activeThemeId === qualified || activeThemeId === theme.id
      return (
        <Button
          size="sm"
          variant={isCurrent ? "secondary" : "outline"}
          disabled={isCurrent || locked}
          data-plugin-apply-theme={qualified || "default"}
          onClick={() => setActiveTheme?.(qualified || undefined)}
        >
          {isCurrent && <Check data-icon="inline-start" />}
          {t(isCurrent ? "activeThemeBadge" : "applyTheme")}
        </Button>
      )
    }

    return null
  }

  const askConfirmUninstall = (name: string): boolean => {
    const promptText = t("uninstallConfirm", { name })
    if (confirmUninstall) return confirmUninstall(promptText)
    if (typeof window !== "undefined" && typeof window.confirm === "function") {
      return window.confirm(promptText)
    }
    return true
  }

  const installedSection = (
    <div className="flex flex-col gap-6">
      {marketUrl && (
        <Card className="py-0">
          <CardContent className="flex flex-col gap-3 p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-medium">{t("updateCheck")}</div>
                <div className="mt-1 text-xs text-muted-foreground">
                  {lastCheckText
                    ? t("lastUpdateCheck", { time: lastCheckText })
                    : t("neverChecked")}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs text-muted-foreground">{t("autoCheckUpdates")}</span>
                <Switch
                  checked={autoCheckUpdates}
                  onCheckedChange={actions.setAutoCheckUpdates}
                  aria-label={t("autoCheckUpdates")}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={checking}
                onClick={() => void refreshMarket()}
              >
                <RefreshCw className={checking ? "animate-spin" : undefined} />
                {t(checking ? "checking" : "checkNow")}
              </Button>
              {availableUpdates.length > 0 && (
                <Button
                  size="sm"
                  disabled={locked}
                  onClick={() => void handleUpdateAll(availableUpdates)}
                >
                  {busyId === "update-all" && <Spinner data-icon="inline-start" />}
                  {busyId === "update-all"
                    ? t("updating")
                    : t("updateAll", { count: availableUpdates.length })}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <section className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Puzzle className="size-4" />
            {t("installed")}
          </h2>
          <label className="inline-flex cursor-pointer items-center gap-2 pr-1 text-sm text-primary">
            <Download className="size-4" />
            {t("sideload")}
            <input
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              disabled={locked}
              onChange={(event) => {
                const file = event.target.files?.[0]
                event.target.value = ""
                if (file) {
                  void runAction("sideload", async () => {
                    const manifest = await installPackage(file)
                    toast.success(t("installedSuccess", { name: manifest.name }))
                  })
                }
              }}
            />
          </label>
        </div>
        <p className="text-xs leading-relaxed text-muted-foreground">{t("trustWarning")}</p>
        {installedGroups.length === 0 ? (
          <Empty>
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Package />
              </EmptyMedia>
              <EmptyTitle>{t("noPlugins")}</EmptyTitle>
            </EmptyHeader>
          </Empty>
        ) : (
          installedGroups.map((group) => (
            <SettingsSection
              key={group.id}
              title={t(CATEGORY_LABEL_KEYS[group.id])}
              data-plugin-group={group.id}
            >
              <GroupedList inset="edge">
                {group.plugins.map((plugin) => {
                  const statusKey = STATUS_KEYS[plugin.status] ?? "disabled"
                  const appearanceAction = renderAppearanceAction(
                    plugin.id,
                    plugin.status,
                    plugin.name,
                    plugin.formFactors
                  )
                  const exclusive = exclusiveFormFactor(plugin.formFactors)
                  return (
                    <div key={plugin.id} className="flex flex-col gap-2.5 px-4 py-3.5">
                      <div className="flex min-w-0 items-center justify-between gap-3">
                        <button
                          type="button"
                          data-plugin-detail={plugin.id}
                          onClick={() => openPluginDetail?.(plugin.id)}
                          className="min-w-0 flex-1 cursor-pointer text-left transition-opacity hover:opacity-80"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-[15px] font-medium text-foreground">
                              {plugin.name}
                            </span>
                            {plugin.withdrawn && (
                              <Badge
                                variant="outline"
                                data-plugin-withdrawn={plugin.id}
                                className="h-4.5 shrink-0 rounded-full border-destructive/35 bg-destructive/10 px-1.5 text-[10px] font-medium text-destructive"
                              >
                                {t("withdrawnBadge")}
                              </Badge>
                            )}
                            {exclusive && (
                              <Badge
                                variant="secondary"
                                className="h-4.5 shrink-0 rounded-full px-1.5 text-[10px] font-normal"
                              >
                                {t(exclusive === "desktop" ? "desktopOnly" : "mobileOnly")}
                              </Badge>
                            )}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
                            <span className="truncate font-mono">v{plugin.version}</span>
                            <span>·</span>
                            <span>{t(plugin.source)}</span>
                            <span>·</span>
                            <span
                              className={
                                plugin.status === "failed" ? "font-medium text-destructive" : ""
                              }
                            >
                              {t(statusKey)}
                            </span>
                          </div>
                        </button>
                        {!plugin.protected && (
                          <Switch
                            checked={
                              plugin.status === "active" ||
                              plugin.status === "starting" ||
                              plugin.status === "waiting"
                            }
                            disabled={
                              locked ||
                              !plugin.supported ||
                              plugin.status === "registered" ||
                              plugin.status === "starting"
                            }
                            onCheckedChange={(enabled) =>
                              void runAction(plugin.id, async () => {
                                if (enabled) await enablePlugin(plugin.id)
                                else disablePlugin(plugin.id)
                              })
                            }
                            aria-label={t("toggle", { name: plugin.name })}
                          />
                        )}
                      </div>
                      {plugin.withdrawn && (
                        <div
                          data-plugin-withdrawn-notice={plugin.id}
                          className="flex flex-col gap-2 rounded-xl bg-amber-500/12 px-3 py-2.5 text-xs text-amber-800 dark:text-amber-200"
                        >
                          <div className="flex items-start gap-2 leading-relaxed">
                            <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                            <span>
                              {t("withdrawnInstalledNotice", { reason: plugin.withdrawn.reason })}
                            </span>
                          </div>
                          {plugin.withdrawn.replacedBy && (
                            <div className="flex justify-end">
                              <Button
                                size="sm"
                                variant="outline"
                                className="h-7 rounded-lg px-2.5 text-xs"
                                data-plugin-replacement={plugin.withdrawn.replacedBy}
                                onClick={() => openPluginDetail?.(plugin.withdrawn!.replacedBy!)}
                              >
                                {t("viewReplacement")}
                                <ArrowRight data-icon="inline-end" className="size-3.5" />
                              </Button>
                            </div>
                          )}
                        </div>
                      )}
                      {plugin.error && (
                        <p className="text-xs break-words text-destructive">{plugin.error}</p>
                      )}
                      {(appearanceAction || plugin.source === "external") && (
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {appearanceAction}
                          {plugin.source === "external" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 rounded-lg px-2.5 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                              disabled={locked}
                              onClick={() => {
                                if (askConfirmUninstall(plugin.name)) {
                                  void runAction(plugin.id, () => uninstallPlugin(plugin.id))
                                }
                              }}
                            >
                              <Trash2 className="size-3.5" />
                              {t("uninstall")}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
              </GroupedList>
            </SettingsSection>
          ))
        )}
      </section>
    </div>
  )

  const marketSection = marketUrl ? (
    <div className="flex flex-col gap-6">
      {recommendedBundles.length > 0 && (
        <SettingsSection title={t("recommendedBundles")}>
          <GroupedList inset="edge">
            {recommendedBundles.map((bundle) => {
              const complete = bundle.pluginIds.every((id) => {
                const row = rows.find((item) => item.id === id)
                return row?.status === "active" || row?.status === "starting"
              })
              const names = bundle.pluginIds
                .map(
                  (id) =>
                    rows.find((row) => row.id === id)?.name ??
                    market?.index.plugins.find((plugin) => plugin.id === id)?.name ??
                    id
                )
                .join(" · ")
              return (
                <div key={bundle.id} className="flex items-center gap-3 px-4 py-3.5">
                  <div className="min-w-0 flex-1">
                    <div className="text-[15px] font-medium text-foreground">{bundle.name}</div>
                    <p className="mt-0.5 text-xs break-words text-muted-foreground">{names}</p>
                  </div>
                  <Button
                    size="sm"
                    disabled={complete || locked}
                    onClick={() => void handleEnableBundle(bundle)}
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
              )
            })}
          </GroupedList>
        </SettingsSection>
      )}

      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between px-1">
          <h2 className="flex items-center gap-2 text-sm font-semibold">
            <Store className="size-4" />
            {t("market")}
          </h2>
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={() => void refreshMarket()}
            aria-label={t("refresh")}
          >
            <RefreshCw className={checking ? "animate-spin" : undefined} />
          </Button>
        </div>
        {marketOffline && (
          <p className="rounded-xl bg-amber-500/12 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300">
            {t("staleMarket")}
          </p>
        )}
        {marketError && <p className="text-sm text-destructive">{marketError}</p>}
        {!market && !marketError && <Skeleton className="h-28 w-full" />}
        {market && compatibleMarketPlugins.length === 0 && (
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
        {marketGroups.map((group) => (
          <SettingsSection
            key={group.id}
            title={t(CATEGORY_LABEL_KEYS[group.id])}
            data-market-group={group.id}
          >
            <GroupedList inset="edge">
              {group.plugins.map((plugin) => {
                const release = selectCompatibleRelease(
                  plugin,
                  appVersion,
                  platform,
                  nativeCapabilities
                )
                if (!release && !plugin.withdrawn) return null
                const installed = rows.find((row) => row.id === plugin.id)
                const hasUpdate = Boolean(
                  installed &&
                  release &&
                  !plugin.withdrawn &&
                  semver.gt(release.version, installed.version)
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
                return (
                  <div key={plugin.id} className="flex flex-col gap-2.5 px-4 py-3.5">
                    <div className="flex items-center gap-3">
                      <div className="min-w-0 flex-1">
                        <button
                          type="button"
                          data-market-detail={plugin.id}
                          onClick={() => openPluginDetail?.(plugin.id)}
                          className="block w-full cursor-pointer text-left transition-opacity hover:opacity-80"
                        >
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-[15px] font-medium text-foreground">
                              {plugin.name}
                            </span>
                            {plugin.trust === "unreviewed" && (
                              <Badge
                                variant="outline"
                                data-plugin-trust="unreviewed"
                                className="h-5 border-amber-500/35 bg-amber-500/12 px-1.5 text-[10px] font-medium text-amber-700 dark:border-amber-400/35 dark:bg-amber-500/15 dark:text-amber-300"
                              >
                                {t("unreviewedBadge")}
                              </Badge>
                            )}
                            {plugin.withdrawn && (
                              <Badge
                                variant="outline"
                                data-plugin-withdrawn={plugin.id}
                                className="h-5 border-destructive/35 bg-destructive/10 px-1.5 text-[10px] font-medium text-destructive"
                              >
                                {t("withdrawnBadge")}
                              </Badge>
                            )}
                            {exclusive && (
                              <Badge variant="secondary" className="h-5 px-1.5 text-[10px]">
                                {t(exclusive === "desktop" ? "desktopOnly" : "mobileOnly")}
                              </Badge>
                            )}
                          </div>
                          <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                            {plugin.summary}
                          </p>
                        </button>
                        <div className="mt-1.5 flex flex-wrap items-center gap-x-1.5 font-mono text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1">
                            {plugin.trust === "verified" && (
                              <span
                                title={t("verifiedTooltip")}
                                aria-label={t("verifiedTooltip")}
                                data-plugin-trust="verified"
                                className="inline-flex items-center text-emerald-600 dark:text-emerald-400"
                              >
                                <ShieldCheck className="size-3.5 shrink-0" aria-hidden="true" />
                              </span>
                            )}
                            <span>{plugin.author}</span>
                          </span>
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
                          {plugin.homepage && (
                            <>
                              <span>·</span>
                              <a
                                href={plugin.homepage}
                                target="_blank"
                                rel="noreferrer"
                                className="font-sans text-primary underline-offset-4 hover:underline"
                              >
                                {t("sourceLink")}
                              </a>
                            </>
                          )}
                        </div>
                      </div>
                      {appearanceAction ?? (
                        <Button
                          size="sm"
                          disabled={
                            locked ||
                            Boolean(plugin.withdrawn) ||
                            (Boolean(installed) && !hasUpdate)
                          }
                          onClick={() => void handleInstallRelease(plugin, hasUpdate)}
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
                      )}
                    </div>
                    {plugin.withdrawn && (
                      <div
                        data-market-withdrawn-notice={plugin.id}
                        className="flex flex-col gap-2 rounded-xl bg-amber-500/12 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
                      >
                        <div className="flex items-start gap-2 leading-relaxed">
                          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                          <span>
                            {t("withdrawnReasonPrefix", { reason: plugin.withdrawn.reason })}
                          </span>
                        </div>
                        {plugin.withdrawn.replacedBy && (
                          <div className="flex justify-end">
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 rounded-lg px-2.5 text-xs"
                              data-plugin-replacement={plugin.withdrawn.replacedBy}
                              onClick={() => openPluginDetail?.(plugin.withdrawn!.replacedBy!)}
                            >
                              {t("viewReplacement")}
                              <ArrowRight data-icon="inline-end" className="size-3.5" />
                            </Button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )
              })}
            </GroupedList>
          </SettingsSection>
        ))}
      </section>
    </div>
  ) : null

  return (
    <div className="flex flex-col gap-6">
      {safeMode && (
        <div className="rounded-2xl bg-amber-500/14 px-4 py-3 text-sm text-amber-800 dark:text-amber-200">
          {t("safeMode")}
        </div>
      )}

      {marketUrl ? (
        <Tabs
          value={activeTab}
          onValueChange={(next) => setActiveTab(next === "market" ? "market" : "installed")}
          className="gap-5"
        >
          <TabsList className="w-full">
            <TabsTrigger value="installed" data-plugin-tab="installed">
              {t("tabInstalled")}
              {availableUpdates.length > 0 && (
                <Badge variant="secondary" className="h-5 rounded-full px-1.5 text-[10px]">
                  {availableUpdates.length}
                </Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="market" data-plugin-tab="market">
              {t("tabMarket")}
            </TabsTrigger>
          </TabsList>
          <TabsContent value="installed" forceMount hidden={activeTab !== "installed"}>
            {activeTab === "installed" ? installedSection : null}
          </TabsContent>
          <TabsContent value="market" forceMount hidden={activeTab !== "market"}>
            {activeTab === "market" ? marketSection : null}
          </TabsContent>
        </Tabs>
      ) : (
        installedSection
      )}

      <Dialog
        open={pendingInstall !== null}
        onOpenChange={(open) => {
          if (!open) setPendingInstall(null)
        }}
      >
        {pendingInstall && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex flex-wrap items-center gap-2">
                <span>
                  {t(pendingInstall.isUpdate ? "updateDialogTitle" : "installDialogTitle", {
                    name: pendingInstall.plugin.name,
                  })}
                </span>
                <span className="font-mono text-xs font-normal text-muted-foreground">
                  v{pendingInstall.release.version}
                </span>
              </DialogTitle>
              <DialogDescription>
                {t(
                  (pendingInstall.release.hosts ?? []).length > 0
                    ? "installDialogHostsDesc"
                    : "installDialogUnreviewedDesc"
                )}
              </DialogDescription>
            </DialogHeader>
            {pendingInstall.plugin.trust === "unreviewed" && (
              <div
                data-install-unreviewed-warning
                className="flex items-start gap-2 rounded-xl bg-amber-500/12 px-3 py-2.5 text-xs leading-relaxed text-amber-800 dark:text-amber-200"
              >
                <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
                <span>{t("unreviewedWarning")}</span>
              </div>
            )}
            {(pendingInstall.release.hosts ?? []).length > 0 && (
              <>
                <ul className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl bg-muted/50 p-3">
                  {(pendingInstall.release.hosts ?? []).map((host) => (
                    <li
                      key={host}
                      className="flex items-center gap-2 font-mono text-xs text-foreground"
                    >
                      <Globe className="size-3.5 shrink-0 text-muted-foreground" />
                      <span className="truncate">{host}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {t("installDialogHostsNote")}
                </p>
              </>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => setPendingInstall(null)}>
                {t("installDialogCancel")}
              </Button>
              <Button disabled={locked} onClick={() => void confirmPendingInstall()}>
                {t(
                  pendingInstall.isUpdate
                    ? "installDialogConfirmUpdate"
                    : "installDialogConfirmInstall"
                )}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  )
}
