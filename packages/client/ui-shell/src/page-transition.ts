export type PageOutletTransitionMode = "none" | "enter" | "glass"

// Fixed overlays (dialogs, drawers, sheets) render inside the outlet's DOM subtree but
// are not page content; their `.bg-card` faces must never receive the page fade.
const NOT_IN_OVERLAY = ':not(:where([role="dialog"], [role="dialog"] *))'

const GLASS_FADE_TARGETS = `
:where([data-shell-page-outlet][data-shell-transition="glass"] .bg-card:not(.bg-card .bg-card))${NOT_IN_OVERLAY},
:where(
  [data-shell-page-outlet][data-shell-transition="glass"],
  [data-shell-page-outlet][data-shell-transition="glass"] :has(.bg-card):not(.bg-card):not(.bg-card *)
) > :where(:not(.bg-card):not(:has(.bg-card)))${NOT_IN_OVERLAY}
`.trim()

/**
 * Self-contained, pure-CSS page transition stylesheet for DefaultShell.
 *
 * - Standard mode (`enter`): animates `opacity` + upward `translate3d` directly
 *   on `[data-shell-page-outlet]` with zero capture frames and zero `filter`
 *   (unlike `tw-animate-css`'s `animate-in`, which injects `filter: blur(0)`).
 * - Glass + background mode (`glass`): animates only `translate3d` on
 *   `[data-shell-page-outlet]` (no `opacity` on any ancestor of `.bg-card`, so
 *   zero Backdrop Roots block live `backdrop-filter`) while fading each
 *   top-level `.bg-card` and each non-card branch directly at zero specificity
 *   (`:where(...)`), so element-level animations like `animate-pulse` /
 *   `animate-spin` remain untouched. Overlays rendered inline in the outlet
 *   (`role="dialog"`, e.g. the grade gacha) are excluded: fading a card face
 *   that must stay hidden until flipped leaks the grade before the reveal.
 */
export const PAGE_TRANSITION_STYLE = `
@keyframes orahako-shell-page-enter {
  from {
    opacity: 0;
    transform: translate3d(0, 0.5rem, 0);
  }
  to {
    opacity: 1;
    transform: translate3d(0, 0, 0);
  }
}
@keyframes orahako-shell-page-slide {
  from {
    transform: translate3d(0, 0.5rem, 0);
  }
  to {
    transform: translate3d(0, 0, 0);
  }
}
@keyframes orahako-shell-page-fade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
@keyframes orahako-header-title-in {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
@keyframes orahako-header-title-out {
  from {
    opacity: 1;
  }
  to {
    opacity: 0;
  }
}
[data-shell-page-outlet][data-shell-transition="enter"] {
  animation: orahako-shell-page-enter 500ms cubic-bezier(0.22, 1, 0.36, 1);
}
[data-shell-page-outlet][data-shell-transition="glass"] {
  animation: orahako-shell-page-slide 500ms cubic-bezier(0.22, 1, 0.36, 1);
}
${GLASS_FADE_TARGETS} {
  animation: orahako-shell-page-fade 500ms cubic-bezier(0.22, 1, 0.36, 1);
}
[data-shell-header-title="in"] {
  animation: orahako-header-title-in 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
[data-shell-header-title="out"] {
  animation: orahako-header-title-out 110ms ease-out both;
}
@media (prefers-reduced-motion: reduce) {
  [data-shell-page-outlet][data-shell-transition],
  [data-shell-header-title],
  ${GLASS_FADE_TARGETS} {
    animation: none;
  }
}
`.trim()

export function resolvePageOutletTransitionMode({
  fullscreen,
  hasBackground,
  isGlassCards,
}: {
  readonly fullscreen: boolean
  readonly hasBackground: boolean
  readonly isGlassCards: boolean
}): PageOutletTransitionMode {
  if (fullscreen) return "none"
  if (hasBackground && isGlassCards) return "glass"
  return "enter"
}
