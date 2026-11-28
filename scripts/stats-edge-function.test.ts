import { afterEach, describe, expect, it, vi } from "vitest"
import { onRequestOptions, onRequestPost } from "../website/edge-functions/api/stats.js"

afterEach(() => {
  vi.unstubAllGlobals()
})

describe("EdgeOne /api/stats legacy forwarder", () => {
  it("transforms legacy payload into Umami event and forwards UA and client IP", async () => {
    const fetchMock = vi.fn(
      async (_url: RequestInfo | URL, _init?: RequestInit) =>
        new Response(JSON.stringify({ ok: true }), { status: 200 })
    )
    vi.stubGlobal("fetch", fetchMock)

    const res = await onRequestPost({
      request: new Request("https://orahako.welain.com/api/stats", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "accept-language": "en-US,en;q=0.9",
          "eo-connecting-ip": "203.0.113.10",
        },
        body: JSON.stringify({
          version: "0.14.0",
          viewport: "393x852",
          screen: "393x852",
          platform: "android",
          ua: "OrahakoLegacy/0.14",
        }),
      }),
    })

    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ success: true })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const [url, init] = fetchMock.mock.calls[0]!
    expect(url).toBe("https://api.welain.com/ciallo")
    expect(init?.method).toBe("POST")
    expect(init?.headers).toEqual({
      "Content-Type": "application/json",
      "User-Agent": "OrahakoLegacy/0.14",
      "X-Forwarded-For": "203.0.113.10",
    })
    expect(JSON.parse(String(init?.body))).toEqual({
      type: "event",
      payload: {
        website: "02ee29ca-b04e-4ddb-8361-9a061ea8818c",
        hostname: "orahako.welain.com",
        screen: "393x852",
        language: "en-US",
        url: "/",
        name: "app-launch",
        data: {
          version: "0.14.0",
          platform: "android",
          viewport: "393x852",
        },
      },
    })
  })

  it("returns 502 when upstream fails and handles CORS preflight", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("bad gateway", { status: 500 }))
    )

    const res = await onRequestPost({
      request: new Request("https://orahako.welain.com/api/stats", {
        method: "POST",
        body: "not-json",
      }),
    })
    expect(res.status).toBe(502)

    const opt = await onRequestOptions()
    expect(opt.status).toBe(204)
    expect(opt.headers.get("access-control-allow-origin")).toBe("*")
  })
})
