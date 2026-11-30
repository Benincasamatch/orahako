import { describe, expect, it, vi } from "vitest"
import { createObservableSource, type ObservableSource } from "@orahako/sdk"
import type { QueryActivitySnapshot } from "@orahako/academic-sdk"
import { refreshActiveQueries, type RefreshableQueryService } from "../src/refresh"

interface TestActivity extends ObservableSource<QueryActivitySnapshot> {
  set(next: QueryActivitySnapshot): void
}

function createQueryService(
  refresh: (activity: TestActivity) => void
): RefreshableQueryService & { readonly invalidate: ReturnType<typeof vi.fn> } {
  const activity = createObservableSource<QueryActivitySnapshot>({
    refreshingCount: 0,
    staleCount: 0,
  })
  const invalidate = vi.fn(() => refresh(activity))
  return { invalidate, activity }
}

describe("refreshActiveQueries", () => {
  it("invalidates active queries and resolves after activity settles", async () => {
    vi.useFakeTimers()
    try {
      const query = createQueryService((activity) => {
        activity.set({ refreshingCount: 1, staleCount: 1 })
        setTimeout(() => activity.set({ refreshingCount: 0, staleCount: 0 }), 5)
      })

      const pending = refreshActiveQueries(query)
      await vi.runAllTimersAsync()
      await pending

      expect(query.invalidate).toHaveBeenCalledOnce()
      expect(query.activity.getSnapshot()).toEqual({ refreshingCount: 0, staleCount: 0 })
    } finally {
      vi.useRealTimers()
    }
  })

  it("returns after the timeout when activity never settles", async () => {
    vi.useFakeTimers()
    try {
      const query = createQueryService((activity) => {
        activity.set({ refreshingCount: 1, staleCount: 1 })
      })

      const pending = refreshActiveQueries(query, 10)
      await vi.advanceTimersByTimeAsync(10)
      await pending

      expect(query.invalidate).toHaveBeenCalledOnce()
      expect(query.activity.getSnapshot()).toEqual({ refreshingCount: 1, staleCount: 1 })
    } finally {
      vi.useRealTimers()
    }
  })
})
