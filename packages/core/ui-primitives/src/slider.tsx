import * as React from "react"
import { Slider as SliderPrimitive } from "radix-ui"

import { useHaptics } from "./haptics"
import { cn } from "./utils"

function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  haptics = true,
  onValueChange,
  ...props
}: React.ComponentProps<typeof SliderPrimitive.Root> & {
  haptics?: boolean
}) {
  const performHaptic = useHaptics()
  const _values = React.useMemo(
    () => (Array.isArray(value) ? value : Array.isArray(defaultValue) ? defaultValue : [min, max]),
    [value, defaultValue, min, max]
  )
  const lastValuesRef = React.useRef<readonly number[]>(_values)

  const handleValueChange = React.useCallback(
    (next: number[]) => {
      const prev = lastValuesRef.current
      const changed =
        next.length !== prev.length || next.some((item, index) => item !== prev[index])
      lastValuesRef.current = next
      if (haptics && changed) {
        performHaptic("segmentFrequentTick")
      }
      onValueChange?.(next)
    },
    [haptics, onValueChange, performHaptic]
  )

  return (
    <SliderPrimitive.Root
      data-slot="slider"
      defaultValue={defaultValue}
      value={value}
      min={min}
      max={max}
      onValueChange={handleValueChange}
      className={cn(
        "relative flex w-full touch-none items-center select-none data-disabled:opacity-50 data-vertical:h-full data-vertical:min-h-40 data-vertical:w-auto data-vertical:flex-col",
        className
      )}
      {...props}
    >
      <SliderPrimitive.Track
        data-slot="slider-track"
        className="relative grow overflow-hidden rounded-full bg-foreground/12 dark:bg-foreground/18 data-horizontal:h-1.5 data-horizontal:w-full data-vertical:h-full data-vertical:w-1.5"
      >
        <SliderPrimitive.Range
          data-slot="slider-range"
          className="absolute rounded-full bg-foreground/85 select-none dark:bg-foreground/90 data-horizontal:h-full data-vertical:w-full"
        />
      </SliderPrimitive.Track>
      {Array.from({ length: _values.length }, (_, index) => (
        <SliderPrimitive.Thumb
          data-slot="slider-thumb"
          key={index}
          className="relative block size-5 shrink-0 rounded-full bg-white shadow-[0_1px_4px_oklch(0_0_0/0.22),0_0_0_0.5px_oklch(0_0_0/0.06)] ring-ring/40 transition-transform select-none after:absolute after:-inset-2 hover:scale-105 focus-visible:ring-3 focus-visible:outline-hidden active:scale-110 disabled:pointer-events-none disabled:opacity-50"
        />
      ))}
    </SliderPrimitive.Root>
  )
}

export { Slider }
