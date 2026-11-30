import * as React from "react"
import { Switch as SwitchPrimitive } from "radix-ui"

import { useHaptics } from "./haptics"
import { cn } from "./utils"

function Switch({
  className,
  size = "default",
  haptics = true,
  onCheckedChange,
  ...props
}: React.ComponentProps<typeof SwitchPrimitive.Root> & {
  size?: "sm" | "default"
  haptics?: boolean
}) {
  const performHaptic = useHaptics()
  const handleCheckedChange = React.useCallback(
    (checked: boolean) => {
      if (haptics) {
        performHaptic(checked ? "toggleOn" : "toggleOff")
      }
      onCheckedChange?.(checked)
    },
    [haptics, onCheckedChange, performHaptic]
  )

  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      data-size={size}
      onCheckedChange={handleCheckedChange}
      className={cn(
        "peer group/switch relative inline-flex shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-200 outline-none after:absolute after:-inset-x-2 after:-inset-y-2 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive aria-invalid:ring-3 aria-invalid:ring-destructive/20 data-[size=default]:h-6 data-[size=default]:w-11 data-[size=sm]:h-5 data-[size=sm]:w-9 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/40 data-checked:bg-foreground/90 dark:data-checked:bg-foreground/90 data-unchecked:bg-foreground/15 dark:data-unchecked:bg-foreground/20 data-disabled:cursor-not-allowed data-disabled:opacity-50",
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className="pointer-events-none block rounded-full bg-white shadow-[0_1px_3px_oklch(0_0_0/0.22),0_0_0_0.5px_oklch(0_0_0/0.04)] ring-0 transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-data-[size=default]/switch:size-5 group-data-[size=sm]/switch:size-4 dark:bg-background group-data-[size=default]/switch:data-checked:translate-x-5 group-data-[size=sm]/switch:data-checked:translate-x-4 group-data-[size=default]/switch:data-unchecked:translate-x-0 group-data-[size=sm]/switch:data-unchecked:translate-x-0 dark:data-unchecked:bg-foreground/85"
      />
    </SwitchPrimitive.Root>
  )
}

export { Switch }
