import { clsx, type ClassValue } from "clsx"
import { twMerge } from "tailwind-merge"
import type { CSSProperties, MouseEvent } from "react"

export type CSSCustomProperties = CSSProperties & Record<`--${string}`, string | number | undefined>

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

/**
 * Intercept plain primary-button clicks on `<a>` elements for client-side routing
 * while letting modified clicks (Ctrl/Cmd/Shift/Alt/middle-click) open natively.
 */
export function handleSpaClick(event: MouseEvent<HTMLAnchorElement>, navigate: () => void): void {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return
  }
  event.preventDefault()
  navigate()
}

/**
 * Move focus off background elements before opening a modal/drawer so Radix/Vaul
 * does not apply `aria-hidden` onto an ancestor of a focused element.
 */
export function blurActiveElement() {
  if (typeof document === "undefined") return
  const el = document.activeElement
  if (el instanceof HTMLElement && el !== document.body) el.blur()
}
