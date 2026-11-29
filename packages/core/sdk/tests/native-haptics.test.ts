import { describe, expect, it } from "vitest"
import {
  getHapticsCapabilities,
  hasHapticsCapability,
  NATIVE_HAPTICS_CAPABILITY,
  performHaptic,
  type PluginNativeService,
} from "@orahako/sdk"

interface NativeCall {
  readonly id: string
  readonly method: string
  readonly payload?: Record<string, unknown>
}

function createNative(options?: {
  readonly isNative?: boolean
  readonly available?: boolean
  readonly performed?: boolean
  readonly hasVibrator?: boolean
}): { native: PluginNativeService; calls: NativeCall[] } {
  const isNative = options?.isNative ?? true
  const available = options?.available ?? true
  const performed = options?.performed ?? true
  const hasVibrator = options?.hasVibrator ?? true
  const calls: NativeCall[] = []
  const native: PluginNativeService = {
    isNative,
    capabilities: {
      list: () =>
        available
          ? [{ id: "native.haptics", version: 1, methods: ["getCapabilities", "perform"] }]
          : [],
      has: (id) => available && id === NATIVE_HAPTICS_CAPABILITY,
      acquire: async () => async () => {},
      invoke: async <T>(
        id: string,
        method: string,
        payload?: Record<string, unknown>
      ): Promise<T> => {
        calls.push({ id, method, payload })
        return (method === "getCapabilities" ? { hasVibrator } : { performed }) as T
      },
    },
    saveImage: async () => ({ uri: "" }),
    requestNotificationPermission: async () => true,
    requestExactAlarmPermission: async () => true,
    requestBatteryOptimizationExemption: async () => true,
  }
  return { native, calls }
}

describe("semantic haptics SDK", () => {
  it("detects the capability only on native hosts that expose it", () => {
    expect(hasHapticsCapability(createNative().native)).toBe(true)
    expect(hasHapticsCapability(createNative({ isNative: false }).native)).toBe(false)
    expect(hasHapticsCapability(createNative({ available: false }).native)).toBe(false)
  })

  it("returns false without invoking unavailable capabilities", async () => {
    const web = createNative({ isNative: false })
    const oldHost = createNative({ available: false })

    await expect(performHaptic(web.native, "tap")).resolves.toBe(false)
    await expect(performHaptic(oldHost.native, "segmentTick")).resolves.toBe(false)
    await expect(getHapticsCapabilities(web.native)).resolves.toBeNull()
    await expect(getHapticsCapabilities(oldHost.native)).resolves.toBeNull()
    expect(web.calls).toEqual([])
    expect(oldHost.calls).toEqual([])
  })

  it("reports device support through the versioned capability query", async () => {
    const { native, calls } = createNative({ hasVibrator: false })

    await expect(getHapticsCapabilities(native)).resolves.toEqual({ hasVibrator: false })
    expect(calls).toEqual([
      { id: "native.haptics@1", method: "getCapabilities", payload: undefined },
    ])
  })

  it("invokes the versioned perform method and preserves the native outcome", async () => {
    const accepted = createNative()
    const rejected = createNative({ performed: false })

    await expect(performHaptic(accepted.native, "gestureThresholdActivate")).resolves.toBe(true)
    await expect(performHaptic(rejected.native, "confirm")).resolves.toBe(false)
    expect(accepted.calls).toEqual([
      {
        id: "native.haptics@1",
        method: "perform",
        payload: { effect: "gestureThresholdActivate" },
      },
    ])
    expect(rejected.calls).toEqual([
      {
        id: "native.haptics@1",
        method: "perform",
        payload: { effect: "confirm" },
      },
    ])
  })
})
