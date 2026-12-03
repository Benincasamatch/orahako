import { lazy, Suspense, useCallback, type ReactNode } from "react"
import type { DerivedComponentProps, SlotComponentOwner, TranslationKeyOf } from "@orahako/sdk"

const LazyMarkdown = lazy(() => import("react-markdown"))
import type { AnnouncementLevel } from "./contract"
import {
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  markdownComponents,
} from "@orahako/ui-primitives"
import type { AnnouncementDictionary } from "./dictionary"
import type { AnnouncementStore } from "./store"

declare module "@orahako/sdk" {
  interface SlotMap {
    "shell.overlay": { kind: "list"; owner: Record<string, never> }
  }
}

export interface AnnouncementDialogInject {
  readonly dismiss: (id: string) => void
}

export type AnnouncementDialogProps = DerivedComponentProps<
  SlotComponentOwner<"shell.overlay">,
  AnnouncementDictionary,
  undefined,
  AnnouncementStore,
  AnnouncementDialogInject
>

const LEVEL_BADGE_CLASS: Record<AnnouncementLevel, string> = {
  info: "bg-blue-100 text-blue-800 dark:bg-blue-900 dark:text-blue-200 hover:bg-blue-100",
  warning: "bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200 hover:bg-amber-100",
  critical: "bg-red-100 text-red-800 dark:bg-red-900 dark:text-red-200 hover:bg-red-100",
}

const LEVEL_LABEL_KEY: Record<AnnouncementLevel, TranslationKeyOf<AnnouncementDictionary>> = {
  info: "announcement.levelInfo",
  warning: "announcement.levelWarning",
  critical: "announcement.levelCritical",
}

export function AnnouncementDialog(props: AnnouncementDialogProps): ReactNode {
  const { t, useStore, actions, dismiss } = props
  const announcementInfo = useStore((state) => state.announcement)
  const open = useStore((state) => state.open)

  const handleClose = useCallback(() => {
    actions.close()
  }, [actions])

  const handleDismiss = useCallback(() => {
    if (announcementInfo?.id) {
      dismiss(announcementInfo.id)
    }
    actions.close()
  }, [actions, announcementInfo, dismiss])

  if (!announcementInfo) return null

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) handleClose()
      }}
    >
      <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden" showCloseButton={false}>
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Badge className={LEVEL_BADGE_CLASS[announcementInfo.level]}>
              {t(LEVEL_LABEL_KEY[announcementInfo.level])}
            </Badge>
            <DialogTitle>{announcementInfo.title}</DialogTitle>
          </div>
          <DialogDescription className="sr-only">
            {t("announcement.dialogDescription")}
          </DialogDescription>
        </DialogHeader>

        <div className="my-4 min-h-0 min-w-0 flex-1 touch-pan-y overflow-x-hidden overflow-y-auto overscroll-x-none">
          {announcementInfo.content ? (
            <div className="max-w-full min-w-0 space-y-2 overflow-x-clip text-sm wrap-anywhere">
              <Suspense
                fallback={<p className="whitespace-pre-wrap">{announcementInfo.content}</p>}
              >
                <LazyMarkdown components={markdownComponents}>
                  {announcementInfo.content}
                </LazyMarkdown>
              </Suspense>
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{t("announcement.noContent")}</p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={handleClose}>
            {t("announcement.gotIt")}
          </Button>
          <Button variant="secondary" onClick={handleDismiss}>
            {t("announcement.dismiss")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
