import { useEffect, useState } from "react"
import { Vibrate } from "lucide-react"
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@orahako/ui-primitives"
import type {
  DerivedComponentProps,
  HapticEffect,
  NativeHapticsCapabilities,
  ObservableSource,
  SlotComponent,
} from "@orahako/sdk"
import type { SettingsDictionary } from "./dictionary"

type HapticsStatus = "loading" | "available" | "no-vibrator" | "unsupported"

interface EffectEntry {
  readonly effect: HapticEffect
  readonly labelKey: keyof SettingsDictionary["zh"]
}

const EFFECTS: readonly EffectEntry[] = [
  { effect: "tap", labelKey: "hapticsEffectTap" },
  { effect: "longPress", labelKey: "hapticsEffectLongPress" },
  { effect: "segmentTick", labelKey: "hapticsEffectSegmentTick" },
  { effect: "toggleOn", labelKey: "hapticsEffectToggleOn" },
  { effect: "toggleOff", labelKey: "hapticsEffectToggleOff" },
  { effect: "confirm", labelKey: "hapticsEffectConfirm" },
  { effect: "reject", labelKey: "hapticsEffectReject" },
]

const STATUS_KEYS: Record<HapticsStatus, keyof SettingsDictionary["zh"]> = {
  loading: "hapticsLoading",
  available: "hapticsAvailable",
  "no-vibrator": "hapticsNoVibrator",
  unsupported: "hapticsUnsupported",
}

export interface HapticsDebugInject {
  readonly hooks: {
    readonly enabled: ObservableSource<boolean>
  }
  readonly perform: (effect: HapticEffect) => void
  readonly getCapabilities: () => Promise<NativeHapticsCapabilities | null>
}

export type HapticsDebugPanelProps = DerivedComponentProps<
  Record<string, never>,
  SettingsDictionary,
  undefined,
  undefined,
  HapticsDebugInject
>

export const HapticsDebugPanel: SlotComponent<HapticsDebugPanelProps> = (props) => {
  const { t, perform, getCapabilities } = props
  const enabled = props.useEnabled()
  const [status, setStatus] = useState<HapticsStatus>("loading")

  useEffect(() => {
    let active = true
    void getCapabilities().then((capabilities) => {
      if (!active) return
      setStatus(
        capabilities === null
          ? "unsupported"
          : capabilities.hasVibrator
            ? "available"
            : "no-vibrator"
      )
    })
    return () => {
      active = false
    }
  }, [getCapabilities])

  const usable = enabled && status === "available"

  return (
    <Card data-debug-panel="haptics">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center justify-between text-sm">
          <span className="flex items-center gap-2">
            <Vibrate className="size-4 text-muted-foreground" />
            {t("hapticsDebugTitle")}
          </span>
          <Badge
            variant="secondary"
            className={status === "available" ? "text-[10px]" : "text-[10px] text-muted-foreground"}
          >
            {t(STATUS_KEYS[status])}
          </Badge>
        </CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-2 text-sm">
        <span className="text-xs text-muted-foreground">{t("hapticsEffects")}</span>
        <div className="flex flex-wrap gap-2">
          {EFFECTS.map(({ effect, labelKey }) => (
            <Button
              key={effect}
              type="button"
              size="sm"
              variant="outline"
              disabled={!usable}
              onClick={() => perform(effect)}
            >
              {t(labelKey)}
            </Button>
          ))}
        </div>
      </CardContent>
    </Card>
  )
}
