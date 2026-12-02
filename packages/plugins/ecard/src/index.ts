import { CreditCard } from "lucide-react"
import { refreshActiveQueries } from "@orahako/academic-kit"
import { hasSlice, requireSlice } from "@orahako/academic-sdk"
import { definePlugin, PLUGIN_API_VERSION, type PluginManifest } from "@orahako/sdk"
import { createEcardClient } from "./client"
import { ecardDictionary, type EcardDictionary } from "./dictionary"
import {
  EcardHeaderActions,
  EcardPage,
  type EcardHeaderActionsInject,
  type EcardPageInject,
  type EcardPageProps,
} from "./page"
import "./slots"
import type { EcardBalance, EcardSessionStatus } from "./types"
import {
  ECARD_BALANCE_WIDGET_ID,
  EcardSummaryWidget,
  type EcardSummaryWidgetInject,
  type EcardSummaryWidgetProps,
} from "./widget"

export const ECARD_PLUGIN_ID = "orahako.ecard"

const ONE_HOUR_TTL_MS = 1000 * 60 * 60

export type {
  EcardBalance,
  EcardDictionary,
  EcardHeaderActionsInject,
  EcardPageInject,
  EcardPageProps,
  EcardSessionStatus,
  EcardSummaryWidgetInject,
  EcardSummaryWidgetProps,
}

const ecardManifest: PluginManifest = {
  id: ECARD_PLUGIN_ID,
  name: "一卡通余额",
  version: "1.0.0",
  apiVersion: PLUGIN_API_VERSION,
  kind: "feature",
  entry: "index.js",
  description: "校园一卡通余额、卡片状态查询与总览摘要卡片",
  hosts: ["ehall.ysu.edu.cn"],
  inject: ["ui", "slots", "router", "i18n", "provider", "session", "query"],
}

export const ecardPlugin = definePlugin({
  manifest: ecardManifest,
  inject: ["ui", "slots", "router", "i18n", "provider", "session", "query"] as const,
  optionalInject: ["overview"] as const,
  apply(ctx) {
    const { ui, slots, router, i18n, provider, session, query, overview } = ctx
    i18n.register(ecardDictionary)
    let disposed = false

    query.registerPolicy("ecard", { ttl: ONE_HOUR_TTL_MS, persist: false })
    const ecardClient = createEcardClient(session)

    const ecardSource = query.source<EcardSessionStatus, "cas">({
      feature: "ecard",
      slice: "cas",
      enabled: () => {
        const activeProvider = provider.getSnapshot().provider
        return (
          !disposed &&
          session.getSnapshot().isAuthenticated &&
          Boolean(session.getSnapshot().username) &&
          Boolean(session.getSnapshot().credential) &&
          activeProvider?.id === "ysu" &&
          hasSlice(activeProvider, "cas")
        )
      },
      fetcher: (activeProvider) => ecardClient.fetchBalance(requireSlice(activeProvider, "cas")),
    })

    ui.registerPage(
      {
        id: "index",
        route: "ecard",
        title: "一卡通余额",
        titleKey: "ecard.title",
        capability: "cas",
        dictionary: ecardDictionary,
        pullRefresh: { onRefresh: () => refreshActiveQueries(query) },
        inject: (): EcardPageInject => ({
          hooks: {
            session: session.state,
            provider: provider.state,
            ecard: ecardSource,
          },
        }),
      },
      EcardPage
    )

    slots.inject("shell.header.actions", () =>
      slots.register(
        {
          id: "ecard-header-actions",
          slot: "shell.header.actions",
          dictionary: ecardDictionary,
          inject: (): EcardHeaderActionsInject => ({
            hooks: {
              location: router.current,
              session: session.state,
              provider: provider.state,
              ecard: ecardSource,
            },
            pluginId: ECARD_PLUGIN_ID,
          }),
        },
        EcardHeaderActions
      )
    )

    ui.registerNavigation({
      id: "ecard",
      title: "一卡通余额",
      titleKey: "ecard.nav",
      page: "index",
      icon: CreditCard,
      group: "fees",
      capability: "cas",
      order: 10,
    })

    overview?.registerWidget(
      {
        id: ECARD_BALANCE_WIDGET_ID,
        title: "一卡通余额",
        titleKey: "widget.title",
        description: "查看一卡通余额，点击进入详情页。",
        descriptionKey: "widget.description",
        icon: CreditCard,
        region: "summary",
        defaultVisible: false,
        order: 10,
        slice: "cas",
        dictionary: ecardDictionary,
        inject: (): EcardSummaryWidgetInject => ({
          hooks: {
            session: session.state,
            provider: provider.state,
            ecard: ecardSource,
          },
          ecardHref: router.href({ route: "ecard" }),
          openEcard: () => {
            router.push({ route: "ecard" })
          },
        }),
      },
      EcardSummaryWidget
    )

    ctx.effect(() => () => {
      disposed = true
      ecardClient.reset()
    })
  },
})

export default ecardPlugin
