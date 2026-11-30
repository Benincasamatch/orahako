import { useCallback, useEffect, useRef } from "react"
import { useHaptics } from "./haptics"

export function useLongPress(onLongPress: () => void, ms = 500) {
  const performHaptic = useHaptics()
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const stop = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current)
      timer.current = null
    }
  }, [])

  const start = useCallback(() => {
    stop()
    timer.current = setTimeout(() => {
      timer.current = null
      performHaptic("longPress")
      onLongPress()
    }, ms)
  }, [onLongPress, ms, performHaptic, stop])

  useEffect(() => stop, [stop])

  return {
    onTouchStart: start,
    onTouchEnd: stop,
    onTouchCancel: stop,
    onMouseDown: start,
    onMouseUp: stop,
    onMouseLeave: stop,
  }
}
