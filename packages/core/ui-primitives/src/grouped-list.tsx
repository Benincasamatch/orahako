import type * as React from "react"
import { ChevronRight } from "lucide-react"
import { Card, CardContent } from "./card"
import { cn } from "./utils"

export interface GroupedListProps extends React.ComponentProps<"div"> {
  /**
   * Divider inset between rows:
   * - "icon": aligns divider with text start after a 28px icon badge (`left-14 right-4`).
   * - "edge": symmetric horizontal inset (`inset-x-4`).
   * - "none": no automatic row dividers.
   */
  readonly inset?: "icon" | "edge" | "none"
  readonly contentClassName?: string
}

const INSET_DIVIDER_CLASSES: Record<NonNullable<GroupedListProps["inset"]>, string> = {
  icon: "[&>*:not(:first-child)]:relative [&>*:not(:first-child)]:before:pointer-events-none [&>*:not(:first-child)]:before:absolute [&>*:not(:first-child)]:before:right-4 [&>*:not(:first-child)]:before:left-14 [&>*:not(:first-child)]:before:top-0 [&>*:not(:first-child)]:before:h-px [&>*:not(:first-child)]:before:bg-border/60",
  edge: "[&>*:not(:first-child)]:relative [&>*:not(:first-child)]:before:pointer-events-none [&>*:not(:first-child)]:before:absolute [&>*:not(:first-child)]:before:inset-x-4 [&>*:not(:first-child)]:before:top-0 [&>*:not(:first-child)]:before:h-px [&>*:not(:first-child)]:before:bg-border/60",
  none: "",
}

function GroupedList({
  inset = "edge",
  className,
  contentClassName,
  children,
  ...props
}: GroupedListProps) {
  return (
    <Card
      className={cn(
        "shrink-0 py-0 [[data-slot=dialog-content]_&]:bg-muted/45 [[data-slot=dialog-content]_&]:shadow-none [[data-slot=dialog-content]_&]:ring-0",
        className
      )}
      {...props}
    >
      <CardContent
        className={cn("flex flex-col px-0 py-0.5", INSET_DIVIDER_CLASSES[inset], contentClassName)}
      >
        {children}
      </CardContent>
    </Card>
  )
}

function GroupedListIcon({ className, ...props }: React.ComponentProps<"span">) {
  return (
    <span
      data-slot="grouped-list-icon"
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary/85 dark:bg-primary/14 dark:text-primary/90",
        className
      )}
      {...props}
    />
  )
}

export interface GroupedListItemProps extends Omit<React.ComponentProps<"div">, "title"> {
  readonly icon?: React.ReactNode
  readonly title: React.ReactNode
  readonly description?: React.ReactNode
  readonly trailing?: React.ReactNode
  readonly chevron?: boolean
  readonly disabled?: boolean
  readonly onClick?: () => void
}

function GroupedListItem({
  icon,
  title,
  description,
  trailing,
  chevron = false,
  disabled = false,
  onClick,
  className,
  ...props
}: GroupedListItemProps) {
  const inner = (
    <>
      {icon !== undefined && <GroupedListIcon>{icon}</GroupedListIcon>}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[15px] leading-snug font-normal text-foreground">
          {title}
        </span>
        {description && (
          <span className="truncate text-xs text-muted-foreground">{description}</span>
        )}
      </div>
      {trailing && <div className="flex shrink-0 items-center gap-1.5">{trailing}</div>}
      {chevron && <ChevronRight className="size-4 shrink-0 text-muted-foreground/70" />}
    </>
  )

  const sharedClass = cn(
    "flex w-full items-center gap-3 px-4 py-3 text-left transition-colors",
    onClick && !disabled && "cursor-pointer active:bg-muted/60",
    disabled && "opacity-50",
    className
  )

  if (onClick) {
    return (
      <button
        type="button"
        disabled={disabled}
        onClick={onClick}
        className={sharedClass}
        {...(props as React.ComponentProps<"button">)}
      >
        {inner}
      </button>
    )
  }

  return (
    <div className={sharedClass} {...props}>
      {inner}
    </div>
  )
}

export { GroupedList, GroupedListIcon, GroupedListItem }
