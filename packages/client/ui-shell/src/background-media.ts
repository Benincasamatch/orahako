import { isRenderableMediaUrl, LocalMediaController, type LocalMediaNativeFs } from "@orahako/sdk"

const DB_NAME = "orahako-shell-media"
const BG_KEY = "background-image.jpg"

export function isRenderableBackgroundUrl(value: string): boolean {
  return isRenderableMediaUrl(value)
}

export interface BackgroundMediaOptions {
  readonly isNative: () => boolean
  readonly fileKey?: string
  readonly nativeFs?: LocalMediaNativeFs
}

export class BackgroundMediaController extends LocalMediaController {
  constructor(options: BackgroundMediaOptions) {
    super({
      dbName: DB_NAME,
      fileKey: options.fileKey ?? BG_KEY,
      isNative: options.isNative,
      ...(options.nativeFs ? { nativeFs: options.nativeFs } : {}),
    })
  }
}
