import {
  hasMediaPlaybackCapability,
  NATIVE_MEDIA_PLAYBACK_CAPABILITY,
  normalizeMediaPlaybackAction,
  normalizeMediaPlaybackSnapshot,
  type PluginNativeService,
} from "../src"
import { describe, expect, it, vi } from "vitest"

function makeNative(options: { isNative: boolean; hasCapability: boolean }): PluginNativeService {
  return {
    isNative: options.isNative,
    capabilities: {
      list: () => [],
      has: (id) => options.hasCapability && id === NATIVE_MEDIA_PLAYBACK_CAPABILITY,
      acquire: vi.fn(),
      invoke: vi.fn(),
    },
    saveImage: vi.fn(),
    requestNotificationPermission: vi.fn(),
    requestExactAlarmPermission: vi.fn(),
    requestBatteryOptimizationExemption: vi.fn(),
  }
}

describe("sdk media-playback helpers", () => {
  it("checks capability availability only on native hosts with native.media-playback@1", () => {
    expect(hasMediaPlaybackCapability(makeNative({ isNative: true, hasCapability: true }))).toBe(
      true
    )
    expect(hasMediaPlaybackCapability(makeNative({ isNative: false, hasCapability: true }))).toBe(
      false
    )
    expect(hasMediaPlaybackCapability(makeNative({ isNative: true, hasCapability: false }))).toBe(
      false
    )
  })

  it("normalizes snapshots and clamps volume/rate while rejecting invalid payloads", () => {
    expect(
      normalizeMediaPlaybackSnapshot({
        status: "playing",
        positionMs: 1234,
        durationMs: 50000,
        playbackRate: 0.1,
        volume: 1.5,
        muted: false,
        trackId: "track-1",
      })
    ).toEqual({
      status: "playing",
      positionMs: 1234,
      durationMs: 50000,
      playbackRate: 0.25,
      volume: 1,
      muted: false,
      trackId: "track-1",
    })
    expect(normalizeMediaPlaybackSnapshot({ status: "bogus" })).toBeNull()
    expect(normalizeMediaPlaybackSnapshot(null)).toBeNull()
  })

  it("normalizes action events and preserves seek positionMs", () => {
    expect(normalizeMediaPlaybackAction({ action: "next" })).toEqual({ action: "next" })
    expect(normalizeMediaPlaybackAction({ action: "seek", positionMs: 42000 })).toEqual({
      action: "seek",
      positionMs: 42000,
    })
    expect(normalizeMediaPlaybackAction({ action: "seek", positionMs: -1 })).toEqual({
      action: "seek",
    })
    expect(normalizeMediaPlaybackAction({ action: "invalid" })).toBeNull()
  })
})
