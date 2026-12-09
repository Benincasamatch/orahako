import type { PluginListenerHandle } from "@capacitor/core"
import {
  createObservableSource,
  definePlugin,
  hasMediaPlaybackCapability,
  INITIAL_MEDIA_PLAYBACK_SNAPSHOT,
  NATIVE_MEDIA_PLAYBACK_ACTION_EVENT,
  NATIVE_MEDIA_PLAYBACK_CAPABILITY,
  NATIVE_MEDIA_PLAYBACK_CAPABILITY_ID,
  NATIVE_MEDIA_PLAYBACK_STATE_EVENT,
  normalizeMediaPlaybackAction,
  normalizeMediaPlaybackSnapshot,
  onNativeCapabilityEvent,
  PLUGIN_API_VERSION,
  type MediaPlaybackActionEvent,
  type MediaPlaybackMetadataPatch,
  type MediaPlaybackSnapshot,
  type MediaPlaybackTrackSpec,
  type PluginMediaPlaybackService,
  type PluginNativeService,
} from "@orahako/sdk"

export const MEDIA_PLAYBACK_RUNTIME_PLUGIN_ID = "orahako.runtime.media-playback"

export interface MediaPlaybackServiceOptions {
  readonly subscribeEvent?: typeof onNativeCapabilityEvent
}

export interface DisposableMediaPlaybackService extends PluginMediaPlaybackService {
  dispose(): void
}

/**
 * Host service wrapping Android `native.media-playback@1`.
 *
 * Lazily acquires one native capability lease on playback start, serializes
 * bridge mutations, forwards system notification/MediaSession actions, and
 * releases the lease when stopped or disposed.
 */
export function createMediaPlaybackService(
  native: PluginNativeService,
  options: MediaPlaybackServiceOptions = {}
): DisposableMediaPlaybackService {
  const subscribeEvent = options.subscribeEvent ?? onNativeCapabilityEvent
  const state = createObservableSource<MediaPlaybackSnapshot>(INITIAL_MEDIA_PLAYBACK_SNAPSHOT)
  const actionListeners = new Set<(event: MediaPlaybackActionEvent) => void>()

  let disposed = false
  let leaseRelease: (() => Promise<void>) | null = null
  let actionHandle: PluginListenerHandle | null = null
  let stateHandle: PluginListenerHandle | null = null
  let queue: Promise<unknown> = Promise.resolve()

  const publishSnapshot = (
    raw: Record<string, unknown> | null | undefined
  ): MediaPlaybackSnapshot | null => {
    const next = normalizeMediaPlaybackSnapshot(raw)
    if (next) {
      state.set(next)
    }
    return next
  }

  const ensureSession = async (): Promise<boolean> => {
    if (disposed || !hasMediaPlaybackCapability(native)) return false
    if (!leaseRelease) {
      leaseRelease = await native.capabilities.acquire(NATIVE_MEDIA_PLAYBACK_CAPABILITY)
      if (disposed) {
        const release = leaseRelease
        leaseRelease = null
        await release().catch(() => {})
        return false
      }
    }
    if (!actionHandle) {
      actionHandle = await subscribeEvent<Record<string, unknown>>(
        NATIVE_MEDIA_PLAYBACK_CAPABILITY_ID,
        NATIVE_MEDIA_PLAYBACK_ACTION_EVENT,
        (payload) => {
          if (disposed) return
          const event = normalizeMediaPlaybackAction(payload)
          if (!event) return
          for (const listener of [...actionListeners]) {
            listener(event)
          }
        }
      )
      if (disposed) {
        const handle = actionHandle
        actionHandle = null
        await handle.remove().catch(() => {})
        return false
      }
    }
    if (!stateHandle) {
      stateHandle = await subscribeEvent<Record<string, unknown>>(
        NATIVE_MEDIA_PLAYBACK_CAPABILITY_ID,
        NATIVE_MEDIA_PLAYBACK_STATE_EVENT,
        (payload) => {
          if (!disposed) publishSnapshot(payload)
        }
      )
      if (disposed) {
        const handle = stateHandle
        stateHandle = null
        await handle.remove().catch(() => {})
        return false
      }
    }
    return true
  }

  const releaseSession = async (): Promise<void> => {
    const currentActionHandle = actionHandle
    actionHandle = null
    const currentStateHandle = stateHandle
    stateHandle = null
    const release = leaseRelease
    leaseRelease = null

    if (currentActionHandle) {
      await currentActionHandle.remove().catch(() => {})
    }
    if (currentStateHandle) {
      await currentStateHandle.remove().catch(() => {})
    }
    if (release) {
      await release().catch(() => {})
    }
  }

  const enqueue = <T>(work: () => Promise<T>): Promise<T> => {
    const task = queue.then(work, work)
    queue = task.catch(() => {})
    return task
  }

  const invokeWithSession = (
    method: string,
    payload?: Record<string, unknown>,
    requireActiveLease = false
  ): Promise<MediaPlaybackSnapshot | null> =>
    enqueue(async () => {
      if (disposed || !hasMediaPlaybackCapability(native)) return null
      if (requireActiveLease && !leaseRelease) return state.getSnapshot()
      if (!(await ensureSession())) return null
      const raw = await native.capabilities.invoke<Record<string, unknown>>(
        NATIVE_MEDIA_PLAYBACK_CAPABILITY,
        method,
        payload
      )
      return publishSnapshot(raw)
    })

  const stopInternal = (forceReleaseOnDispose = false): Promise<MediaPlaybackSnapshot | null> =>
    enqueue(async () => {
      if ((disposed && !forceReleaseOnDispose) || !hasMediaPlaybackCapability(native)) return null
      let snapshot: MediaPlaybackSnapshot | null = null
      if (leaseRelease) {
        const raw = await native.capabilities
          .invoke<Record<string, unknown>>(NATIVE_MEDIA_PLAYBACK_CAPABILITY, "stop")
          .catch(() => null)
        snapshot = publishSnapshot(raw)
      }
      await releaseSession()
      if (!snapshot) {
        state.set(INITIAL_MEDIA_PLAYBACK_SNAPSHOT)
        snapshot = INITIAL_MEDIA_PLAYBACK_SNAPSHOT
      }
      return snapshot
    })

  return {
    state,
    isAvailable: () => !disposed && hasMediaPlaybackCapability(native),
    setTrack(spec: MediaPlaybackTrackSpec) {
      if (spec.url === null) {
        return stopInternal()
      }
      return invokeWithSession("setTrack", { ...spec })
    },
    setMetadata(patch: MediaPlaybackMetadataPatch) {
      return invokeWithSession("setMetadata", { ...patch }, true)
    },
    play(positionMs?: number) {
      return invokeWithSession("play", positionMs !== undefined ? { positionMs } : undefined)
    },
    pause() {
      return invokeWithSession("pause", undefined, true)
    },
    seekTo(positionMs: number) {
      return invokeWithSession("seekTo", { positionMs }, true)
    },
    setVolume(options) {
      return invokeWithSession("setVolume", { ...options }, true)
    },
    setPlaybackRate(playbackRate: number) {
      return invokeWithSession("setPlaybackRate", { playbackRate }, true)
    },
    stop() {
      return stopInternal()
    },
    getState() {
      return invokeWithSession("getState", undefined, true)
    },
    onAction(listener) {
      if (disposed) return () => {}
      actionListeners.add(listener)
      return () => {
        actionListeners.delete(listener)
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      actionListeners.clear()
      void stopInternal(true)
    },
  }
}

export const mediaPlaybackRuntimePlugin = definePlugin({
  manifest: {
    id: MEDIA_PLAYBACK_RUNTIME_PLUGIN_ID,
    name: "Native media playback",
    version: "1.0.0",
    apiVersion: PLUGIN_API_VERSION,
    kind: "runtime",
    entry: "index.js",
    inject: ["native"],
    provides: ["mediaPlayback"],
    description:
      "Background audio playback and MediaSession controls backed by native.media-playback@1",
  },
  inject: ["native"] as const,
  apply(ctx) {
    const service = createMediaPlaybackService(ctx.native)
    ctx.effect(() => () => service.dispose())
    ctx.set("mediaPlayback", service)
  },
})
