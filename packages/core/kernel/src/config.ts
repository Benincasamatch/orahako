import { Validator, type Schema } from "@cfworker/json-schema"
import type { CompositionSource, PluginConfig, PluginManifest } from "@orahako/sdk"

const patternCache = new Map<string, RegExp>()
const validatorCache = new WeakMap<Record<string, unknown>, Validator>()

function getCompiledValidator(schema: Record<string, unknown>): Validator {
  let validator = validatorCache.get(schema)
  if (!validator) {
    validator = new Validator(schema as Schema, "7", false)
    validatorCache.set(schema, validator)
  }
  return validator
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function cloneConfigValue<T>(value: T): T {
  if (value === null || typeof value !== "object") return value
  if (Array.isArray(value)) {
    const out = new Array<unknown>(value.length)
    for (let i = 0; i < value.length; i++) {
      out[i] = cloneConfigValue(value[i])
    }
    return out as T
  }
  if (Object.getPrototypeOf(value) === Object.prototype) {
    const src = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(src)) {
      out[key] = cloneConfigValue(src[key])
    }
    return out as T
  }
  return structuredClone(value)
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (typeof left !== typeof right || left === null || right === null) return false
  if (Array.isArray(left)) {
    if (!Array.isArray(right) || left.length !== right.length) return false
    for (let i = 0; i < left.length; i++) {
      if (!deepEqual(left[i], right[i])) return false
    }
    return true
  }
  if (isPlainRecord(left) && isPlainRecord(right)) {
    const leftKeys = Object.keys(left)
    const rightKeys = Object.keys(right)
    if (leftKeys.length !== rightKeys.length) return false
    for (const key of leftKeys) {
      if (!Object.prototype.hasOwnProperty.call(right, key)) return false
      if (!deepEqual(left[key], right[key])) return false
    }
    return true
  }
  return false
}

function matchesSchemaType(value: unknown, expected: string): boolean {
  switch (expected) {
    case "object":
      return isPlainRecord(value)
    case "array":
      return Array.isArray(value)
    case "string":
      return typeof value === "string"
    case "number":
      return typeof value === "number" && Number.isFinite(value)
    case "integer":
      return typeof value === "number" && Number.isInteger(value)
    case "boolean":
      return typeof value === "boolean"
    case "null":
      return value === null
    default:
      return true
  }
}

function getRegex(pattern: string): RegExp {
  let compiled = patternCache.get(pattern)
  if (!compiled) {
    compiled = new RegExp(pattern)
    patternCache.set(pattern, compiled)
  }
  return compiled
}

function validateSchemaNode(
  schema: Record<string, unknown>,
  value: unknown,
  path: string,
  issues: string[],
  applyDefaults: boolean
): void {
  const location = path || "/"

  if (Array.isArray(schema.allOf)) {
    for (const sub of schema.allOf) {
      if (isPlainRecord(sub)) validateSchemaNode(sub, value, path, issues, applyDefaults)
    }
  }

  if (Array.isArray(schema.anyOf)) {
    const original = cloneConfigValue(value)
    let matched = false
    for (const sub of schema.anyOf) {
      if (!isPlainRecord(sub)) {
        matched = true
        continue
      }
      const candidate = cloneConfigValue(original)
      const candidateIssues: string[] = []
      validateSchemaNode(sub, candidate, path, candidateIssues, applyDefaults)
      if (candidateIssues.length > 0) continue
      matched = true
      if (applyDefaults) validateSchemaNode(sub, value, path, issues, true)
    }
    if (!matched) {
      issues.push(`${location} must match a schema in anyOf`)
      return
    }
  }

  if (Array.isArray(schema.oneOf)) {
    const original = cloneConfigValue(value)
    const matches: Record<string, unknown>[] = []
    let matchesWithoutDefaults = 0
    for (const sub of schema.oneOf) {
      if (!isPlainRecord(sub)) {
        matchesWithoutDefaults += 1
        continue
      }
      const candidate = cloneConfigValue(original)
      const candidateIssues: string[] = []
      validateSchemaNode(sub, candidate, path, candidateIssues, applyDefaults)
      if (candidateIssues.length === 0) matches.push(sub)
    }
    if (matches.length + matchesWithoutDefaults !== 1) {
      issues.push(`${location} must match exactly one schema in oneOf`)
      return
    }
    if (applyDefaults && matches[0]) validateSchemaNode(matches[0], value, path, issues, true)
  }

  if ("const" in schema && !deepEqual(value, schema.const)) {
    issues.push(`${location} must be equal to constant`)
    return
  }

  if (Array.isArray(schema.enum) && !schema.enum.some((item) => deepEqual(value, item))) {
    issues.push(`${location} must be equal to one of the allowed values`)
    return
  }

  if (typeof schema.type === "string") {
    if (!matchesSchemaType(value, schema.type)) {
      issues.push(`${location} must be ${schema.type}`)
      return
    }
  } else if (Array.isArray(schema.type)) {
    const types = schema.type.filter((entry): entry is string => typeof entry === "string")
    if (types.length > 0 && !types.some((entry) => matchesSchemaType(value, entry))) {
      issues.push(`${location} must be ${types.join(" | ")}`)
      return
    }
  }

  if (typeof value === "string") {
    if (typeof schema.minLength === "number" && value.length < schema.minLength) {
      issues.push(`${location} must NOT have fewer than ${schema.minLength} characters`)
    }
    if (typeof schema.maxLength === "number" && value.length > schema.maxLength) {
      issues.push(`${location} must NOT have more than ${schema.maxLength} characters`)
    }
    if (typeof schema.pattern === "string" && !getRegex(schema.pattern).test(value)) {
      issues.push(`${location} must match pattern "${schema.pattern}"`)
    }
    return
  }

  if (typeof value === "number") {
    if (typeof schema.minimum === "number" && value < schema.minimum) {
      issues.push(`${location} must be >= ${schema.minimum}`)
    }
    if (typeof schema.maximum === "number" && value > schema.maximum) {
      issues.push(`${location} must be <= ${schema.maximum}`)
    }
    if (typeof schema.exclusiveMinimum === "number" && value <= schema.exclusiveMinimum) {
      issues.push(`${location} must be > ${schema.exclusiveMinimum}`)
    }
    if (typeof schema.exclusiveMaximum === "number" && value >= schema.exclusiveMaximum) {
      issues.push(`${location} must be < ${schema.exclusiveMaximum}`)
    }
    if (
      typeof schema.multipleOf === "number" &&
      schema.multipleOf > 0 &&
      Math.abs(value / schema.multipleOf - Math.round(value / schema.multipleOf)) > 1e-9
    ) {
      issues.push(`${location} must be multiple of ${schema.multipleOf}`)
    }
    return
  }

  if (Array.isArray(value)) {
    if (typeof schema.minItems === "number" && value.length < schema.minItems) {
      issues.push(`${location} must NOT have fewer than ${schema.minItems} items`)
    }
    if (typeof schema.maxItems === "number" && value.length > schema.maxItems) {
      issues.push(`${location} must NOT have more than ${schema.maxItems} items`)
    }
    if (schema.uniqueItems === true) {
      for (let i = 0; i < value.length; i++) {
        for (let j = i + 1; j < value.length; j++) {
          if (deepEqual(value[i], value[j])) {
            issues.push(`${location} must NOT have duplicate items`)
            i = value.length
            break
          }
        }
      }
    }
    if (isPlainRecord(schema.items)) {
      for (let i = 0; i < value.length; i++) {
        if (applyDefaults && value[i] === undefined && "default" in schema.items) {
          value[i] = cloneConfigValue(schema.items.default)
        }
        validateSchemaNode(schema.items, value[i], `${path}/${i}`, issues, applyDefaults)
      }
    } else if (Array.isArray(schema.items)) {
      for (let i = 0; i < Math.min(value.length, schema.items.length); i++) {
        const itemSchema = schema.items[i]
        if (!isPlainRecord(itemSchema)) continue
        if (applyDefaults && value[i] === undefined && "default" in itemSchema) {
          value[i] = cloneConfigValue(itemSchema.default)
        }
        validateSchemaNode(itemSchema, value[i], `${path}/${i}`, issues, applyDefaults)
      }
    }
    return
  }

  if (isPlainRecord(value)) {
    const properties = isPlainRecord(schema.properties) ? schema.properties : undefined
    if (applyDefaults && properties) {
      for (const [propKey, propSchema] of Object.entries(properties)) {
        if (value[propKey] === undefined && isPlainRecord(propSchema) && "default" in propSchema) {
          value[propKey] = cloneConfigValue(propSchema.default)
        }
      }
    }

    if (Array.isArray(schema.required)) {
      for (const requiredKey of schema.required) {
        if (typeof requiredKey !== "string") continue
        if (
          !Object.prototype.hasOwnProperty.call(value, requiredKey) ||
          value[requiredKey] === undefined
        ) {
          issues.push(`${location} must have required property '${requiredKey}'`)
        }
      }
    }

    const additional = schema.additionalProperties
    for (const [key, propValue] of Object.entries(value)) {
      if (propValue === undefined) continue
      const propSchema = properties?.[key]
      if (isPlainRecord(propSchema)) {
        validateSchemaNode(propSchema, propValue, `${path}/${key}`, issues, applyDefaults)
      } else if (propSchema === undefined) {
        if (additional === false) {
          issues.push(`${location} must NOT have additional properties (${key})`)
        } else if (isPlainRecord(additional)) {
          validateSchemaNode(additional, propValue, `${path}/${key}`, issues, applyDefaults)
        }
      }
    }
  }
}

export function validatePluginConfig(
  manifest: Pick<PluginManifest, "id" | "configSchema">,
  config: PluginConfig = {}
): PluginConfig {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error(`Plugin config must be an object: ${manifest.id}`)
  }
  const resolved = cloneConfigValue(config)
  if (!manifest.configSchema) return resolved
  const issues: string[] = []
  validateSchemaNode(manifest.configSchema, resolved, "", issues, true)
  if (issues.length === 0) {
    const result = getCompiledValidator(manifest.configSchema).validate(resolved)
    for (const error of result.errors) {
      issues.push(`${error.instanceLocation || "/"} ${error.error}`)
    }
  }
  if (issues.length > 0) {
    throw new Error(`Invalid config for ${manifest.id}: ${issues.join("; ")}`)
  }
  return resolved
}

export function validateCompositionSource(
  source: CompositionSource
): ReadonlyMap<string, PluginConfig> {
  const modules = new Map<string, CompositionSource["plugins"][number]>()
  for (const plugin of source.plugins) {
    if (modules.has(plugin.manifest.id)) {
      throw new Error(`Duplicate composition module: ${plugin.manifest.id}`)
    }
    modules.set(plugin.manifest.id, plugin)
  }
  const resolvedConfigs = new Map<string, PluginConfig>()
  for (const entry of source.composition.plugins) {
    if (resolvedConfigs.has(entry.id)) throw new Error(`Duplicate composition entry: ${entry.id}`)
    const plugin = modules.get(entry.id)
    if (!plugin) throw new Error(`Composition module is not available: ${entry.id}`)
    const schema =
      "configSchema" in plugin && plugin.configSchema !== undefined
        ? plugin.configSchema
        : plugin.manifest.configSchema
    resolvedConfigs.set(
      entry.id,
      validatePluginConfig({ id: plugin.manifest.id, configSchema: schema }, entry.config)
    )
  }
  return resolvedConfigs
}
