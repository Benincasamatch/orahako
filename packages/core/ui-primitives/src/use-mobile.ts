import { useEffect, useState } from "react"

export const MOBILE_BREAKPOINT_QUERY = "(max-width: 767px)"

let sharedMql: MediaQueryList | null = null
const listeners = new Set<(matches: boolean) => void>()

function getMediaQuery(): MediaQueryList | null {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return null
  if (!sharedMql) {
    sharedMql = window.matchMedia(MOBILE_BREAKPOINT_QUERY)
    sharedMql.addEventListener("change", (event) => {
      for (const listener of listeners) {
        listener(event.matches)
      }
    })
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
    }
  }, [])

  return isMobile
}
