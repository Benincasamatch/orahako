import type { ReactNode } from "react"

/**
 * Shared Tailwind-styled HTML element renderers compatible with `react-markdown`'s
 * `components` prop, keeping release notes and announcements visually consistent.
 */
export const markdownComponents = {
  h1: ({ children }: { children?: ReactNode }) => (
    <h1 className="mt-3 mb-1 text-lg font-semibold">{children}</h1>
  ),
  h2: ({ children }: { children?: ReactNode }) => (
    <h2 className="mt-3 mb-1 text-base font-medium">{children}</h2>
  ),
  h3: ({ children }: { children?: ReactNode }) => (
    <h3 className="mt-2 mb-1 text-sm font-medium">{children}</h3>
  ),
  p: ({ children }: { children?: ReactNode }) => (
    <p className="text-sm leading-relaxed text-muted-foreground">{children}</p>
  ),
  ul: ({ children }: { children?: ReactNode }) => (
    <ul className="list-inside list-disc space-y-0.5 text-sm text-muted-foreground">{children}</ul>
  ),
  ol: ({ children }: { children?: ReactNode }) => (
    <ol className="list-inside list-decimal space-y-0.5 text-sm text-muted-foreground">
      {children}
    </ol>
  ),
  li: ({ children }: { children?: ReactNode }) => <li className="text-sm">{children}</li>,
  a: ({ children, href }: { children?: ReactNode; href?: string }) => (
    <a
      href={href}
      className="wrap-anywhere text-primary underline underline-offset-2"
      target="_blank"
      rel="noopener noreferrer"
    >
      {children}
    </a>
  ),
  code: ({ children }: { children?: ReactNode }) => (
    <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs wrap-anywhere">{children}</code>
  ),
  pre: ({ children }: { children?: ReactNode }) => (
    <pre className="max-w-full overflow-x-auto rounded-md bg-muted p-2 font-mono text-xs">
      {children}
    </pre>
  ),
  strong: ({ children }: { children?: ReactNode }) => (
    <strong className="font-semibold text-foreground">{children}</strong>
  ),
  em: ({ children }: { children?: ReactNode }) => <em className="italic">{children}</em>,
  blockquote: ({ children }: { children?: ReactNode }) => (
    <blockquote className="border-l-2 border-muted-foreground/30 pl-3 text-muted-foreground italic">
      {children}
    </blockquote>
  ),
}
