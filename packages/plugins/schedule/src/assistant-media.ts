import { createObservableSource, type ObservableSource } from "@orahako/sdk"

const DB_NAME = "orahako-schedule-media"
const STORE_NAME = "files"
const ASSISTANT_KEY = "widget-assistant"
const RENDERABLE_URL_RE = /^(https?:|blob:|data:|capacitor:|file:)/i

function isRenderableUrl(value: string): boolean {
  return RENDERABLE_URL_RE.test(value)
}

function openMediaDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1)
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

async function blobToDataUrl(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let binary = ""
  const chunkSize = 0x8000
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    const slice = bytes.subarray(offset, offset + chunkSize)
    for (let i = 0; i < slice.length; i += 1) {
      binary += String.fromCharCode(slice[i]!)
    }
  }
  const mime = blob.type || "image/webp"
  return `data:${mime};base64,${btoa(binary)}`
}

export class AssistantMediaController {
  readonly urlSource: ObservableSource<string | null>
  private readonly internalSource = createObservableSource<string | null>(null)
  private memoryBlob: Blob | null = null
  private activeObjectUrl: string | null = null
  private syncedToken: string | null = null
  private generation = 0
  private disposed = false

  constructor() {
    this.urlSource = {
      getSnapshot: this.internalSource.getSnapshot,
      subscribe: this.internalSource.subscribe,
    }
  }

  async save(blob: Blob): Promise<string> {
    if (typeof indexedDB !== "undefined") {
      const db = await openMediaDatabase()
      try {
        await new Promise<void>((resolve, reject) => {
          const tx = db.transaction(STORE_NAME, "readwrite")
          tx.objectStore(STORE_NAME).put({ key: ASSISTANT_KEY, blob, ts: Date.now() })
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
        })
      } finally {
        db.close()
      }
    } else {
      this.memoryBlob = blob
    }
    await this.syncToken(ASSISTANT_KEY, { force: true })
    return ASSISTANT_KEY
  }

  async remove(): Promise<void> {
    this.generation += 1
    this.syncedToken = ""
    this.memoryBlob = null

    if (typeof indexedDB !== "undefined") {
      try {
        const db = await openMediaDatabase()
        try {
          await new Promise<void>((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, "readwrite")
            tx.objectStore(STORE_NAME).delete(ASSISTANT_KEY)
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

    if (!this.disposed) {
      this.internalSource.set(null)
    }
    this.revokeObjectUrl(this.activeObjectUrl)
    this.activeObjectUrl = null
  }

  async syncToken(token: string, options?: { readonly force?: boolean }): Promise<void> {
    if (!options?.force && this.syncedToken === token) return
    this.syncedToken = token
    const currentGen = ++this.generation

    if (!token) {
      if (!this.disposed) this.internalSource.set(null)
      this.revokeObjectUrl(this.activeObjectUrl)
      this.activeObjectUrl = null
      return
    }
    if (isRenderableUrl(token)) {
      if (!this.disposed) this.internalSource.set(token)
      this.revokeObjectUrl(this.activeObjectUrl)
      this.activeObjectUrl = null
      return
    }

    const blob = await this.loadBlob()
    if (this.disposed || currentGen !== this.generation) return
    if (!blob) {
      this.internalSource.set(null)
      this.revokeObjectUrl(this.activeObjectUrl)
      this.activeObjectUrl = null
      return
    }

    const next = await this.toRenderableUrl(blob)
    if (this.disposed || currentGen !== this.generation) {
      if (next.objectUrl) this.revokeObjectUrl(next.objectUrl)
      return
    }
    const previousObjectUrl = this.activeObjectUrl
    this.activeObjectUrl = next.objectUrl
    this.internalSource.set(next.url)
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
    this.memoryBlob = null
  }

  private async loadBlob(): Promise<Blob | null> {
    if (typeof indexedDB !== "undefined") {
      try {
        const db = await openMediaDatabase()
        try {
          const record = await new Promise<{ readonly blob?: Blob } | undefined>(
            (resolve, reject) => {
              const tx = db.transaction(STORE_NAME, "readonly")
              const req = tx.objectStore(STORE_NAME).get(ASSISTANT_KEY)
              req.onsuccess = () => resolve(req.result as { readonly blob?: Blob } | undefined)
              req.onerror = () => reject(req.error)
            }
          )
          return record?.blob ?? null
        } finally {
          db.close()
        }
      } catch {
        return null
      }
    }
    return this.memoryBlob
  }

  private async toRenderableUrl(
    blob: Blob
  ): Promise<{ readonly url: string; readonly objectUrl: string | null }> {
    if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
      const objectUrl = URL.createObjectURL(blob)
      return { url: objectUrl, objectUrl }
    }
    return { url: await blobToDataUrl(blob), objectUrl: null }
  }

  private revokeObjectUrl(url: string | null): void {
    if (url && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(url)
    }
  }
}
