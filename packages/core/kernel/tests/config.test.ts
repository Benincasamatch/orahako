import { describe, expect, it } from "vitest"
import { validatePluginConfig } from "../src/config"

describe("plugin config validation", () => {
  it("enforces local references instead of silently ignoring them", () => {
    const configSchema = {
      type: "object",
      properties: { port: { $ref: "#/definitions/port" } },
      definitions: { port: { type: "integer", minimum: 1 } },
    }

    expect(validatePluginConfig({ id: "test.ref", configSchema }, { port: 8080 })).toEqual({
      port: 8080,
    })
    expect(() =>
      validatePluginConfig({ id: "test.ref", configSchema }, { port: "invalid" })
    ).toThrow(/Invalid config for test\.ref/)
  })

  it("applies defaults while selecting anyOf and oneOf branches", () => {
    const anyOfSchema = {
      type: "object",
      anyOf: [{ properties: { mode: { type: "string", default: "safe" } } }],
    }
    expect(validatePluginConfig({ id: "test.any-of", configSchema: anyOfSchema }, {})).toEqual({
      mode: "safe",
    })

    const oneOfSchema = {
      type: "object",
      oneOf: [
        {
          properties: { kind: { const: "a" }, value: { type: "string", default: "A" } },
          required: ["kind"],
        },
        { properties: { kind: { const: "b" } }, required: ["kind"] },
      ],
    }
    expect(
      validatePluginConfig({ id: "test.one-of", configSchema: oneOfSchema }, { kind: "a" })
    ).toEqual({ kind: "a", value: "A" })
  })
})
