import {
  ProviderError,
  ProviderErrorCode,
  type ProviderExtender,
  type ProviderFactory,
  type ProviderRegistryService,
  type ProviderReloginHandler,
  type ProviderReloginResult,
  type SchoolProvider,
} from "@orahako/academic-sdk"
import {
  Context,
  definePlugin,
  PLUGIN_API_VERSION,
  PLUGIN_SERVICE_SCOPE,
  trackPluginRegistration,
  type PluginManifest,
  type ScopedPluginService,
} from "@orahako/sdk"

interface ProviderEntry {
  readonly id: string
  readonly factory: ProviderFactory
  readonly context: Context
}

interface ProviderExtenderEntry {
  readonly extender: ProviderExtender
  readonly context: Context
}

interface ProviderReloginEntry {
  readonly handler: ProviderReloginHandler
  readonly context: Context
}

export class ProviderPluginRegistry
  implements ProviderRegistryService, ScopedPluginService<ProviderRegistryService>
{
  private readonly entries = new Map<string, ProviderEntry>()
  private readonly extenders = new Map<string, ProviderExtenderEntry[]>()
  private readonly reloginHandlers = new Map<string, ProviderReloginEntry[]>()
  private readonly listeners = new Set<(schoolId: string) => void>()
  private readonly fallbackContext: Context

  constructor(fallbackContext: Context = new Context()) {
    this.fallbackContext = fallbackContext
  }

  [PLUGIN_SERVICE_SCOPE](ctx: Context, _manifest: PluginManifest): ProviderRegistryService {
    return {
      registerProvider: (schoolId, factory) =>
        trackPluginRegistration(ctx, () => this.addProvider(schoolId, factory, ctx)),
      extendProvider: (schoolId, extender) =>
        trackPluginRegistration(ctx, () => this.addExtender(schoolId, extender, ctx)),
      registerReloginHandler: (schoolId, handler) =>
        trackPluginRegistration(ctx, () => this.addReloginHandler(schoolId, handler, ctx)),
      runReloginHandlers: this.runReloginHandlers,
      hasProvider: this.hasProvider,
      listProviders: this.listProviders,
      createProvider: this.createProvider,
      subscribe: this.subscribe,
    }
  }

  registerProvider = (schoolId: string, factory: ProviderFactory): (() => void) => {
    return this.addProvider(schoolId, factory, this.fallbackContext)
  }

  extendProvider = (schoolId: string, extender: ProviderExtender): (() => void) => {
    return this.addExtender(schoolId, extender, this.fallbackContext)
  }

  registerReloginHandler = (schoolId: string, handler: ProviderReloginHandler): (() => void) => {
    return this.addReloginHandler(schoolId, handler, this.fallbackContext)
  }

  runReloginHandlers = async (
    schoolId: string,
    provider: SchoolProvider
  ): Promise<ProviderReloginResult | null> => {
    const handlers = this.reloginHandlers.get(schoolId)
    if (!handlers || handlers.length === 0) return null
    for (const entry of [...handlers]) {
      try {
        const result = await entry.handler(entry.context, provider)
        if (result) return result
      } catch {
        // Ignore individual handler failures so later handlers or built-in relogin can still run.
      }
    }
    return null
  }

  hasProvider = (schoolId: string): boolean => {
    return this.entries.has(schoolId)
  }

  listProviders = (): readonly string[] => {
    return Array.from(this.entries.keys())
  }

  createProvider = (schoolId: string): SchoolProvider => {
    const entry = this.entries.get(schoolId)
    if (!entry) {
      throw new ProviderError(
        ProviderErrorCode.FEATURE_NOT_SUPPORTED,
        `Unsupported school provider: ${schoolId}`,
        undefined,
        501
      )
    }
    let provider = entry.factory(entry.context)
    const list = this.extenders.get(schoolId)
    if (list && list.length > 0) {
      for (const ext of [...list]) {
        const next = ext.extender(provider, ext.context)
        if (next) provider = next
      }
    }
    return provider
  }

  subscribe = (listener: (schoolId: string) => void): (() => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  private addProvider(schoolId: string, factory: ProviderFactory, context: Context): () => void {
    if (!schoolId || !schoolId.trim()) {
      throw new Error("Provider registration requires a non-empty school id")
    }
    const entry: ProviderEntry = { id: schoolId, factory, context }
    this.entries.set(schoolId, entry)
    this.publish(schoolId)
    return () => {
      if (this.entries.get(schoolId) !== entry) return
      this.entries.delete(schoolId)
      this.publish(schoolId)
    }
  }

  private addExtender(schoolId: string, extender: ProviderExtender, context: Context): () => void {
    if (!schoolId || !schoolId.trim()) {
      throw new Error("Provider extension requires a non-empty school id")
    }
    const entry: ProviderExtenderEntry = { extender, context }
    const list = this.extenders.get(schoolId) ?? []
    list.push(entry)
    this.extenders.set(schoolId, list)
    if (this.entries.has(schoolId)) {
      this.publish(schoolId)
    }
    return () => {
      const current = this.extenders.get(schoolId)
      if (!current) return
      const index = current.indexOf(entry)
      if (index === -1) return
      current.splice(index, 1)
      if (current.length === 0) {
        this.extenders.delete(schoolId)
      }
      if (this.entries.has(schoolId)) {
        this.publish(schoolId)
      }
    }
  }

  private addReloginHandler(
    schoolId: string,
    handler: ProviderReloginHandler,
    context: Context
  ): () => void {
    if (!schoolId || !schoolId.trim()) {
      throw new Error("Provider relogin handler requires a non-empty school id")
    }
    const entry: ProviderReloginEntry = { handler, context }
    const list = this.reloginHandlers.get(schoolId) ?? []
    list.push(entry)
    this.reloginHandlers.set(schoolId, list)
    return () => {
      const current = this.reloginHandlers.get(schoolId)
      if (!current) return
      const index = current.indexOf(entry)
      if (index === -1) return
      current.splice(index, 1)
      if (current.length === 0) {
        this.reloginHandlers.delete(schoolId)
      }
    }
  }

  private publish(schoolId: string): void {
    for (const listener of Array.from(this.listeners)) {
      listener(schoolId)
    }
  }
}

export const providerRegistryRuntimePlugin = definePlugin({
  manifest: {
    id: "orahako.runtime.provider-registry",
    name: "Provider contribution registry",
    version: "1.0.0",
    apiVersion: PLUGIN_API_VERSION,
    kind: "runtime",
    entry: "index.js",
    description: "School provider factory registry scoped to contributing plugins.",
    provides: ["providers"],
  },
  apply(ctx) {
    ctx.set("providers", new ProviderPluginRegistry())
  },
})
