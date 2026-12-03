import { createObservableSource, type ObservableSource } from "./observable"

const STORE_NAME = "files"
const RENDERABLE_URL_RE = /^(https?:|blob:|data:|capacitor:|file:)/i

export function isRenderableMediaUrl(value: string): boolean {
  return RENDERABLE_URL_RE.test(value)
}

export interface LocalMediaNativeFs {
  writeBase64(path: string, base64Data: string): Promise<void>
  deleteFile(path: string): Promise<void>
  getFileUrl(path: string): Promise<string | null>
}

export interface LocalMediaControllerOptions {
  readonly dbName: string
  readonly fileKey: string
  readonly isNative: () => boolean
  readonly nativeFs?: LocalMediaNativeFs
}

function resolveStorageKey(baseKey: string, dataUrl?: string): string {
  if (!dataUrl || /\.[a-z0-9]+$/i.test(baseKey)) return baseKey
  const mimeMatch = /^data:image\/([a-z0-9.+-]+)/i.exec(dataUrl)
  const subtype = mimeMatch?.[1]?.toLowerCase()
  const ext =
    subtype === "webp"
      ? "webp"
      : subtype === "gif"
        ? "gif"
        : subtype === "png"
          ? "png"
          : subtype === "svg+xml"
            ? "svg"
            : "jpg"
  return `${baseKey}.${ext}`
}

function decodeDataUrlToBlob(dataUrl: string): Blob {
  const commaIndex = dataUrl.indexOf(",")
  if (commaIndex < 0) {
    throw new Error("Invalid data URL")
  }
  const meta = dataUrl.slice(0, commaIndex)
  const payload = dataUrl.slice(commaIndex + 1)
  const mimeMatch = /^data:([^;]+)/i.exec(meta)
  const mimeType = mimeMatch?.[1] ?? "image/jpeg"

  if (meta.includes(";base64")) {
    const binary = atob(payload)
    const bytes = new Uint8Array(binary.length)
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i)
    }
    return new Blob([bytes], { type: mimeType })
  }
  return new Blob([decodeURIComponent(payload)], { type: mimeType })
}

async function encodeBlobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ""
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize)
    for (let i = 0; i < slice.length; i += 1) {
      binary += String.fromCharCode(slice[i]!)
    }
  }
  const mime = blob.type || "image/jpeg"
  return `data:${mime};base64,${btoa(binary)}`
}

function openMediaDatabase(dbName: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: "key" })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/**
 * Shared local binary media store backed by the host native filesystem adapter
 * on Capacitor, IndexedDB on Web, and an in-memory map when neither is present.
 * Manages ObjectURL lifecycles safely across concurrent reloads and disposal.
 */
export class LocalMediaController {
  readonly urlSource: ObservableSource<string | null>
  private readonly internalSource = createObservableSource<string | null>(null)
  private readonly memoryFallback = new Map<
    string,
    { readonly blob: Blob; readonly dataUrl: string }
  >()
  private readonly dbName: string
  private readonly fileKey: string
  private readonly isNative: () => boolean
  private readonly nativeFs: LocalMediaNativeFs | undefined
  private activeObjectUrl: string | null = null
  private syncedToken: string | null = null
  private generation = 0
  private disposed = false

  constructor(options: LocalMediaControllerOptions) {
    this.dbName = options.dbName
    this.fileKey = options.fileKey
    this.isNative = options.isNative
    this.nativeFs = options.nativeFs
    this.urlSource = {
      getSnapshot: this.internalSource.getSnapshot,
      subscribe: this.internalSource.subscribe,
    }
  }

  async saveBlob(blob: Blob): Promise<string> {
    const dataUrl = await encodeBlobToDataUrl(blob)
    return this.save(dataUrl)
  }

  async save(dataUrl: string): Promise<string> {
    const targetKey = resolveStorageKey(this.fileKey, dataUrl)
    const previousKey =
      this.syncedToken && !isRenderableMediaUrl(this.syncedToken) ? this.syncedToken : null
    if (previousKey && previousKey !== targetKey) {
      await this.deleteStoredKey(previousKey)
    }

    if (this.isNative() && this.nativeFs) {
      const base64 = dataUrl.split(",")[1]
      if (!base64) throw new Error("Invalid media image data")
      await this.nativeFs.writeBase64(targetKey, base64)
      await this.syncToken(targetKey, { force: true })
      return targetKey
    }

    const blob = decodeDataUrlToBlob(dataUrl)

    if (typeof indexedDB !== "undefined") {
      const db = await openMediaDatabase(this.dbName)
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, "readwrite")
          tx.objectStore(STORE_NAME).put({ key: targetKey, blob, ts: Date.now() })
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
        })
      } finally {
        db.close()
      }
    } else {
      this.memoryFallback.set(targetKey, { blob, dataUrl })
    }

    await this.syncToken(targetKey, { force: true })
    return targetKey
  }

  async remove(): Promise<void> {
    const keyToDelete =
      this.syncedToken && !isRenderableMediaUrl(this.syncedToken) ? this.syncedToken : this.fileKey
    this.generation += 1
    this.syncedToken = ""
    await this.deleteStoredKey(keyToDelete)
    if (keyToDelete !== this.fileKey) {
      await this.deleteStoredKey(this.fileKey)
    }

    if (!this.disposed) {
      this.internalSource.set(null)
    }
    this.revokeObjectUrl(this.activeObjectUrl)
    this.activeObjectUrl = null
  }

  async syncToken(token: string, options?: { readonly force?: boolean }): Promise<void> {
    if (!options?.force && this.syncedToken === token) {
      return
    }
    this.syncedToken = token
    const currentGen = ++this.generation
    if (!token) {
      if (!this.disposed) this.internalSource.set(null)
      this.revokeObjectUrl(this.activeObjectUrl)
      this.activeObjectUrl = null
      return
    }
    if (isRenderableMediaUrl(token)) {
      if (!this.disposed) this.internalSource.set(token)
      this.revokeObjectUrl(this.activeObjectUrl)
      this.activeObjectUrl = null
      return
    }

    const loaded = await this.loadCurrentUrl(token)
    if (this.disposed || currentGen !== this.generation) {
      if (loaded?.objectUrl) {
        this.revokeObjectUrl(loaded.objectUrl)
      }
      return
    }
    const previousObjectUrl = this.activeObjectUrl
    this.activeObjectUrl = loaded?.objectUrl ?? null
    this.internalSource.set(loaded?.url ?? null)
    if (previousObjectUrl && previousObjectUrl !== this.activeObjectUrl) {
      this.revokeObjectUrl(previousObjectUrl)
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.generation += 1
    this.syncedToken = null
    this.revokeObjectUrl(this.activeObjectUrl)
    this.activeObjectUrl = null
    this.memoryFallback.clear()
  }

  private async deleteStoredKey(key: string): Promise<void> {
    this.memoryFallback.delete(key)

    if (this.isNative() && this.nativeFs) {
      try {
        await this.nativeFs.deleteFile(key)
      } catch {
        // Ignore missing file on delete.
      }
    } else if (typeof indexedDB !== "undefined") {
      try {
        const db = await openMediaDatabase(this.dbName)
        try {
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readwrite")
            tx.objectStore(STORE_NAME).delete(key)
            tx.oncomplete = () => resolve()
            tx.onerror = () => reject(tx.error)
          })
        } finally {
          db.close()
        }
      } catch {
        // Ignore unavailable IndexedDB during teardown.
      }
    }
  }

  private async loadCurrentUrl(storageKey: string): Promise<{
    readonly url: string
    readonly objectUrl: string | null
  } | null> {
    const key = storageKey || this.fileKey
    if (this.isNative() && this.nativeFs) {
      try {
        const url = await this.nativeFs.getFileUrl(key)
        return url ? { url, objectUrl: null } : null
      } catch {
        return null
      }
    }

    if (typeof indexedDB !== "undefined") {
      try {
        const db = await openMediaDatabase(this.dbName)
        let blob: Blob | null = null
        try {
          const record = await new Promise<{ readonly blob?: Blob } | undefined>(
            (resolve, reject) => {
              const tx = db.transaction(STORE_NAME, "readonly")
              const req = tx.objectStore(STORE_NAME).get(key)
              req.onsuccess = () => resolve(req.result as { readonly blob?: Blob } | undefined)
              req.onerror = () => reject(req.error)
            }
          )
          blob = record?.blob ?? null
        } finally {
          db.close()
        }
        if (!blob) return null
        return this.blobToUrl(blob)
      } catch {
        return null
      }
    }

    const mem = this.memoryFallback.get(key)
    if (!mem) return null
    if (mem.dataUrl) {
      return { url: mem.dataUrl, objectUrl: null }
    }
    return this.blobToUrl(mem.blob)
  }

  private async blobToUrl(
    blob: Blob
  ): Promise<{ readonly url: string; readonly objectUrl: string | null }> {
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      const objectUrl = URL.createObjectURL(blob)
      return { url: objectUrl, objectUrl }
    }
    return { url: await encodeBlobToDataUrl(blob), objectUrl: null }
  }

  private revokeObjectUrl(objectUrl: string | null): void {
    if (objectUrl && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(objectUrl)
    }
  }
}
