import { Capacitor } from "@capacitor/core"
import { Directory, Filesystem } from "@capacitor/filesystem"
import type { LocalMediaNativeFs } from "@orahako/sdk"

/**
 * Host-provided Capacitor filesystem adapter for `LocalMediaController`.
 * Keeps `@capacitor/filesystem` encapsulated inside `@orahako/runtime-storage`.
 */
export function createCapacitorMediaFs(): LocalMediaNativeFs {
  return {
    async writeBase64(path: string, base64Data: string): Promise<void> {
      await Filesystem.writeFile({
        path,
        data: base64Data,
        directory: Directory.Data,
        recursive: true,
      })
    },
    async deleteFile(path: string): Promise<void> {
      await Filesystem.deleteFile({ path, directory: Directory.Data })
    },
    async getFileUrl(path: string): Promise<string | null> {
      const { uri } = await Filesystem.getUri({
        path,
        directory: Directory.Data,
      })
      return `${Capacitor.convertFileSrc(uri)}?t=${Date.now()}`
    },
  }
}
