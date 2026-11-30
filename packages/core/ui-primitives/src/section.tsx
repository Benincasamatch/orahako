import type * as React from "react"
import { Card, CardContent, CardHeader, CardTitle } from "./card"
import { useIsMobile } from "./use-mobile"
import { cn } from "./utils"

export interface SectionCardProps extends Omit<React.ComponentProps<"div">, "title"> {
  readonly title: React.ReactNode
  readonly icon?: React.ReactNode
  readonly action?: React.ReactNode
  /** Overrides mobile detection when callers already compute compact layout. */
  readonly compact?: boolean
  readonly cardClassName?: string
  readonly contentClassName?: string
}

/**
 * Adaptive grouped section container:
 * - Mobile (`compact`): external section header above a clean grouped card.
 * - Desktop: standard Card with CardHeader + CardContent.
 */
function SectionCard({
  title,
  icon,
  action,
  compact,
  className,
  cardClassName,
  contentClassName,
  children,
  ...props
}: SectionCardProps) {
  const isMobile = useIsMobile()
  const useCompact = compact ?? isMobile

  if (useCompact) {
    return (
      <div className={cn("flex min-w-0 flex-col gap-2", className)} {...props}>
        <div className="flex min-w-0 items-center justify-between gap-2 px-1">
          <h2 className="truncate text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {title}
          </h2>
          {action && <div className="flex shrink-0 items-center gap-1">{action}</div>}
        </div>
        <Card className={cn("py-3.5", cardClassName)}>
          <CardContent className={cn("px-4", contentClassName)}>{children}</CardContent>
        </Card>
      </div>
    )
  }

  return (
    <Card className={cn(cardClassName, className)} {...props}>
      <CardHeader className="flex flex-row items-center justify-between gap-2 px-5">
        <CardTitle className="flex min-w-0 items-center gap-2 text-sm font-medium">
          {icon}
          <span className="truncate">{title}</span>
        </CardTitle>
        {action && <div className="flex shrink-0 items-center gap-1">{action}</div>}
      </CardHeader>
      <CardContent className={cn("px-5", contentClassName)}>{children}</CardContent>
    </Card>
  )
}

export { SectionCard }
