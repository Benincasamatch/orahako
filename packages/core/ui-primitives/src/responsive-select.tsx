import { useState } from "react"
import { ChevronDownIcon } from "lucide-react"

import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerNested,
  DrawerTitle,
} from "./drawer"
import { FilterOptionList } from "./filter-drawer"
import { useHaptics } from "./haptics"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "./select"
import { useIsMobile } from "./use-mobile"
import { cn } from "./utils"

export interface ResponsiveSelectItem {
  value: string
  label: string
}

export interface ResponsiveSelectProps {
  value: string
  onValueChange: (value: string) => void
  items: ReadonlyArray<ResponsiveSelectItem>
  placeholder?: string
  title?: string
  nested?: boolean
  className?: string
  id?: string
  ariaLabel?: string
}

export function ResponsiveSelect({
  value,
  onValueChange,
  items,
  placeholder,
  title,
  nested,
  className,
  id,
  ariaLabel,
}: ResponsiveSelectProps) {
  const isMobile = useIsMobile()
  const performHaptic = useHaptics()
  const [open, setOpen] = useState(false)
  const activeLabel = items.find((item) => item.value === value)?.label
  const DrawerRoot = nested ? DrawerNested : Drawer

  const handleSelect = (nextValue: string) => {
    if (nextValue !== value) {
      performHaptic("segmentTick")
    }
    onValueChange(nextValue)
  }

  if (!isMobile) {
    return (
      <Select value={value} onValueChange={handleSelect}>
        <SelectTrigger id={id} aria-label={ariaLabel} className={cn("w-full", className)}>
          <SelectValue placeholder={placeholder} />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    )
  }

  return (
    <>
      <button
        type="button"
        id={id}
        data-slot="select-trigger"
        aria-label={ariaLabel}
        onClick={(e) => {
          e.currentTarget.blur()
          setOpen(true)
        }}
        className={cn(
          "flex h-9 w-full items-center justify-between gap-1.5 rounded-xl border border-foreground/[0.08] bg-card py-2 pr-2.5 pl-3 text-sm whitespace-nowrap shadow-[0_1px_2px_oklch(0_0_0/0.03)] transition-colors outline-none select-none active:bg-muted/60 dark:border-foreground/[0.11] dark:bg-card dark:shadow-none",
          className
        )}
      >
        <span className={cn("line-clamp-1", !activeLabel && "text-muted-foreground")}>
          {activeLabel ?? placeholder}
        </span>
        <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground" />
      </button>
      <DrawerRoot open={open} onOpenChange={setOpen}>
        <DrawerContent>
          <DrawerHeader>
            <DrawerTitle>{title ?? placeholder ?? ""}</DrawerTitle>
            <DrawerDescription className="sr-only">{title ?? placeholder ?? ""}</DrawerDescription>
          </DrawerHeader>
          <div className="px-4 pb-6">
            <FilterOptionList
              items={items}
              value={value}
              onChange={(nextValue) => {
                handleSelect(nextValue)
                setOpen(false)
              }}
            />
          </div>
        </DrawerContent>
      </DrawerRoot>
    </>
  )
}
