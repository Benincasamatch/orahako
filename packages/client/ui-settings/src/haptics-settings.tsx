import { useEffect, useState } from "react"
import { Vibrate } from "lucide-react"
import { Switch } from "@orahako/ui-primitives"
import type {
  DerivedComponentProps,
  NativeHapticsCapabilities,
  ObservableSource,
  SlotComponent,
} from "@orahako/sdk"
import type { SettingsDictionary } from "./dictionary"

export interface HapticsSettingsInject {
  readonly hooks: {
    readonly enabled: ObservableSource<boolean>
  }
  readonly setEnabled: (enabled: boolean) => void
  readonly perform: (effect: "toggleOn" | "toggleOff") => void
  readonly getCapabilities: () => Promise<NativeHapticsCapabilities | null>
}

export type HapticsSettingsProps = DerivedComponentProps<
  Record<string, never>,
  SettingsDictionary,
  undefined,
  undefined,
  HapticsSettingsInject
>

export const HapticsSettingsSection: SlotComponent<HapticsSettingsProps> = (props) => {
  const { t, setEnabled, perform, getCapabilities } = props
  const enabled = props.useEnabled()
  const [supported, setSupported] = useState<boolean | null>(null)

  useEffect(() => {
    let active = true
    void getCapabilities().then((capabilities) => {
      if (!active) return
      setSupported(capabilities?.hasVibrator === true)
    })
    return () => {
      active = false
    }
  }, [getCapabilities])

  return (
    <div className="flex items-center gap-3 py-3">
      <Vibrate className="size-5 shrink-0 text-muted-foreground" />
      <span className="flex-1 text-sm">{t("haptics")}</span>
      <Switch
        checked={enabled}
        disabled={supported !== true}
        onCheckedChange={(checked) => {
          if (checked) {
            setEnabled(true)
            perform("toggleOn")
          } else {
            perform("toggleOff")
            setEnabled(false)
          }
        }}
        aria-label={t("haptics")}
      />
    </div>
  )
}
