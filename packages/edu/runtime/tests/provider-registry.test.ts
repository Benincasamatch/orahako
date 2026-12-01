import { describe, expect, it, vi } from "vitest"
import {
  defineSchoolProvider,
  isProviderError,
  ProviderError,
  ProviderErrorCode,
  type SchoolProvider,
} from "@orahako/academic-sdk"
import { PluginRuntime } from "@orahako/kernel"
import { Context, definePlugin, PLUGIN_API_VERSION, type PluginManifest } from "@orahako/sdk"
import { ProviderPluginRegistry, providerRegistryRuntimePlugin } from "../src"

function makeProvider(id: string, name = id): SchoolProvider {
  return defineSchoolProvider({
    id,
    name,
    timeZone: "Asia/Shanghai",
    slices: {},
    initialize: async () => {},
    reset: async () => {},
    logout: async () => {},
    dispose: async () => {},
    relogin: async () => true,
  })
}

function makeManifest(id: string, overrides: Partial<PluginManifest> = {}): PluginManifest {
  return {
    id,
    name: id,
    version: "1.0.0",
    apiVersion: PLUGIN_API_VERSION,
    kind: "provider",
    entry: "index.js",
    ...overrides,
  }
}

describe("ProviderPluginRegistry & providerRegistryRuntimePlugin", () => {
  it("registers providers, lists school ids, notifies subscribers, and rejects unknown schools", () => {
    const registry = new ProviderPluginRegistry()
    const events: string[] = []
    const unsubscribe = registry.subscribe((schoolId) => events.push(schoolId))

    expect(registry.listProviders()).toEqual([])
    expect(registry.hasProvider("ysu")).toBe(false)

    expect(() => registry.createProvider("ysu")).toThrow(ProviderError)
    try {
      registry.createProvider("ysu")
    } catch (err) {
      expect(isProviderError(err)).toBe(true)
      if (isProviderError(err)) {
        expect(err.code).toBe(ProviderErrorCode.FEATURE_NOT_SUPPORTED)
        expect(err.status).toBe(501)
      }
    }

    expect(() => registry.registerProvider("", () => makeProvider("bad"))).toThrow(
      "non-empty school id"
    )

    const ysu = makeProvider("ysu", "Yanshan University")
    const disposeYsu = registry.registerProvider("ysu", () => ysu)
    expect(registry.hasProvider("ysu")).toBe(true)
    expect(registry.listProviders()).toEqual(["ysu"])
    expect(registry.createProvider("ysu")).toBe(ysu)
    expect(events).toEqual(["ysu"])

    disposeYsu()
    expect(registry.hasProvider("ysu")).toBe(false)
    expect(registry.listProviders()).toEqual([])
    expect(events).toEqual(["ysu", "ysu"])

    unsubscribe()
    registry.registerProvider("zmu", () => makeProvider("zmu"))
    expect(events).toEqual(["ysu", "ysu"])
  })

  it("replaces older registration on same schoolId and prevents stale disposers from revoking newer ones", () => {
    const registry = new ProviderPluginRegistry()
    const v1 = makeProvider("ysu", "YSU v1")
    const v2 = makeProvider("ysu", "YSU v2")

    const disposeV1 = registry.registerProvider("ysu", () => v1)
    expect(registry.createProvider("ysu")).toBe(v1)

    const disposeV2 = registry.registerProvider("ysu", () => v2)
    expect(registry.createProvider("ysu")).toBe(v2)

    // Stale disposer from v1 must be a safe no-op!
    disposeV1()
    expect(registry.hasProvider("ysu")).toBe(true)
    expect(registry.createProvider("ysu")).toBe(v2)

    // Active disposer revokes v2 cleanly and is idempotent
    disposeV2()
    disposeV2()
    expect(registry.hasProvider("ysu")).toBe(false)
  })

  it("captures contributing plugin's scoped Context and auto-revokes on plugin stop", async () => {
    const runtime = new PluginRuntime()
    runtime.register(providerRegistryRuntimePlugin, "builtin")
    await runtime.startAndWait(providerRegistryRuntimePlugin.manifest.id)

    let factoryReceivedCtx: Context | undefined

    const contributorA = definePlugin({
      manifest: makeManifest("school.ysu"),
      inject: ["providers"],
      apply(ctx) {
        ctx.providers.registerProvider("ysu", (factoryCtx) => {
          factoryReceivedCtx = factoryCtx
          return makeProvider("ysu", "YSU A")
        })
      },
    })

    const contributorB = definePlugin({
      manifest: makeManifest("school.ysu.override"),
      inject: ["providers"],
      apply(ctx) {
        ctx.providers.registerProvider("ysu", () => makeProvider("ysu", "YSU B"))
      },
    })

    const consumerSpy = vi.fn()
    const consumer = definePlugin({
      manifest: makeManifest("app.consumer", { kind: "runtime" }),
      inject: ["providers"],
      apply(ctx) {
        ctx.providers.subscribe(consumerSpy)
      },
    })

    runtime.register(consumer, "builtin")
    runtime.register(contributorA, "builtin")
    runtime.register(contributorB, "external")

    await runtime.startAndWait(consumer.manifest.id)
    await runtime.startAndWait(contributorA.manifest.id)

    const providersRoot = runtime.context.get("providers")!
    const createdA = providersRoot.createProvider("ysu")
    expect(createdA.name).toBe("YSU A")
    expect(factoryReceivedCtx).toBeDefined()
    expect(factoryReceivedCtx).not.toBe(runtime.context)
    expect(consumerSpy).toHaveBeenCalledWith("ysu")

    // Starting contributorB replaces "ysu"; stopping contributorA must NOT revoke contributorB!
    await runtime.startAndWait(contributorB.manifest.id)
    expect(providersRoot.createProvider("ysu").name).toBe("YSU B")

    runtime.stop(contributorA.manifest.id)
    expect(providersRoot.hasProvider("ysu")).toBe(true)
    expect(providersRoot.createProvider("ysu").name).toBe("YSU B")

    // Stopping contributorB revokes "ysu"
    runtime.stop(contributorB.manifest.id)
    expect(providersRoot.hasProvider("ysu")).toBe(false)

    runtime.dispose()
  })

  it("extends providers and runs relogin handlers with automatic plugin-scope cleanup", async () => {
    const runtime = new PluginRuntime()
    runtime.register(providerRegistryRuntimePlugin, "builtin")
    await runtime.startAndWait(providerRegistryRuntimePlugin.manifest.id)

    const basePlugin = definePlugin({
      manifest: makeManifest("school.ysu.base"),
      inject: ["providers"],
      apply(ctx) {
        ctx.providers.registerProvider("ysu", () => makeProvider("ysu", "YSU Base"))
      },
    })

    const extensionPlugin = definePlugin({
      manifest: makeManifest("school.ysu.ext", { kind: "feature" }),
      inject: ["providers"],
      apply(ctx) {
        ctx.providers.extendProvider("ysu", (provider) => ({
          ...provider,
          name: `${provider.name} + Ext`,
        }))
        ctx.providers.registerReloginHandler("ysu", async () => ({
          credential: { schoolId: "ysu", credential: "renewed-tgc", username: "20230001" },
          artifacts: { externalSession: "renewed-session" },
        }))
      },
    })

    const failingReloginPlugin = definePlugin({
      manifest: makeManifest("school.ysu.fail-relogin", { kind: "feature" }),
      inject: ["providers"],
      apply(ctx) {
        ctx.providers.registerReloginHandler("ysu", async () => {
          throw new Error("transient network error")
        })
      },
    })

    const notifications: string[] = []
    const providersRoot = runtime.context.get("providers")!
    providersRoot.subscribe((schoolId) => notifications.push(schoolId))

    runtime.register(basePlugin, "builtin")
    runtime.register(failingReloginPlugin, "external")
    runtime.register(extensionPlugin, "external")

    await runtime.startAndWait(basePlugin.manifest.id)
    expect(providersRoot.createProvider("ysu").name).toBe("YSU Base")

    await runtime.startAndWait(failingReloginPlugin.manifest.id)
    await runtime.startAndWait(extensionPlugin.manifest.id)
    expect(providersRoot.createProvider("ysu").name).toBe("YSU Base + Ext")
    expect(notifications).toEqual(["ysu", "ysu"])

    // Failing handler is skipped; subsequent handler succeeds.
    const provider = providersRoot.createProvider("ysu")
    const renewed = await providersRoot.runReloginHandlers("ysu", provider)
    expect(renewed).toEqual({
      credential: { schoolId: "ysu", credential: "renewed-tgc", username: "20230001" },
      artifacts: { externalSession: "renewed-session" },
    })

    // Stopping extensionPlugin revokes both the extender and relogin handler.
    runtime.stop(extensionPlugin.manifest.id)
    expect(providersRoot.createProvider("ysu").name).toBe("YSU Base")
    expect(notifications).toEqual(["ysu", "ysu", "ysu"])
    expect(await providersRoot.runReloginHandlers("ysu", provider)).toBeNull()

    runtime.dispose()
  })
})
