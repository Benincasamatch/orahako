import { describe, expect, it } from "vitest"
import {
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
}): { native: PluginNativeService; calls: NativeCall[] } {
  const isNative = options?.isNative ?? true
  const available = options?.available ?? true
  const performed = options?.performed ?? true
  const calls: NativeCall[] = []
  const native: PluginNativeService = {
    isNative,
    capabilities: {
      list: () => (available ? [{ id: "native.haptics", version: 1, methods: ["perform"] }] : []),
      has: (id) => available && id === NATIVE_HAPTICS_CAPABILITY,
      acquire: async () => async () => {},
      invoke: async <T>(
        id: string,
        method: string,
        payload?: Record<string, unknown>
      ): Promise<T> => {
        calls.push({ id, method, payload })
        return { performed } as T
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
    await expect(performHaptic(oldHost.native, "segment")).resolves.toBe(false)
    expect(web.calls).toEqual([])
    expect(oldHost.calls).toEqual([])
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
