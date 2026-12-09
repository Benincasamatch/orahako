import { PluginRuntime } from "@orahako/kernel"
import {
  definePlugin,
  INITIAL_MEDIA_PLAYBACK_SNAPSHOT,
  NATIVE_MEDIA_PLAYBACK_ACTION_EVENT,
  NATIVE_MEDIA_PLAYBACK_CAPABILITY,
  NATIVE_MEDIA_PLAYBACK_CAPABILITY_ID,
  NATIVE_MEDIA_PLAYBACK_STATE_EVENT,
  PLUGIN_API_VERSION,
  type MediaPlaybackActionEvent,
  type NativeCapabilityDescriptor,
  type PluginMediaPlaybackService,
  type PluginNativeCapabilityService,
  type PluginNativeService,
} from "@orahako/sdk"
import { describe, expect, it, vi } from "vitest"
import { createMediaPlaybackService, mediaPlaybackRuntimePlugin } from "../src/media-playback"

function createNativeMock(options: { isNative?: boolean; capability?: boolean } = {}) {
  const isNative = options.isNative ?? true
  const capability = options.capability ?? true
  const descriptors: NativeCapabilityDescriptor[] = capability
    ? [
        {
          id: "native.media-playback",
          version: 1,
          methods: [
            "getState",
            "pause",
            "play",
            "seekTo",
            "setMetadata",
            "setPlaybackRate",
            "setTrack",
            "setVolume",
            "stop",
          ],
        },
      ]
    : []

  const release = vi.fn(async () => {})
  const acquire = vi.fn(async () => release)
  const invoke = vi.fn(async (_ref: string, method: string, payload?: Record<string, unknown>) => {
    if (method === "setTrack") {
      return {
        status: payload?.playing === false ? "paused" : "buffering",
        positionMs: payload?.positionMs ?? 0,
        durationMs: payload?.durationMs ?? 120_000,
        playbackRate: payload?.playbackRate ?? 1,
        volume: payload?.volume ?? 1,
        muted: payload?.muted ?? false,
        trackId: payload?.trackId,
      }
    }
    if (method === "play") {
      return {
        status: "playing",
        positionMs: payload?.positionMs ?? 0,
        durationMs: 120_000,
        playbackRate: 1,
        volume: 1,
        muted: false,
      }
    }
    if (method === "pause") {
      return {
        status: "paused",
        positionMs: 5_000,
        durationMs: 120_000,
        playbackRate: 1,
        volume: 1,
        muted: false,
      }
    }
    if (method === "stop") {
      return INITIAL_MEDIA_PLAYBACK_SNAPSHOT
    }
    return INITIAL_MEDIA_PLAYBACK_SNAPSHOT
  })

  const listeners = new Map<string, (payload: Record<string, unknown>) => void>()
  const removeHandles: Array<ReturnType<typeof vi.fn>> = []
  const subscribeEvent = vi.fn(
    async (capId: string, event: string, listener: (payload: never) => void) => {
      expect(capId).toBe(NATIVE_MEDIA_PLAYBACK_CAPABILITY_ID)
      listeners.set(event, (payload) => listener(payload as never))
      const remove = vi.fn(async () => {})
      removeHandles.push(remove)
      return { remove }
    }
  )

  const capabilities: PluginNativeCapabilityService = {
    list: () => descriptors,
    has: (ref) => capability && ref === NATIVE_MEDIA_PLAYBACK_CAPABILITY,
    acquire,
    invoke: invoke as PluginNativeCapabilityService["invoke"],
  }
  const native: PluginNativeService = {
    isNative,
    capabilities,
    saveImage: vi.fn(),
    requestNotificationPermission: vi.fn(),
    requestExactAlarmPermission: vi.fn(),
    requestBatteryOptimizationExemption: vi.fn(),
  }

  return {
    native,
    acquire,
    release,
    invoke,
    subscribeEvent,
    removeHandles,
    emitAction: (payload: Record<string, unknown>) =>
      listeners.get(NATIVE_MEDIA_PLAYBACK_ACTION_EVENT)?.(payload),
    emitState: (payload: Record<string, unknown>) =>
      listeners.get(NATIVE_MEDIA_PLAYBACK_STATE_EVENT)?.(payload),
  }
}

describe("media playback runtime service", () => {
  it("acquires a single native lease on setTrack, forwards actions/states, and releases on stop", async () => {
    const mock = createNativeMock()
    const service = createMediaPlaybackService(mock.native, {
      subscribeEvent: mock.subscribeEvent,
    })

    const receivedActions: MediaPlaybackActionEvent[] = []
    const unsub = service.onAction((event) => receivedActions.push(event))

    try {
      expect(service.isAvailable()).toBe(true)
      expect(service.state.getSnapshot()).toEqual(INITIAL_MEDIA_PLAYBACK_SNAPSHOT)

      const first = await service.setTrack({
        trackId: "track-1",
        url: "https://example.test/song.mp3",
        title: "Song",
        artist: "Artist",
        playing: true,
      })
      expect(first?.status).toBe("buffering")
      expect(mock.acquire).toHaveBeenCalledTimes(1)
      expect(mock.subscribeEvent).toHaveBeenCalledTimes(2)

      mock.emitState({
        status: "playing",
        positionMs: 1200,
        durationMs: 180_000,
        playbackRate: 1,
        volume: 1,
        muted: false,
        trackId: "track-1",
      })
      expect(service.state.getSnapshot().status).toBe("playing")

      mock.emitAction({ action: "next" })
      expect(receivedActions).toEqual([{ action: "next" }])

      await service.pause()
      expect(service.state.getSnapshot().status).toBe("paused")
      expect(mock.release).toHaveBeenCalledTimes(0)

      await service.stop()
      expect(service.state.getSnapshot()).toEqual(INITIAL_MEDIA_PLAYBACK_SNAPSHOT)
      expect(mock.release).toHaveBeenCalledTimes(1)
      expect(mock.removeHandles).toHaveLength(2)
      for (const remove of mock.removeHandles) {
        expect(remove).toHaveBeenCalledTimes(1)
      }
    } finally {
      unsub()
      service.dispose()
    }
  })

  it("returns null on unsupported hosts without acquiring native capabilities", async () => {
    const web = createNativeMock({ isNative: false, capability: false })
    const service = createMediaPlaybackService(web.native)
    try {
      expect(service.isAvailable()).toBe(false)
      await expect(
        service.setTrack({ url: "https://example.test/song.mp3", title: "Song" })
      ).resolves.toBeNull()
      expect(web.acquire).not.toHaveBeenCalled()
    } finally {
      service.dispose()
    }
  })

  it("wires mediaPlaybackRuntimePlugin through PluginRuntime", async () => {
    const mock = createNativeMock({ isNative: false, capability: false })
    const runtime = new PluginRuntime()
    let injected: PluginMediaPlaybackService | undefined

    const provider = definePlugin({
      manifest: {
        id: "test.native",
        name: "Test Native",
        version: "1.0.0",
        apiVersion: PLUGIN_API_VERSION,
        kind: "runtime",
        entry: "index.js",
        provides: ["native"],
      },
      apply(ctx) {
        ctx.set("native", mock.native)
      },
    })

    const consumer = definePlugin({
      manifest: {
        id: "test.player",
        name: "Test Player",
        version: "1.0.0",
        apiVersion: PLUGIN_API_VERSION,
        kind: "feature",
        entry: "index.js",
        inject: ["mediaPlayback"],
      },
      inject: ["mediaPlayback"] as const,
      apply(ctx) {
        injected = ctx.mediaPlayback
      },
    })

    try {
      runtime.register(provider, "builtin")
      runtime.register(mediaPlaybackRuntimePlugin, "builtin")
      runtime.register(consumer, "builtin")
      await runtime.startAndWait(provider.manifest.id)
      await runtime.startAndWait(mediaPlaybackRuntimePlugin.manifest.id)
      await runtime.startAndWait(consumer.manifest.id)

      expect(injected).toBeDefined()
      expect(injected?.isAvailable()).toBe(false)
      expect(injected?.state.getSnapshot()).toEqual(INITIAL_MEDIA_PLAYBACK_SNAPSHOT)
    } finally {
      runtime.dispose()
    }
  })
})
