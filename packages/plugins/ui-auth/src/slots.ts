import "@orahako/sdk"
import type { CredentialInput } from "@orahako/academic-sdk"

export interface AuthLoginFooterOwner {
  readonly schoolId: string | null
  readonly disabled: boolean
}

export interface AuthLoginMethodOwner {
  readonly schoolId: string | null
  readonly schoolName: string
  readonly view: "tab" | "panel"
  readonly active: boolean
  readonly disabled: boolean
  readonly tabId: string
  readonly panelId: string
  select(): void
  setStage(stage: "credentials" | "verification"): void
  setBusy(busy: boolean): void
  complete(credential: CredentialInput, artifacts?: Readonly<Record<string, string>>): void
}

declare module "@orahako/sdk" {
  interface SlotMap {
    "shell.banner": { kind: "list"; owner: Record<string, never> }
    "shell.activity": { kind: "list"; owner: Record<string, never> }
    "profile.header": { kind: "single"; owner: Record<string, never> }
    "profile.accountActions": { kind: "list"; owner: Record<string, never> }
    "settings.account": { kind: "list"; owner: Record<string, never> }
    "auth.login.footer": { kind: "list"; owner: AuthLoginFooterOwner }
    "auth.login.methods": { kind: "keyed"; owner: AuthLoginMethodOwner }
  }
}
