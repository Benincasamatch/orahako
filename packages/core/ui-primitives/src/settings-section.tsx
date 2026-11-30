import type { ComponentProps, ReactNode } from "react"

import { cn } from "./utils"

export interface SettingsSectionProps extends Omit<ComponentProps<"section">, "title"> {
  title: ReactNode
  children?: ReactNode
}

export function SettingsSection({ title, children, className, ...props }: SettingsSectionProps) {
  return (
    <section className={cn("flex shrink-0 flex-col gap-2", className)} {...props}>
      <h2 className="px-1 text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {title}
      </h2>
      {children}
    </section>
  )
}
