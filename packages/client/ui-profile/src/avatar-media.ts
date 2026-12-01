import { isRenderableMediaUrl, LocalMediaController, type LocalMediaNativeFs } from "@orahako/sdk"

const DB_NAME = "orahako-profile-media"
const AVATAR_KEY = "avatar-image.jpg"

export { isRenderableMediaUrl }

export interface AvatarMediaOptions {
  readonly isNative: () => boolean
  readonly nativeFs?: LocalMediaNativeFs
}

export class AvatarMediaController extends LocalMediaController {
  constructor(options: AvatarMediaOptions) {
    super({
      dbName: DB_NAME,
      fileKey: AVATAR_KEY,
      isNative: options.isNative,
      ...(options.nativeFs ? { nativeFs: options.nativeFs } : {}),
    })
  }
}
