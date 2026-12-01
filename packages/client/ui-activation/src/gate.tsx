import { useState, type ReactNode } from "react"
import type { DerivedComponentProps, ObservableSource, SlotComponentOwner } from "@orahako/sdk"
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "@orahako/ui-primitives"
import type { ActivationDictionary } from "./dictionary"
import type { ActivationStore } from "./store"

declare module "@orahako/sdk" {
  interface SlotMap {
    "shell.gate": { kind: "chain"; owner: Record<string, never> }
  }
}

export interface ActivationGateInject {
  readonly required: boolean
  readonly isNative: boolean
  readonly verifyToken: (token: string) => Promise<"ok" | "invalid" | "network">
  readonly hooks: {
    readonly hydrated: ObservableSource<boolean>
  }
}

export type ActivationGateProps = DerivedComponentProps<
  SlotComponentOwner<"shell.gate">,
  ActivationDictionary,
  undefined,
  ActivationStore,
  ActivationGateInject
>

export function ActivationGate(props: ActivationGateProps): ReactNode {
  const { t, children, required, isNative, verifyToken, actions, useStore, useHydrated } = props
  const token = useStore((state) => state.token)
  const hydrated = useHydrated()
  const [input, setInput] = useState("")
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<"invalid" | "network" | null>(null)

  if (isNative || !required) {
    return <>{children}</>
  }
  if (!hydrated) {
    return null
  }
  if (token && token.length > 0) {
    return <>{children}</>
  }

  const submit = async () => {
    const value = input.trim()
    if (!value || submitting) return
    setSubmitting(true)
    setError(null)
    try {
      const outcome = await verifyToken(value)
      if (outcome === "ok") {
        actions.setToken(value)
        setInput("")
      } else {
        setError(outcome)
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <CardTitle>{t("activation.title")}</CardTitle>
          <CardDescription>{t("activation.description")}</CardDescription>
        </CardHeader>
        <CardContent>
          <form
            className="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              void submit()
            }}
          >
            <Input
              type="&#112;assword"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder={t("activation.placeholder")}
              autoFocus
              autoComplete="off"
            />
            {error && (
              <p className="text-sm text-destructive">
                {error === "invalid" ? t("activation.invalid") : t("activation.networkError")}
              </p>
            )}
            <Button type="submit" disabled={submitting || !input.trim()}>
              {submitting ? t("activation.verifying") : t("activation.submit")}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
