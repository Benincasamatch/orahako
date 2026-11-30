import { useEffect, useRef, useState, type ChangeEvent } from "react"
import { toast } from "sonner"
import { RotateCcw, Upload } from "lucide-react"
import { Button, GroupedList, ToggleGroup, ToggleGroupItem } from "@orahako/ui-primitives"
import type {
  DerivedComponentProps,
  ObservableSource,
  PullRefreshIndicatorMode,
  SlotComponent,
} from "@orahako/sdk"
import "../slots-declare"
import type { ShellDictionary } from "../dictionary"
import type { AppearanceStoreInstance } from "../store"

const MAX_PULL_REFRESH_BYTES = 5 * 1024 * 1024
const ALLOWED_PULL_REFRESH_TYPES = new Set(["image/webp", "image/gif", "image/png", "image/jpeg"])
const DEFAULT_INDICATOR_ASSET = "pull-refresh.webp"

export interface PullRefreshPageInject {
  readonly hooks: {
    readonly pullRefreshUrl: ObservableSource<string | null>
  }
  readonly savePullRefreshDataUrl: (dataUrl: string) => Promise<string>
  readonly removePullRefreshImage: () => Promise<void>
}

export type PullRefreshPageProps = DerivedComponentProps<
  Record<string, never>,
  ShellDictionary,
  undefined,
  AppearanceStoreInstance,
  PullRefreshPageInject
>

function isPullRefreshMode(value: string): value is PullRefreshIndicatorMode {
  return value === "default" || value === "spinner" || value === "custom"
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === "string") {
        resolve(reader.result)
      } else {
        reject(new Error("Failed to read file"))
      }
    }
    reader.onerror = () => reject(reader.error ?? new Error("Failed to read file"))
    reader.readAsDataURL(file)
  })
}

export const PullRefreshPage: SlotComponent<PullRefreshPageProps> = (props) => {
  const { t, useStore, actions } = props
  const customUrl = props.usePullRefreshUrl()
  const mode = useStore((s) => s.pullRefreshMode)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [defaultSrc, setDefaultSrc] = useState<string | undefined>(undefined)

  useEffect(() => {
    try {
      setDefaultSrc(new URL(DEFAULT_INDICATOR_ASSET, document.baseURI).href)
    } catch {
      setDefaultSrc(undefined)
    }
  }, [])

  const previewSrc =
    mode === "spinner" ? undefined : mode === "custom" && customUrl ? customUrl : defaultSrc

  const handleUpload = async (event: ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return
    if (!ALLOWED_PULL_REFRESH_TYPES.has(file.type)) {
      toast.error(t("appearance.pullRefreshInvalidType"))
      return
    }
    if (file.size > MAX_PULL_REFRESH_BYTES) {
      toast.error(t("appearance.pullRefreshTooLarge"))
      return
    }
    setBusy(true)
    try {
      const dataUrl = await readFileAsDataUrl(file)
      const token = await props.savePullRefreshDataUrl(dataUrl)
      actions.setPullRefreshImage(token)
      actions.setPullRefreshMode("custom")
      toast.success(t("appearance.pullRefreshSaved"))
    } catch {
      toast.error(t("appearance.pullRefreshSaveError"))
    } finally {
      setBusy(false)
    }
  }

  const handleReset = async (): Promise<void> => {
    setBusy(true)
    try {
      await props.removePullRefreshImage()
      actions.resetPullRefresh()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-5" data-page="pull-refresh">
      <h1 className="hidden text-2xl font-bold md:block">{t("appearance.pullRefresh")}</h1>

      <GroupedList inset="edge">
        <div className="flex flex-col items-center gap-4 px-4 py-6">
          <div
            className={
              previewSrc
                ? "flex size-16 items-center justify-center overflow-hidden rounded-full border bg-background shadow-md"
                : "flex size-11 items-center justify-center overflow-hidden rounded-full border bg-background shadow-md"
            }
          >
            {previewSrc ? (
              // eslint-disable-next-line @next/next/no-img-element -- animated WebP/GIF must not be optimized
              <img
                src={previewSrc}
                alt=""
                draggable={false}
                className="size-[88%] rounded-full object-contain"
              />
            ) : (
              <span className="size-5 animate-spin rounded-full border-[2.5px] border-muted-foreground/25 border-t-muted-foreground" />
            )}
          </div>

          <ToggleGroup
            type="single"
            value={mode}
            onValueChange={(value) => {
              if (isPullRefreshMode(value)) {
                actions.setPullRefreshMode(value)
              }
            }}
            variant="outline"
            size="sm"
          >
            <ToggleGroupItem value="default" className="text-xs">
              {t("appearance.pullRefreshDefault")}
            </ToggleGroupItem>
            <ToggleGroupItem value="spinner" className="text-xs">
              {t("appearance.pullRefreshSpinner")}
            </ToggleGroupItem>
            <ToggleGroupItem value="custom" className="text-xs">
              {t("appearance.pullRefreshCustom")}
            </ToggleGroupItem>
          </ToggleGroup>
        </div>

        {mode === "custom" && (
          <div className="flex flex-col gap-3 px-4 py-4">
            <span className="text-xs text-muted-foreground">{t("appearance.pullRefreshHint")}</span>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/webp,image/gif,image/png,image/jpeg"
                className="hidden"
                onChange={(event) => void handleUpload(event)}
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload data-icon="inline-start" />
                {customUrl ? t("appearance.pullRefreshReplace") : t("appearance.pullRefreshUpload")}
              </Button>
              {customUrl && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void handleReset()}
                >
                  <RotateCcw data-icon="inline-start" />
                  {t("appearance.pullRefreshReset")}
                </Button>
              )}
            </div>
          </div>
        )}
      </GroupedList>
    </div>
  )
}
