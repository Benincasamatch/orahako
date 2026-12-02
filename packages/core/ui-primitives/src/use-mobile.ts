import { useEffect, useState } from "react"

export const MOBILE_BREAKPOINT_QUERY = "(max-width: 767px)"

let sharedMql: MediaQueryList | null = null
let sharedMatchMedia: typeof window.matchMedia | null = null
const listeners = new Set<(matches: boolean) => void>()

function handleMediaChange(event: MediaQueryListEvent): void {
  for (const listener of listeners) {
    listener(event.matches)
  }
}

function getMediaQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null
  if (!sharedMql || sharedMatchMedia !== window.matchMedia) {
    if (sharedMql) {
      sharedMql.removeEventListener("change", handleMediaChange)
    }
    sharedMatchMedia = window.matchMedia
    sharedMql = window.matchMedia(MOBILE_BREAKPOINT_QUERY)
    sharedMql.addEventListener("change", handleMediaChange)
  }
  return sharedMql
}

export function useIsMobile(): boolean {
  const [isMobile, setIsMobile] = useState<boolean>(() => getMediaQuery()?.matches ?? false)

  useEffect(() => {
    const query = getMediaQuery()
    if (!query) return
    setIsMobile(query.matches)
    listeners.add(setIsMobile)
    return () => {
      listeners.delete(setIsMobile)
      if (listeners.size === 0 && sharedMql) {
        sharedMql.removeEventListener("change", handleMediaChange)
        sharedMql = null
        sharedMatchMedia = null
      }
    }
  }, [])

  return isMobile
}
