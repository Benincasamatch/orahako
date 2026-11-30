import * as React from "react"
import { type VariantProps } from "class-variance-authority"
import { ToggleGroup as ToggleGroupPrimitive } from "radix-ui"

import { useHaptics } from "./haptics"
import { toggleVariants } from "./toggle"
import { cn, type CSSCustomProperties } from "./utils"

const ToggleGroupContext = React.createContext<
  VariantProps<typeof toggleVariants> & {
    spacing?: number
    orientation?: "horizontal" | "vertical"
  }
>({
  size: "default",
  variant: "default",
  spacing: 0,
  orientation: "horizontal",
})

function ToggleGroup({
  className,
  variant,
  size,
  spacing = 0,
  orientation = "horizontal",
  haptics = true,
  style,
  children,
  onValueChange,
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Root> &
  VariantProps<typeof toggleVariants> & {
    spacing?: number
    orientation?: "horizontal" | "vertical"
    haptics?: boolean
  }) {
  const performHaptic = useHaptics()
  const handleValueChange = React.useCallback(
    (next: string & string[]) => {
      if (haptics && (Array.isArray(next) || Boolean(next))) {
        performHaptic("segmentTick")
      }
      ;(onValueChange as ((value: unknown) => void) | undefined)?.(next)
    },
    [haptics, onValueChange, performHaptic]
  )
  const groupStyle: CSSCustomProperties = {
    "--gap": spacing,
    ...style,
  }
  return (
    <ToggleGroupPrimitive.Root
      data-slot="toggle-group"
      data-variant={variant}
      data-size={size}
      data-spacing={spacing}
      data-orientation={orientation}
      style={groupStyle}
      className={cn(
        "group/toggle-group inline-flex w-fit flex-row items-center gap-0.5 rounded-xl bg-muted/75 p-1 data-vertical:flex-col data-vertical:items-stretch",
        spacing > 0 && "gap-[--spacing(var(--gap))]",
        className
      )}
      {...(props as React.ComponentProps<typeof ToggleGroupPrimitive.Root>)}
      onValueChange={handleValueChange as never}
    >
      <ToggleGroupContext.Provider value={{ variant, size, spacing, orientation }}>
        {children}
      </ToggleGroupContext.Provider>
    </ToggleGroupPrimitive.Root>
  )
}

function ToggleGroupItem({
  className,
  children,
  variant = "default",
  size = "default",
  ...props
}: React.ComponentProps<typeof ToggleGroupPrimitive.Item> & VariantProps<typeof toggleVariants>) {
  const context = React.useContext(ToggleGroupContext)

  return (
    <ToggleGroupPrimitive.Item
      data-slot="toggle-group-item"
      data-variant={context.variant || variant}
      data-size={context.size || size}
      data-spacing={context.spacing}
      className={cn(
        "shrink-0 focus:z-10 focus-visible:z-10",
        toggleVariants({
          variant: context.variant || variant,
          size: context.size || size,
        }),
        className
      )}
      {...props}
    >
      {children}
    </ToggleGroupPrimitive.Item>
  )
}

export { ToggleGroup, ToggleGroupItem }
