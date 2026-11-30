import { Toaster as Sonner, type ToasterProps } from "sonner"
import {
  CircleCheckIcon,
  InfoIcon,
  Loader2Icon,
  OctagonXIcon,
  TriangleAlertIcon,
} from "lucide-react"

import { useIsMobile } from "./use-mobile"
import type { CSSCustomProperties } from "./utils"

function Toaster({ theme = "system", style, ...props }: ToasterProps) {
  const isMobile = useIsMobile()
  const toasterStyle: CSSCustomProperties = {
    "--normal-bg": "color-mix(in oklch, var(--popover) 92%, transparent)",
    "--normal-text": "var(--popover-foreground)",
    "--normal-border": "color-mix(in oklch, var(--foreground) 8%, transparent)",
    "--border-radius": "1rem",
    ...(isMobile ? { "--width": "min(20rem, calc(100vw - 2rem))" } : {}),
    ...style,
  }

  return (
    <Sonner
      theme={theme}
      className="toaster group"
      position={isMobile ? "top-center" : "bottom-right"}
      mobileOffset={{
        top: "calc(0.5rem + var(--safe-area-inset-top, env(safe-area-inset-top)))",
        bottom: "0.5rem",
        left: "0.75rem",
        right: "0.75rem",
      }}
      icons={{
        success: <CircleCheckIcon className="size-4 text-emerald-600 dark:text-emerald-400" />,
        info: <InfoIcon className="size-4 text-muted-foreground" />,
        warning: <TriangleAlertIcon className="size-4 text-amber-500 dark:text-amber-400" />,
        error: <OctagonXIcon className="size-4 text-destructive" />,
        loading: <Loader2Icon className="size-4 animate-spin text-muted-foreground" />,
      }}
      style={toasterStyle}
      toastOptions={{
        classNames: {
          toast: isMobile ? "cn-toast cn-toast-mobile" : "cn-toast",
          title: "font-medium tracking-[-0.01em]",
          description: "text-muted-foreground",
          actionButton: "rounded-lg",
          cancelButton: "rounded-lg",
        },
      }}
      {...props}
    />
  )
}

export { Toaster, type ToasterProps }
