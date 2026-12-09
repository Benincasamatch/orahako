package me.uwen.orahako.nativebridge.capabilities.media

import me.uwen.orahako.nativebridge.NativeCapability
import me.uwen.orahako.nativebridge.NativeCapabilityBinding
import me.uwen.orahako.nativebridge.NativeCapabilityHost
import me.uwen.orahako.nativebridge.NativeInvokeResult
import java.net.URI

/**
 * Android system media playback, MediaSession, and MediaStyle foreground
 * notification capability (`native.media-playback@1`).
 */
class MediaPlaybackCapability internal constructor(
    private val host: NativeCapabilityHost,
    override val config: Map<String, Any?>,
    private val backendFactory: () -> MediaPlaybackBackend,
) : NativeCapability {

    constructor(host: NativeCapabilityHost, config: Map<String, Any?>) : this(
        host,
        config,
        { AndroidMediaPlaybackBackend(host.context) },
    )

    override val id: String = ID
    override val version: Int = VERSION
    override val methods: Set<String> = setOf(
        METHOD_SET_TRACK,
        METHOD_SET_METADATA,
        METHOD_PLAY,
        METHOD_PAUSE,
        METHOD_SEEK_TO,
        METHOD_SET_VOLUME,
        METHOD_SET_PLAYBACK_RATE,
        METHOD_GET_STATE,
        METHOD_STOP,
    )

    override fun bind(): NativeCapabilityBinding = Binding(backendFactory())

    private inner class Binding(
        private val backend: MediaPlaybackBackend,
    ) : NativeCapabilityBinding {

        private val lock = Any()
        private var released = false

        init {
            backend.setListener(
                object : MediaPlaybackListener {
                    override fun onAction(action: MediaPlaybackAction, positionMs: Long?) {
                        val active = synchronized(lock) { !released }
                        if (!active) return
                        val data = buildMap<String, Any?> {
                            put("action", action.wireName)
                            if (positionMs != null) put("positionMs", positionMs)
                        }
                        host.emit(ID, EVENT_ACTION, data)
                    }

                    override fun onStateChanged(snapshot: MediaPlaybackSnapshot) {
                        val active = synchronized(lock) { !released }
                        if (!active) return
                        host.emit(ID, EVENT_STATE, snapshot.toMap())
                    }
                },
            )
        }

        override fun invoke(
            method: String,
            payload: Map<String, Any?>,
            result: NativeInvokeResult,
        ) {
            val isReleased = synchronized(lock) { released }
            if (isReleased) {
                result.reject("Media playback binding has been released")
                return
            }

            try {
                val snapshot = when (method) {
                    METHOD_SET_TRACK -> backend.setTrack(parseTrackSpec(payload))
                    METHOD_SET_METADATA -> backend.setMetadata(parseMetadataPatch(payload))
                    METHOD_PLAY -> backend.play(parseOptionalNonNegativeLong(payload["positionMs"], "positionMs"))
                    METHOD_PAUSE -> backend.pause()
                    METHOD_SEEK_TO -> backend.seekTo(
                        parseOptionalNonNegativeLong(payload["positionMs"], "positionMs")
                            ?: throw IllegalArgumentException("positionMs is required"),
                    )
                    METHOD_SET_VOLUME -> backend.setVolume(
                        parseOptionalVolume(payload["volume"]),
                        parseOptionalBoolean(payload["muted"], "muted"),
                    )
                    METHOD_SET_PLAYBACK_RATE -> backend.setPlaybackRate(
                        parsePositiveRate(payload["playbackRate"] ?: payload["rate"]),
                    )
                    METHOD_GET_STATE -> backend.getState()
                    METHOD_STOP -> backend.stop()
                    else -> throw IllegalArgumentException("Unsupported method: $method")
                }
                result.resolve(snapshot.toMap())
            } catch (error: IllegalArgumentException) {
                result.reject(error.message ?: "Invalid media playback argument", error)
            }
        }

        override fun release() {
            synchronized(lock) {
                if (released) return
                released = true
            }
            backend.setListener(null)
            backend.release()
        }
    }

    private fun parseTrackSpec(payload: Map<String, Any?>): MediaPlaybackTrackSpec {
        val rawUrl = payload["url"]
        val url = when (rawUrl) {
            null -> null
            is String -> rawUrl.trim().takeIf { it.isNotEmpty() }?.also(::validateHttpUrl)
            else -> throw IllegalArgumentException("url must be a string or null")
        }
        val artworkUrl = parseOptionalHttpUrl(payload["artworkUrl"], "artworkUrl")
        val headers = parseHeaders(payload["headers"])
        val title = (payload["title"] as? String)?.trim().orEmpty()
        val artist = (payload["artist"] as? String)?.trim().orEmpty()
        val album = (payload["album"] as? String)?.trim().orEmpty()
        val trackId = (payload["trackId"] as? String)?.trim()?.takeIf { it.isNotEmpty() }
        val durationMs = parseOptionalNonNegativeLong(payload["durationMs"], "durationMs") ?: 0L
        val positionMs = parseOptionalNonNegativeLong(payload["positionMs"], "positionMs") ?: 0L
        val playing = parseOptionalBoolean(payload["playing"], "playing") ?: (url != null)
        val playbackRate = payload["playbackRate"]?.let(::parsePositiveRate) ?: 1f
        val volume = parseOptionalVolume(payload["volume"]) ?: 1f
        val muted = parseOptionalBoolean(payload["muted"], "muted") ?: false
        val canNext = parseOptionalBoolean(payload["canNext"], "canNext") ?: false
        val canPrevious = parseOptionalBoolean(payload["canPrevious"], "canPrevious") ?: false
        val canSeek = parseOptionalBoolean(payload["canSeek"], "canSeek") ?: false
        val deepLink = (payload["deepLink"] as? String)?.trim()?.takeIf { it.isNotEmpty() }

        return MediaPlaybackTrackSpec(
            trackId = trackId,
            url = url,
            headers = headers,
            title = title,
            artist = artist,
            album = album,
            artworkUrl = artworkUrl,
            durationMs = durationMs,
            positionMs = positionMs,
            playing = playing,
            playbackRate = playbackRate,
            volume = volume,
            muted = muted,
            canNext = canNext,
            canPrevious = canPrevious,
            canSeek = canSeek,
            deepLink = deepLink,
        )
    }

    private fun parseMetadataPatch(payload: Map<String, Any?>): MediaPlaybackMetadataPatch {
        val hasArtwork = payload.containsKey("artworkUrl")
        val artworkUrl = if (hasArtwork) parseOptionalHttpUrl(payload["artworkUrl"], "artworkUrl") else null
        val hasDeepLink = payload.containsKey("deepLink")
        val deepLink = if (hasDeepLink) {
            val raw = payload["deepLink"]
            if (raw == null) null
            else (raw as? String)?.trim()?.takeIf { it.isNotEmpty() }
                ?: throw IllegalArgumentException("deepLink must be a string or null")
        } else {
            null
        }
        return MediaPlaybackMetadataPatch(
            trackId = (payload["trackId"] as? String)?.trim()?.takeIf { it.isNotEmpty() },
            title = (payload["title"] as? String)?.trim(),
            artist = (payload["artist"] as? String)?.trim(),
            album = (payload["album"] as? String)?.trim(),
            artworkUrl = artworkUrl,
            hasArtworkUrl = hasArtwork,
            durationMs = parseOptionalNonNegativeLong(payload["durationMs"], "durationMs"),
            canNext = parseOptionalBoolean(payload["canNext"], "canNext"),
            canPrevious = parseOptionalBoolean(payload["canPrevious"], "canPrevious"),
            canSeek = parseOptionalBoolean(payload["canSeek"], "canSeek"),
            deepLink = deepLink,
            hasDeepLink = hasDeepLink,
        )
    }

    private fun parseOptionalHttpUrl(value: Any?, field: String): String? {
        if (value == null) return null
        val text = (value as? String)?.trim()
            ?: throw IllegalArgumentException("$field must be a string or null")
        if (text.isEmpty()) return null
        validateHttpUrl(text)
        return text
    }

    private fun validateHttpUrl(url: String) {
        val scheme = runCatching { URI(url).scheme?.lowercase() }.getOrNull()
        if (scheme != "http" && scheme != "https") {
            throw IllegalArgumentException("Only http and https media URLs are supported")
        }
    }

    private fun parseHeaders(value: Any?): Map<String, String> {
        if (value == null) return emptyMap()
        val raw = value as? Map<*, *>
            ?: throw IllegalArgumentException("headers must be a key-value map")
        return buildMap(raw.size) {
            for ((k, v) in raw) {
                val key = (k as? String)?.trim()?.takeIf { it.isNotEmpty() }
                    ?: throw IllegalArgumentException("Header names must be non-empty strings")
                val headerValue = v as? String
                    ?: throw IllegalArgumentException("Header values must be strings")
                put(key, headerValue)
            }
        }
    }

    private fun parseOptionalNonNegativeLong(value: Any?, field: String): Long? {
        if (value == null) return null
        val number = value as? Number
            ?: throw IllegalArgumentException("$field must be a non-negative number")
        val doubleVal = number.toDouble()
        if (!doubleVal.isFinite() || doubleVal < 0.0) {
            throw IllegalArgumentException("$field must be a non-negative number")
        }
        return doubleVal.toLong()
    }

    private fun parseOptionalVolume(value: Any?): Float? {
        if (value == null) return null
        val number = value as? Number
            ?: throw IllegalArgumentException("volume must be a finite number")
        val doubleVal = number.toDouble()
        if (!doubleVal.isFinite()) {
            throw IllegalArgumentException("volume must be a finite number")
        }
        return doubleVal.coerceIn(0.0, 1.0).toFloat()
    }

    private fun parsePositiveRate(value: Any?): Float {
        val number = value as? Number
            ?: throw IllegalArgumentException("playbackRate must be a positive finite number")
        val doubleVal = number.toDouble()
        if (!doubleVal.isFinite() || doubleVal <= 0.0) {
            throw IllegalArgumentException("playbackRate must be a positive finite number")
        }
        return doubleVal.coerceIn(0.25, 4.0).toFloat()
    }

    private fun parseOptionalBoolean(value: Any?, field: String): Boolean? {
        if (value == null) return null
        return value as? Boolean ?: throw IllegalArgumentException("$field must be a boolean")
    }

    companion object {
        const val ID = "native.media-playback"
        const val VERSION = 1

        const val METHOD_SET_TRACK = "setTrack"
        const val METHOD_SET_METADATA = "setMetadata"
        const val METHOD_PLAY = "play"
        const val METHOD_PAUSE = "pause"
        const val METHOD_SEEK_TO = "seekTo"
        const val METHOD_SET_VOLUME = "setVolume"
        const val METHOD_SET_PLAYBACK_RATE = "setPlaybackRate"
        const val METHOD_GET_STATE = "getState"
        const val METHOD_STOP = "stop"

        const val EVENT_ACTION = "action"
        const val EVENT_STATE = "state"
    }
}
