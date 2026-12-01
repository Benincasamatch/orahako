import * as React from "react"
import { Drawer as DrawerPrimitive } from "vaul"

import { BackLayer, useBackOpenState } from "./back-layer"
import { useHaptics } from "./haptics"
import { cn } from "./utils"

const DrawerDepthContext = React.createContext(0)

function useDrawerOpenHaptic(open: boolean, haptics: boolean) {
  const performHaptic = useHaptics()
  const prevOpenRef = React.useRef(open)

  React.useEffect(() => {
    if (haptics && open && !prevOpenRef.current) {
      performHaptic("tap")
    }
    prevOpenRef.current = open
  }, [haptics, open, performHaptic])
}

function Drawer({
  haptics = true,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Root> & {
  haptics?: boolean
}) {
  const depth = React.useContext(DrawerDepthContext)
  const { open, onOpenChange } = useBackOpenState(props)
  useDrawerOpenHaptic(open, haptics)
  const handleOpenChange = React.useCallback(
    (nextOpen: boolean) => {
      if (!nextOpen && typeof document !== "undefined") {
        const el = document.activeElement
        if (el instanceof HTMLElement) el.blur()
      }
      onOpenChange?.(nextOpen)
    },
    [onOpenChange]
  )
  return (
    <DrawerDepthContext.Provider value={depth + 1}>
      <BackLayer
        enabled={open}
        onBack={() => {
          if (props.dismissible !== false) handleOpenChange(false)
        }}
      >
        <DrawerPrimitive.Root
          data-slot="drawer"
          {...props}
          open={open}
          onOpenChange={handleOpenChange}
        />
      </BackLayer>
    </DrawerDepthContext.Provider>
  )
}

function DrawerTrigger({ ...props }: React.ComponentProps<typeof DrawerPrimitive.Trigger>) {
  return <DrawerPrimitive.Trigger data-slot="drawer-trigger" {...props} />
}

/**
 * Nested drawer implemented as a stacked `DrawerPrimitive.Root` with elevated
 * z-index rather than `vaul`'s `NestedRoot`, whose parent-scale synchronization
 * skips transitions and gets stuck when controlled via `open` / `onOpenChange`.
 */
function DrawerNested({
  haptics = true,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.NestedRoot> & {
  haptics?: boolean
}) {
  return <Drawer haptics={haptics} {...props} />
}

function DrawerPortal({ ...props }: React.ComponentProps<typeof DrawerPrimitive.Portal>) {
  return <DrawerPrimitive.Portal data-slot="drawer-portal" {...props} />
}

function DrawerClose({ ...props }: React.ComponentProps<typeof DrawerPrimitive.Close>) {
  return <DrawerPrimitive.Close data-slot="drawer-close" {...props} />
}

function DrawerOverlay({
  className,
  style,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Overlay>) {
  const depth = React.useContext(DrawerDepthContext)
  const zIndex = depth > 1 ? 50 + (depth - 1) * 10 : undefined
  return (
    <DrawerPrimitive.Overlay
      data-slot="drawer-overlay"
      style={zIndex !== undefined ? { zIndex, ...style } : style}
      className={cn(
        "fixed inset-0 z-50 bg-black/25 supports-backdrop-filter:backdrop-blur-xs data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0",
        className
      )}
      {...props}
    />
  )
}

function DrawerContent({
  className,
  style,
  children,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Content>) {
  const depth = React.useContext(DrawerDepthContext)
  const zIndex = depth > 1 ? 50 + (depth - 1) * 10 : undefined
  return (
    <DrawerPortal data-slot="drawer-portal">
      <DrawerOverlay />
      <DrawerPrimitive.Content
        data-slot="drawer-content"
        style={zIndex !== undefined ? { zIndex, ...style } : style}
        className={cn(
          "group/drawer-content fixed z-50 flex h-auto flex-col bg-background text-sm text-foreground data-[vaul-drawer-direction=bottom]:inset-x-0 data-[vaul-drawer-direction=bottom]:bottom-0 data-[vaul-drawer-direction=bottom]:mt-24 data-[vaul-drawer-direction=bottom]:max-h-[85vh] data-[vaul-drawer-direction=bottom]:rounded-t-3xl data-[vaul-drawer-direction=bottom]:border-t data-[vaul-drawer-direction=bottom]:border-border/50 data-[vaul-drawer-direction=bottom]:pb-[var(--safe-area-inset-bottom,env(safe-area-inset-bottom))] data-[vaul-drawer-direction=left]:inset-y-0 data-[vaul-drawer-direction=left]:left-0 data-[vaul-drawer-direction=left]:w-3/4 data-[vaul-drawer-direction=left]:rounded-r-2xl data-[vaul-drawer-direction=left]:border-r data-[vaul-drawer-direction=right]:inset-y-0 data-[vaul-drawer-direction=right]:right-0 data-[vaul-drawer-direction=right]:w-3/4 data-[vaul-drawer-direction=right]:rounded-l-2xl data-[vaul-drawer-direction=right]:border-l data-[vaul-drawer-direction=top]:inset-x-0 data-[vaul-drawer-direction=top]:top-0 data-[vaul-drawer-direction=top]:mb-24 data-[vaul-drawer-direction=top]:max-h-[85vh] data-[vaul-drawer-direction=top]:rounded-b-3xl data-[vaul-drawer-direction=top]:border-b data-[vaul-drawer-direction=left]:sm:max-w-sm data-[vaul-drawer-direction=right]:sm:max-w-sm",
          className
        )}
        {...props}
      >
        <div className="mx-auto mt-3 hidden h-1 w-10 shrink-0 rounded-full bg-foreground/15 group-data-[vaul-drawer-direction=bottom]/drawer-content:block" />
        {children}
      </DrawerPrimitive.Content>
    </DrawerPortal>
  )
}

function DrawerHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-header"
      className={cn(
        "flex flex-col gap-0.5 p-4 group-data-[vaul-drawer-direction=bottom]/drawer-content:text-center group-data-[vaul-drawer-direction=top]/drawer-content:text-center md:gap-0.5 md:text-left",
        className
      )}
      {...props}
    />
  )
}

function DrawerFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="drawer-footer"
      className={cn("mt-auto flex flex-col gap-2 p-4", className)}
      {...props}
    />
  )
}

function DrawerTitle({ className, ...props }: React.ComponentProps<typeof DrawerPrimitive.Title>) {
  return (
    <DrawerPrimitive.Title
      data-slot="drawer-title"
      className={cn("font-heading text-base font-medium text-foreground", className)}
      {...props}
    />
  )
}

function DrawerDescription({
  className,
  ...props
}: React.ComponentProps<typeof DrawerPrimitive.Description>) {
  return (
    <DrawerPrimitive.Description
      data-slot="drawer-description"
      className={cn("text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Drawer,
  DrawerNested,
  DrawerPortal,
  DrawerOverlay,
  DrawerTrigger,
  DrawerClose,
  DrawerContent,
  DrawerHeader,
  DrawerFooter,
  DrawerTitle,
  DrawerDescription,
}
