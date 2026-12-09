package me.uwen.orahako.nativebridge.capabilities.media

import android.app.Activity
import android.content.Context
import me.uwen.orahako.nativebridge.NativeCapabilityHost
import me.uwen.orahako.nativebridge.NativeCapabilityRegistry
import me.uwen.orahako.nativebridge.NativeInvokeResult
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class MediaPlaybackCapabilityTest {

    private data class EmittedEvent(
        val capabilityId: String,
        val event: String,
        val data: Map<String, Any?>,
    )

    private class FakeHost : NativeCapabilityHost {
        val events = mutableListOf<EmittedEvent>()

        override val context: Context
            get() = error("media playback tests must not read the Android context")
        override val activity: Activity?
            get() = null

        override fun hasPermission(permission: String): Boolean = false

        override fun requestPermissions(
            permissions: Array<String>,
            onResult: (Boolean) -> Unit,
        ) = onResult(false)

        override fun runOnUiThread(action: () -> Unit) = action()

        override fun evaluateJavascript(script: String) = Unit

        override fun setServerBasePath(path: String?) = Unit

        override fun emit(capabilityId: String, event: String, data: Map<String, Any?>) {
            events += EmittedEvent(capabilityId, event, data)
        }
    }

    private class FakeBackend : MediaPlaybackBackend {
        private var listener: MediaPlaybackListener? = null
        var lastTrack: MediaPlaybackTrackSpec? = null
        var lastPatch: MediaPlaybackMetadataPatch? = null
        var releaseCount = 0
        var snapshot = MediaPlaybackSnapshot()

        override fun setListener(listener: MediaPlaybackListener?) {
            this.listener = listener
        }

        override fun setTrack(spec: MediaPlaybackTrackSpec): MediaPlaybackSnapshot {
            lastTrack = spec
            snapshot = if (spec.url == null) {
                MediaPlaybackSnapshot()
            } else {
                MediaPlaybackSnapshot(
                    status = if (spec.playing) MediaPlaybackStatus.PLAYING else MediaPlaybackStatus.PAUSED,
                    positionMs = spec.positionMs,
                    durationMs = spec.durationMs,
                    playbackRate = spec.playbackRate,
                    volume = spec.volume,
                    muted = spec.muted,
                    trackId = spec.trackId,
                )
            }
            listener?.onStateChanged(snapshot)
            return snapshot
        }

        override fun setMetadata(patch: MediaPlaybackMetadataPatch): MediaPlaybackSnapshot {
            lastPatch = patch
            snapshot = snapshot.copy(
                durationMs = patch.durationMs ?: snapshot.durationMs,
                trackId = patch.trackId ?: snapshot.trackId,
            )
            return snapshot
        }

        override fun play(positionMs: Long?): MediaPlaybackSnapshot {
            snapshot = snapshot.copy(
                status = MediaPlaybackStatus.PLAYING,
                positionMs = positionMs ?: snapshot.positionMs,
            )
            listener?.onStateChanged(snapshot)
            return snapshot
        }

        override fun pause(): MediaPlaybackSnapshot {
            snapshot = snapshot.copy(status = MediaPlaybackStatus.PAUSED)
            listener?.onStateChanged(snapshot)
            return snapshot
        }

        override fun seekTo(positionMs: Long): MediaPlaybackSnapshot {
            snapshot = snapshot.copy(positionMs = positionMs)
            listener?.onStateChanged(snapshot)
            return snapshot
        }

        override fun setVolume(volume: Float?, muted: Boolean?): MediaPlaybackSnapshot {
            snapshot = snapshot.copy(
                volume = volume ?: snapshot.volume,
                muted = muted ?: snapshot.muted,
            )
            return snapshot
        }

        override fun setPlaybackRate(rate: Float): MediaPlaybackSnapshot {
            snapshot = snapshot.copy(playbackRate = rate)
            return snapshot
        }

        override fun stop(): MediaPlaybackSnapshot {
            snapshot = MediaPlaybackSnapshot()
            listener?.onStateChanged(snapshot)
            return snapshot
        }

        override fun getState(): MediaPlaybackSnapshot = snapshot

        override fun release() {
            releaseCount += 1
        }

        fun emitAction(action: MediaPlaybackAction, positionMs: Long? = null) {
            listener?.onAction(action, positionMs)
        }
    }

    private class RecordingResult : NativeInvokeResult {
        var value: Any? = null
        var failure: String? = null

        override fun resolve(value: Any?) {
            this.value = value
        }

        override fun reject(message: String, cause: Throwable?) {
            failure = message
        }
    }

    private fun invoke(
        registry: NativeCapabilityRegistry,
        method: String,
        payload: Map<String, Any?> = emptyMap(),
    ): RecordingResult {
        val result = RecordingResult()
        registry.invoke(MediaPlaybackCapability.ID, method, payload, result)
        return result
    }

    @Test
    fun setsTrackControlsUpdatesMetadataAndEmitsActionEvents() {
        val host = FakeHost()
        val backend = FakeBackend()
        val registry = NativeCapabilityRegistry(
            listOf(MediaPlaybackCapability(host, emptyMap()) { backend }),
        )

        val lease = registry.acquire(MediaPlaybackCapability.ID)
        val setRes = invoke(
            registry,
            MediaPlaybackCapability.METHOD_SET_TRACK,
            mapOf(
                "trackId" to "track-1",
                "url" to "https://music.example/stream.mp3",
                "title" to "Song Title",
                "artist" to "Artist",
                "album" to "Album",
                "artworkUrl" to "https://music.example/cover.jpg",
                "durationMs" to 180_000,
                "positionMs" to 12_500,
                "playing" to true,
                "volume" to 0.75,
                "muted" to false,
                "canNext" to true,
                "canSeek" to true,
                "deepLink" to "orahako://plugin/community.yuzu-jukebox",
            ),
        )
        assertNull(setRes.failure)
        assertEquals("https://music.example/stream.mp3", backend.lastTrack?.url)
        assertEquals(0.75f, backend.lastTrack?.volume)
        assertEquals(true, backend.lastTrack?.canNext)

        val patchRes = invoke(
            registry,
            MediaPlaybackCapability.METHOD_SET_METADATA,
            mapOf("title" to "Updated Title", "artworkUrl" to null, "canNext" to false),
        )
        assertNull(patchRes.failure)
        assertEquals("Updated Title", backend.lastPatch?.title)
        assertEquals(true, backend.lastPatch?.hasArtworkUrl)
        assertNull(backend.lastPatch?.artworkUrl)
        assertEquals(false, backend.lastPatch?.canNext)

        backend.emitAction(MediaPlaybackAction.NEXT)
        backend.emitAction(MediaPlaybackAction.SEEK, 45_000L)
        assertTrue(
            host.events.any {
                it.capabilityId == MediaPlaybackCapability.ID &&
                    it.event == MediaPlaybackCapability.EVENT_ACTION &&
                    it.data["action"] == "next"
            },
        )
        assertTrue(
            host.events.any {
                it.event == MediaPlaybackCapability.EVENT_ACTION &&
                    it.data["action"] == "seek" &&
                    it.data["positionMs"] == 45_000L
            },
        )

        assertTrue(registry.release(lease.token))
        assertEquals(1, backend.releaseCount)

        // Actions emitted after lease release are ignored.
        val countBefore = host.events.size
        backend.emitAction(MediaPlaybackAction.PAUSE)
        assertEquals(countBefore, host.events.size)
    }

    @Test
    fun rejectsNonHttpStreamUrlsAndInvalidNumbers() {
        val host = FakeHost()
        val backend = FakeBackend()
        val registry = NativeCapabilityRegistry(
            listOf(MediaPlaybackCapability(host, emptyMap()) { backend }),
        )

        val badScheme = invoke(
            registry,
            MediaPlaybackCapability.METHOD_SET_TRACK,
            mapOf("url" to "file:///sdcard/song.mp3"),
        )
        assertNotNull(badScheme.failure)

        val badPos = invoke(
            registry,
            MediaPlaybackCapability.METHOD_SEEK_TO,
            mapOf("positionMs" to -10),
        )
        assertNotNull(badPos.failure)

        val badRate = invoke(
            registry,
            MediaPlaybackCapability.METHOD_SET_PLAYBACK_RATE,
            mapOf("playbackRate" to 0),
        )
        assertNotNull(badRate.failure)
    }
}
