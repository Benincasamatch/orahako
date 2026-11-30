import { describe, expect, it, vi } from "vitest"
import {
  NATIVE_HAPTICS_CAPABILITY,
  type NativeCapabilityDescriptor,
  type PluginNativeCapabilityService,
  type PluginNativeService,
} from "@orahako/sdk"
import { createHapticsService, hapticsStore } from "../src/haptics"

function createNative(options: { capability?: boolean; hasVibrator?: boolean } = {}) {
  const capability = options.capability ?? true
  const descriptors: NativeCapabilityDescriptor[] = capability
    ? [{ id: "native.haptics", version: 1, methods: ["perform", "getCapabilities"] }]
    : []
  const invoke = vi.fn(async (_ref: string, method: string) =>
    method === "getCapabilities"
      ? { hasVibrator: options.hasVibrator ?? true }
      : { performed: true }
  )
  const capabilities: PluginNativeCapabilityService = {
    list: () => descriptors,
    has: (ref) => capability && ref === NATIVE_HAPTICS_CAPABILITY,
    acquire: vi.fn(async () => vi.fn(async () => {})),
    invoke: invoke as PluginNativeCapabilityService["invoke"],
  }
  const native: PluginNativeService = {
    isNative: true,
    capabilities,
    saveImage: vi.fn(),
    requestNotificationPermission: vi.fn(),
    requestExactAlarmPermission: vi.fn(),
    requestBatteryOptimizationExemption: vi.fn(),
  }
  return { native, invoke }
}

describe("semantic haptics service", () => {
  it("performs effects when enabled and persists the preference in the store", async () => {
    const { native, invoke } = createNative()
    const store = hapticsStore.create()
    const service = createHapticsService(native, store)

    try {
      expect(service.isEnabled()).toBe(true)
      service.perform("segmentTick")
      await vi.waitFor(() =>
        expect(invoke).toHaveBeenCalledWith(NATIVE_HAPTICS_CAPABILITY, "perform", {
          effect: "segmentTick",
        })
      )

      service.setEnabled(false)
      expect(service.isEnabled()).toBe(false)
      service.perform("confirm")
      await Promise.resolve()
      expect(invoke).toHaveBeenCalledOnce()

      service.setEnabled(true)
      service.perform("confirm")
      await vi.waitFor(() =>
        expect(invoke).toHaveBeenLastCalledWith(NATIVE_HAPTICS_CAPABILITY, "perform", {
          effect: "confirm",
        })
      )
    } finally {
      store.dispose()
    }
  })

  it("reports device capabilities and hides unsupported hosts", async () => {
    const supported = createHapticsService(
      createNative({ hasVibrator: false }).native,
      hapticsStore.create()
    )
    const unsupported = createHapticsService(
      createNative({ capability: false }).native,
      hapticsStore.create()
    )

    await expect(supported.getCapabilities()).resolves.toEqual({ hasVibrator: false })
    await expect(unsupported.getCapabilities()).resolves.toBeNull()
  })

  it("swallows system rejection during fire-and-forget feedback", async () => {
    const { native, invoke } = createNative()
    invoke.mockRejectedValue(new Error("vibrator busy"))
    const store = hapticsStore.create()
    const service = createHapticsService(native, store)

    try {
      expect(() => service.perform("reject")).not.toThrow()
      await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce())
    } finally {
      store.dispose()
    }
  })
})
