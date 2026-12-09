import type { PluginNativeService } from "./native"
import type { ObservableSource } from "./observable"

export const NATIVE_MEDIA_PLAYBACK_CAPABILITY = "native.media-playback@1"
export const NATIVE_MEDIA_PLAYBACK_CAPABILITY_ID = "native.media-playback"
export const NATIVE_MEDIA_PLAYBACK_ACTION_EVENT = "action"
export const NATIVE_MEDIA_PLAYBACK_STATE_EVENT = "state"

export type MediaPlaybackStatus = "idle" | "buffering" | "playing" | "paused" | "ended" | "error"

export type MediaPlaybackAction = "play" | "pause" | "next" | "previous" | "seek" | "stop"

export interface MediaPlaybackTrackSpec {
  readonly trackId?: string
  readonly url: string | null
  readonly headers?: Readonly<Record<string, string>>
  readonly title?: string
  readonly artist?: string
  readonly album?: string
  readonly artworkUrl?: string | null
  readonly durationMs?: number
  readonly positionMs?: number
  readonly playing?: boolean
  readonly playbackRate?: number
  readonly volume?: number
  readonly muted?: boolean
  readonly canNext?: boolean
  readonly canPrevious?: boolean
  readonly canSeek?: boolean
  readonly deepLink?: string | null
}

export interface MediaPlaybackMetadataPatch {
  readonly trackId?: string
  readonly title?: string
  readonly artist?: string
  readonly album?: string
  readonly artworkUrl?: string | null
  readonly durationMs?: number
  readonly canNext?: boolean
  readonly canPrevious?: boolean
  readonly canSeek?: boolean
  readonly deepLink?: string | null
}

export interface MediaPlaybackSnapshot {
  readonly status: MediaPlaybackStatus
  readonly positionMs: number
  readonly durationMs: number
  readonly playbackRate: number
  readonly volume: number
  readonly muted: boolean
  readonly trackId?: string
  readonly errorMessage?: string
}

export interface MediaPlaybackActionEvent {
  readonly action: MediaPlaybackAction
  readonly positionMs?: number
}

export const INITIAL_MEDIA_PLAYBACK_SNAPSHOT: MediaPlaybackSnapshot = {
  status: "idle",
  positionMs: 0,
  durationMs: 0,
  playbackRate: 1,
  volume: 1,
  muted: false,
}

/** Shared native background audio + system MediaSession service (`native.media-playback@1`). */
export interface PluginMediaPlaybackService {
  readonly state: ObservableSource<MediaPlaybackSnapshot>
  isAvailable(): boolean
  setTrack(spec: MediaPlaybackTrackSpec): Promise<MediaPlaybackSnapshot | null>
  setMetadata(patch: MediaPlaybackMetadataPatch): Promise<MediaPlaybackSnapshot | null>
  play(positionMs?: number): Promise<MediaPlaybackSnapshot | null>
  pause(): Promise<MediaPlaybackSnapshot | null>
  seekTo(positionMs: number): Promise<MediaPlaybackSnapshot | null>
  setVolume(options: {
    readonly volume?: number
    readonly muted?: boolean
  }): Promise<MediaPlaybackSnapshot | null>
  setPlaybackRate(playbackRate: number): Promise<MediaPlaybackSnapshot | null>
  stop(): Promise<MediaPlaybackSnapshot | null>
  getState(): Promise<MediaPlaybackSnapshot | null>
  onAction(listener: (event: MediaPlaybackActionEvent) => void): () => void
}

const VALID_STATUSES: ReadonlySet<MediaPlaybackStatus> = new Set([
  "idle",
  "buffering",
  "playing",
  "paused",
  "ended",
  "error",
])

const VALID_ACTIONS: ReadonlySet<MediaPlaybackAction> = new Set([
  "play",
  "pause",
  "next",
  "previous",
  "seek",
  "stop",
])

interface RawSnapshotPayload {
  readonly status?: unknown
  readonly positionMs?: unknown
  readonly durationMs?: unknown
  readonly playbackRate?: unknown
  readonly volume?: unknown
  readonly muted?: unknown
  readonly trackId?: unknown
  readonly errorMessage?: unknown
}

interface RawActionPayload {
  readonly action?: unknown
  readonly positionMs?: unknown
}

function nonNegativeNumber(value: unknown, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : fallback
}

function finiteNumber(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

function isMediaPlaybackStatus(value: unknown): value is MediaPlaybackStatus {
  return typeof value === "string" && VALID_STATUSES.has(value as MediaPlaybackStatus)
}

function isMediaPlaybackAction(value: unknown): value is MediaPlaybackAction {
  return typeof value === "string" && VALID_ACTIONS.has(value as MediaPlaybackAction)
}

/** Normalizes a raw native playback snapshot payload, returning `null` if invalid. */
export function normalizeMediaPlaybackSnapshot(
  raw: RawSnapshotPayload | null | undefined
): MediaPlaybackSnapshot | null {
  if (!raw || !isMediaPlaybackStatus(raw.status)) return null
  return {
    status: raw.status,
    positionMs: nonNegativeNumber(raw.positionMs, 0),
    durationMs: nonNegativeNumber(raw.durationMs, 0),
    playbackRate: Math.max(0.25, finiteNumber(raw.playbackRate, 1)),
    volume: Math.min(1, Math.max(0, finiteNumber(raw.volume, 1))),
    muted: raw.muted === true,
    ...(typeof raw.trackId === "string" && raw.trackId ? { trackId: raw.trackId } : {}),
    ...(typeof raw.errorMessage === "string" && raw.errorMessage
      ? { errorMessage: raw.errorMessage }
      : {}),
  }
}

/** Normalizes a raw native playback action event payload, returning `null` if invalid. */
export function normalizeMediaPlaybackAction(
  raw: RawActionPayload | null | undefined
): MediaPlaybackActionEvent | null {
  if (!raw || !isMediaPlaybackAction(raw.action)) return null
  const positionMs =
    typeof raw.positionMs === "number" && Number.isFinite(raw.positionMs) && raw.positionMs >= 0
      ? raw.positionMs
      : undefined
  return positionMs !== undefined ? { action: raw.action, positionMs } : { action: raw.action }
}

/** Returns whether the current Android host exposes `native.media-playback@1`. */
export function hasMediaPlaybackCapability(native: PluginNativeService): boolean {
  return native.isNative && native.capabilities.has(NATIVE_MEDIA_PLAYBACK_CAPABILITY)
}
