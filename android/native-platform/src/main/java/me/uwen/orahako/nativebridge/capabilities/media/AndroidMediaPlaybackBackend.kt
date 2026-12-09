package me.uwen.orahako.nativebridge.capabilities.media

import android.app.Notification
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadata
import android.media.MediaPlayer
import android.media.session.MediaSession
import android.media.session.PlaybackState
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import androidx.core.content.ContextCompat
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import me.uwen.orahako.nativebridge.capabilities.R
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.ResponseBody
import java.io.ByteArrayOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Android framework-backed [MediaPlaybackBackend] using [MediaPlayer],
 * [MediaSession], [Notification.MediaStyle], and [MediaPlaybackService].
 */
internal class AndroidMediaPlaybackBackend(
    context: Context,
) : MediaPlaybackBackend {

    private val appContext = context.applicationContext
    private val mainHandler = Handler(Looper.getMainLooper())
    private val audioManager = appContext.getSystemService(AudioManager::class.java)
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val httpClient = OkHttpClient.Builder()
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(10, TimeUnit.SECONDS)
        .build()

    @Volatile
    private var listener: MediaPlaybackListener? = null

    private var released = false
    private var mediaSession: MediaSession? = null
    private var player: MediaPlayer? = null
    private var prepared = false
    private var loadGeneration = 0L

    private var status = MediaPlaybackStatus.IDLE
    private var currentTrackId: String? = null
    private var currentUrl: String? = null
    private var currentHeaders: Map<String, String> = emptyMap()
    private var currentTitle: String = ""
    private var currentArtist: String = ""
    private var currentAlbum: String = ""
    private var currentArtworkUrl: String? = null
    private var currentArtworkBitmap: Bitmap? = null
    private var artworkGeneration = 0L
    private var artworkJob: Job? = null
    private var currentDurationMs: Long = 0L
    private var pendingSeekMs: Long = 0L
    private var desiredPlaying: Boolean = false
    private var playbackRate: Float = 1f
    private var volume: Float = 1f
    private var muted: Boolean = false
    private var ducked: Boolean = false
    private var canNext: Boolean = false
    private var canPrevious: Boolean = false
    private var canSeek: Boolean = false
    private var deepLink: String? = null
    private var lastErrorMessage: String? = null

    private var audioFocusRequest: AudioFocusRequest? = null
    private var hasAudioFocus = false
    private var pausedByTransientFocusLoss = false
    private var noisyReceiverRegistered = false

    private val noisyReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
                runOnMain {
                    if (!released && (desiredPlaying || status == MediaPlaybackStatus.PLAYING)) {
                        pauseInternal(emitState = true)
                        listener?.onAction(MediaPlaybackAction.PAUSE)
                    }
                }
            }
        }
    }

    private val audioFocusListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
        runOnMain {
            if (released) return@runOnMain
            when (focusChange) {
                AudioManager.AUDIOFOCUS_LOSS -> {
                    pausedByTransientFocusLoss = false
                    ducked = false
                    if (desiredPlaying || status == MediaPlaybackStatus.PLAYING) {
                        pauseInternal(emitState = true)
                        listener?.onAction(MediaPlaybackAction.PAUSE)
                    }
                }
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
                    ducked = false
                    if (desiredPlaying || status == MediaPlaybackStatus.PLAYING) {
                        pausedByTransientFocusLoss = true
                        pauseInternal(emitState = true, abandonFocus = false)
                        listener?.onAction(MediaPlaybackAction.PAUSE)
                    }
                }
                AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
                    ducked = true
                    applyPlayerVolume()
                }
                AudioManager.AUDIOFOCUS_GAIN -> {
                    if (ducked) {
                        ducked = false
                        applyPlayerVolume()
                    }
                    if (pausedByTransientFocusLoss) {
                        pausedByTransientFocusLoss = false
                        playInternal(positionMs = null)
                        listener?.onAction(MediaPlaybackAction.PLAY)
                    }
                }
            }
        }
    }

    private val sessionCallback = object : MediaSession.Callback() {
        override fun onPlay() {
            runOnMain {
                if (released || currentUrl == null) return@runOnMain
                playInternal(positionMs = null)
                listener?.onAction(MediaPlaybackAction.PLAY)
            }
        }

        override fun onPause() {
            runOnMain {
                if (released) return@runOnMain
                pauseInternal(emitState = true)
                listener?.onAction(MediaPlaybackAction.PAUSE)
            }
        }

        override fun onSkipToNext() {
            runOnMain {
                if (released || !canNext) return@runOnMain
                listener?.onAction(MediaPlaybackAction.NEXT)
            }
        }

        override fun onSkipToPrevious() {
            runOnMain {
                if (released || !canPrevious) return@runOnMain
                listener?.onAction(MediaPlaybackAction.PREVIOUS)
            }
        }

        override fun onSeekTo(pos: Long) {
            runOnMain {
                if (released || !canSeek) return@runOnMain
                val clamped = pos.coerceAtLeast(0L)
                seekInternal(clamped)
                listener?.onAction(MediaPlaybackAction.SEEK, clamped)
            }
        }

        override fun onStop() {
            runOnMain {
                if (released) return@runOnMain
                stopInternal(emitState = true)
                listener?.onAction(MediaPlaybackAction.STOP)
            }
        }
    }

    private val serviceDelegate = object : MediaPlaybackService.ActionDelegate {
        override fun onNotificationAction(action: MediaPlaybackAction) {
            runOnMain {
                if (released) return@runOnMain
                when (action) {
                    MediaPlaybackAction.PLAY -> {
                        if (currentUrl != null) {
                            playInternal(positionMs = null)
                            listener?.onAction(MediaPlaybackAction.PLAY)
                        }
                    }
                    MediaPlaybackAction.PAUSE -> {
                        pauseInternal(emitState = true)
                        listener?.onAction(MediaPlaybackAction.PAUSE)
                    }
                    MediaPlaybackAction.NEXT -> {
                        if (canNext) listener?.onAction(MediaPlaybackAction.NEXT)
                    }
                    MediaPlaybackAction.PREVIOUS -> {
                        if (canPrevious) listener?.onAction(MediaPlaybackAction.PREVIOUS)
                    }
                    MediaPlaybackAction.STOP -> {
                        stopInternal(emitState = true)
                        listener?.onAction(MediaPlaybackAction.STOP)
                    }
                    MediaPlaybackAction.SEEK -> Unit
                }
            }
        }

        override fun onTaskRemoved() {
            runOnMain {
                if (!released) {
                    stopInternal(emitState = true)
                }
            }
        }
    }

    override fun setListener(listener: MediaPlaybackListener?) {
        this.listener = listener
    }

    override fun setTrack(spec: MediaPlaybackTrackSpec): MediaPlaybackSnapshot =
        runOnMainSync {
            if (released) return@runOnMainSync snapshotLocked()
            if (spec.url == null) {
                return@runOnMainSync stopInternal(emitState = true)
            }

            ensureSession()
            MediaPlaybackService.attachDelegate(serviceDelegate)

            val trackChanged = spec.url != currentUrl || spec.headers != currentHeaders
            currentTrackId = spec.trackId
            currentUrl = spec.url
            currentHeaders = spec.headers
            currentTitle = spec.title.ifEmpty { appContext.getString(R.string.media_unknown_title) }
            currentArtist = spec.artist
            currentAlbum = spec.album
            currentDurationMs = spec.durationMs
            playbackRate = spec.playbackRate
            volume = spec.volume
            muted = spec.muted
            ducked = false
            canNext = spec.canNext
            canPrevious = spec.canPrevious
            canSeek = spec.canSeek
            deepLink = spec.deepLink
            lastErrorMessage = null
            pausedByTransientFocusLoss = false

            updateArtwork(spec.artworkUrl)

            if (trackChanged || player == null) {
                loadGeneration += 1L
                val gen = loadGeneration
                prepared = false
                pendingSeekMs = spec.positionMs
                desiredPlaying = spec.playing
                status = if (spec.playing) MediaPlaybackStatus.BUFFERING else MediaPlaybackStatus.PAUSED
                startPreparingPlayer(spec.url, spec.headers, gen)
            } else {
                desiredPlaying = spec.playing
                applyPlayerVolume()
                if (prepared) {
                    if (spec.positionMs > 0L) {
                        seekPlayerTo(spec.positionMs)
                    }
                    if (spec.playing) {
                        startPreparedPlayback()
                    } else {
                        pauseInternal(emitState = false)
                    }
                } else {
                    pendingSeekMs = spec.positionMs
                    status = if (spec.playing) MediaPlaybackStatus.BUFFERING else MediaPlaybackStatus.PAUSED
                }
            }

            syncSessionAndNotification()
            emitStateLocked()
        }

    override fun setMetadata(patch: MediaPlaybackMetadataPatch): MediaPlaybackSnapshot =
        runOnMainSync {
            if (released || currentUrl == null) return@runOnMainSync snapshotLocked()
            if (patch.trackId != null) currentTrackId = patch.trackId
            if (patch.title != null) {
                currentTitle = patch.title.ifEmpty { appContext.getString(R.string.media_unknown_title) }
            }
            if (patch.artist != null) currentArtist = patch.artist
            if (patch.album != null) currentAlbum = patch.album
            if (patch.durationMs != null) currentDurationMs = patch.durationMs
            if (patch.canNext != null) canNext = patch.canNext
            if (patch.canPrevious != null) canPrevious = patch.canPrevious
            if (patch.canSeek != null) canSeek = patch.canSeek
            if (patch.hasDeepLink) deepLink = patch.deepLink
            if (patch.hasArtworkUrl) updateArtwork(patch.artworkUrl)

            syncSessionAndNotification()
            snapshotLocked()
        }

    override fun play(positionMs: Long?): MediaPlaybackSnapshot =
        runOnMainSync {
            if (released || currentUrl == null) return@runOnMainSync snapshotLocked()
            playInternal(positionMs)
        }

    override fun pause(): MediaPlaybackSnapshot =
        runOnMainSync {
            if (released) return@runOnMainSync snapshotLocked()
            pauseInternal(emitState = true)
        }

    override fun seekTo(positionMs: Long): MediaPlaybackSnapshot =
        runOnMainSync {
            if (released || currentUrl == null) return@runOnMainSync snapshotLocked()
            seekInternal(positionMs)
        }

    override fun setVolume(volume: Float?, muted: Boolean?): MediaPlaybackSnapshot =
        runOnMainSync {
            if (released) return@runOnMainSync snapshotLocked()
            if (volume != null) this.volume = volume.coerceIn(0f, 1f)
            if (muted != null) this.muted = muted
            applyPlayerVolume()
            snapshotLocked()
        }

    override fun setPlaybackRate(rate: Float): MediaPlaybackSnapshot =
        runOnMainSync {
            if (released) return@runOnMainSync snapshotLocked()
            playbackRate = rate.coerceIn(0.25f, 4f)
            val mp = player
            if (mp != null && prepared) {
                runCatching {
                    mp.playbackParams = mp.playbackParams.setSpeed(playbackRate)
                }
            }
            syncSessionAndNotification()
            snapshotLocked()
        }

    override fun stop(): MediaPlaybackSnapshot =
        runOnMainSync {
            if (released) return@runOnMainSync snapshotLocked()
            stopInternal(emitState = true)
        }

    override fun getState(): MediaPlaybackSnapshot =
        runOnMainSync { snapshotLocked() }

    override fun release() {
        runOnMainSync {
            if (released) return@runOnMainSync
            released = true
            stopInternal(emitState = false)
            MediaPlaybackService.attachDelegate(null)
            mediaSession?.release()
            mediaSession = null
            artworkJob?.cancel()
            artworkJob = null
            currentArtworkBitmap = null
            scope.cancel()
        }
    }

    private fun playInternal(positionMs: Long?): MediaPlaybackSnapshot {
        ensureSession()
        MediaPlaybackService.attachDelegate(serviceDelegate)
        desiredPlaying = true
        pausedByTransientFocusLoss = false
        lastErrorMessage = null

        val url = currentUrl ?: return snapshotLocked()
        if (player == null) {
            loadGeneration += 1L
            val gen = loadGeneration
            prepared = false
            pendingSeekMs = positionMs ?: 0L
            status = MediaPlaybackStatus.BUFFERING
            startPreparingPlayer(url, currentHeaders, gen)
        } else if (prepared) {
            if (positionMs != null) {
                seekPlayerTo(positionMs)
            } else if (status == MediaPlaybackStatus.ENDED) {
                seekPlayerTo(0L)
            }
            startPreparedPlayback()
        } else {
            if (positionMs != null) pendingSeekMs = positionMs
            status = MediaPlaybackStatus.BUFFERING
        }

        syncSessionAndNotification()
        return emitStateLocked()
    }

    private fun pauseInternal(
        emitState: Boolean,
        abandonFocus: Boolean = true,
    ): MediaPlaybackSnapshot {
        desiredPlaying = false
        if (abandonFocus) {
            pausedByTransientFocusLoss = false
            ducked = false
            abandonAudioFocus()
        }
        unregisterNoisyReceiver()
        val mp = player
        if (mp != null && prepared) {
            runCatching {
                if (mp.isPlaying) mp.pause()
            }
        }
        if (currentUrl != null) {
            status = MediaPlaybackStatus.PAUSED
            syncSessionAndNotification()
        } else {
            status = MediaPlaybackStatus.IDLE
        }
        return if (emitState) emitStateLocked() else snapshotLocked()
    }

    private fun seekInternal(positionMs: Long): MediaPlaybackSnapshot {
        val target = positionMs.coerceAtLeast(0L)
        if (prepared) {
            seekPlayerTo(target)
        } else {
            pendingSeekMs = target
        }
        syncSessionAndNotification()
        return emitStateLocked()
    }

    private fun stopInternal(emitState: Boolean): MediaPlaybackSnapshot {
        loadGeneration += 1L
        artworkGeneration += 1L
        artworkJob?.cancel()
        artworkJob = null
        prepared = false
        desiredPlaying = false
        pausedByTransientFocusLoss = false
        ducked = false
        currentTrackId = null
        currentUrl = null
        currentHeaders = emptyMap()
        currentTitle = ""
        currentArtist = ""
        currentAlbum = ""
        currentArtworkUrl = null
        currentArtworkBitmap = null
        currentDurationMs = 0L
        pendingSeekMs = 0L
        deepLink = null
        lastErrorMessage = null
        status = MediaPlaybackStatus.IDLE

        unregisterNoisyReceiver()
        abandonAudioFocus()
        releasePlayer()

        mediaSession?.let { session ->
            session.setPlaybackState(
                PlaybackState.Builder()
                    .setState(PlaybackState.STATE_STOPPED, 0L, 1f)
                    .setActions(0L)
                    .build(),
            )
            session.setMetadata(null)
            session.isActive = false
        }
        MediaPlaybackService.clear(appContext)
        return if (emitState) emitStateLocked() else snapshotLocked()
    }

    private fun startPreparingPlayer(
        url: String,
        headers: Map<String, String>,
        generation: Long,
    ) {
        releasePlayer()
        val nextPlayer = MediaPlayer().apply {
            setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build(),
            )
            setWakeMode(appContext, PowerManager.PARTIAL_WAKE_LOCK)
            setOnPreparedListener { mp ->
                if (released || generation != loadGeneration) return@setOnPreparedListener
                prepared = true
                val measuredDuration = runCatching { mp.duration.toLong() }.getOrDefault(0L)
                if (measuredDuration > 0L) {
                    currentDurationMs = measuredDuration
                }
                applyPlayerVolume()
                if (pendingSeekMs > 0L) {
                    seekPlayerTo(pendingSeekMs)
                    pendingSeekMs = 0L
                }
                if (playbackRate != 1f) {
                    runCatching { mp.playbackParams = mp.playbackParams.setSpeed(playbackRate) }
                }
                if (desiredPlaying) {
                    startPreparedPlayback()
                } else {
                    status = MediaPlaybackStatus.PAUSED
                }
                syncSessionAndNotification()
                emitStateLocked()
            }
            setOnSeekCompleteListener {
                if (released || generation != loadGeneration) return@setOnSeekCompleteListener
                syncSessionAndNotification()
            }
            setOnCompletionListener {
                if (released || generation != loadGeneration) return@setOnCompletionListener
                desiredPlaying = false
                unregisterNoisyReceiver()
                abandonAudioFocus()
                status = MediaPlaybackStatus.ENDED
                syncSessionAndNotification()
                emitStateLocked()
            }
            setOnErrorListener { _, what, extra ->
                if (released || generation != loadGeneration) return@setOnErrorListener true
                prepared = false
                desiredPlaying = false
                unregisterNoisyReceiver()
                abandonAudioFocus()
                releasePlayer()
                status = MediaPlaybackStatus.ERROR
                lastErrorMessage = "MediaPlayer error ($what, $extra)"
                syncSessionAndNotification()
                emitStateLocked()
                true
            }
        }
        player = nextPlayer
        try {
            if (headers.isEmpty()) {
                nextPlayer.setDataSource(url)
            } else {
                nextPlayer.setDataSource(appContext, Uri.parse(url), headers)
            }
            nextPlayer.prepareAsync()
        } catch (error: Exception) {
            if (generation == loadGeneration) {
                prepared = false
                desiredPlaying = false
                status = MediaPlaybackStatus.ERROR
                lastErrorMessage = error.message ?: error.javaClass.simpleName
                releasePlayer()
                syncSessionAndNotification()
                emitStateLocked()
            }
        }
    }

    private fun startPreparedPlayback() {
        val mp = player ?: return
        if (!prepared) return
        if (!requestAudioFocus()) {
            desiredPlaying = false
            status = MediaPlaybackStatus.PAUSED
            return
        }
        registerNoisyReceiver()
        applyPlayerVolume()
        runCatching {
            if (!mp.isPlaying) mp.start()
            status = MediaPlaybackStatus.PLAYING
            lastErrorMessage = null
        }.onFailure { error ->
            status = MediaPlaybackStatus.ERROR
            lastErrorMessage = error.message ?: error.javaClass.simpleName
            desiredPlaying = false
            unregisterNoisyReceiver()
            abandonAudioFocus()
        }
    }

    private fun seekPlayerTo(positionMs: Long) {
        val mp = player ?: return
        if (!prepared) {
            pendingSeekMs = positionMs
            return
        }
        val clamped = if (currentDurationMs > 0L) {
            positionMs.coerceIn(0L, currentDurationMs)
        } else {
            positionMs.coerceAtLeast(0L)
        }
        runCatching {
            mp.seekTo(clamped, MediaPlayer.SEEK_CLOSEST)
        }
    }

    private fun applyPlayerVolume() {
        val mp = player ?: return
        val effective = when {
            muted -> 0f
            ducked -> (volume * 0.2f).coerceIn(0f, 1f)
            else -> volume.coerceIn(0f, 1f)
        }
        runCatching { mp.setVolume(effective, effective) }
    }

    private fun releasePlayer() {
        val mp = player ?: return
        player = null
        runCatching {
            if (mp.isPlaying) mp.stop()
        }
        runCatching { mp.reset() }
        runCatching { mp.release() }
    }

    private fun ensureSession(): MediaSession {
        mediaSession?.let {
            if (!it.isActive) it.isActive = true
            return it
        }
        val session = MediaSession(appContext, "OrahakoMedia").apply {
            setCallback(sessionCallback, mainHandler)
            isActive = true
        }
        mediaSession = session
        return session
    }

    private fun updateArtwork(artworkUrl: String?) {
        if (artworkUrl == currentArtworkUrl) return
        currentArtworkUrl = artworkUrl
        artworkGeneration += 1L
        val gen = artworkGeneration
        artworkJob?.cancel()
        artworkJob = null
        if (artworkUrl == null) {
            currentArtworkBitmap = null
            return
        }
        currentArtworkBitmap = null
        artworkJob = scope.launch {
            val bitmap = fetchScaledArtwork(artworkUrl)
            runOnMain {
                if (released || gen != artworkGeneration || artworkUrl != currentArtworkUrl) {
                    bitmap?.recycle()
                    return@runOnMain
                }
                currentArtworkBitmap = bitmap
                syncSessionAndNotification()
            }
        }
    }

    private fun fetchScaledArtwork(url: String): Bitmap? = runCatching {
        val request = Request.Builder().url(url).get().build()
        httpClient.newCall(request).execute().use { response ->
            if (!response.isSuccessful) return null
            val body = response.body ?: return null
            val bytes = readBoundedBytes(body, MAX_ARTWORK_BYTES) ?: return null

            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
            val width = bounds.outWidth
            val height = bounds.outHeight
            if (width <= 0 || height <= 0) return null

            val sampleSize = calculateInSampleSize(width, height, MAX_ARTWORK_DIMENSION)
            val decodeOptions = BitmapFactory.Options().apply { inSampleSize = sampleSize }
            val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, decodeOptions)
                ?: return null
            val maxSide = max(decoded.width, decoded.height)
            if (maxSide <= MAX_ARTWORK_DIMENSION) return decoded

            val scale = MAX_ARTWORK_DIMENSION.toFloat() / maxSide.toFloat()
            val scaledWidth = max(1, (decoded.width * scale).roundToInt())
            val scaledHeight = max(1, (decoded.height * scale).roundToInt())
            Bitmap.createScaledBitmap(decoded, scaledWidth, scaledHeight, true).also {
                if (it !== decoded) decoded.recycle()
            }
        }
    }.getOrNull()

    private fun syncSessionAndNotification() {
        val url = currentUrl ?: return
        if (url.isEmpty()) return

        val session = ensureSession()
        val metadataBuilder = MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, currentTitle)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, currentArtist)
            .putString(MediaMetadata.METADATA_KEY_ALBUM, currentAlbum)
            .putLong(MediaMetadata.METADATA_KEY_DURATION, currentDurationMs.coerceAtLeast(0L))
        currentArtworkBitmap?.let { bitmap ->
            metadataBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, bitmap)
        }
        session.setMetadata(metadataBuilder.build())

        val isPlayingNow = status == MediaPlaybackStatus.PLAYING
        val isBufferingNow = status == MediaPlaybackStatus.BUFFERING && desiredPlaying
        val sessionState = when (status) {
            MediaPlaybackStatus.PLAYING -> PlaybackState.STATE_PLAYING
            MediaPlaybackStatus.BUFFERING ->
                if (desiredPlaying) PlaybackState.STATE_BUFFERING else PlaybackState.STATE_PAUSED
            MediaPlaybackStatus.PAUSED,
            MediaPlaybackStatus.ENDED -> PlaybackState.STATE_PAUSED
            MediaPlaybackStatus.ERROR -> PlaybackState.STATE_ERROR
            MediaPlaybackStatus.IDLE -> PlaybackState.STATE_STOPPED
        }

        var actions = PlaybackState.ACTION_PLAY or
            PlaybackState.ACTION_PAUSE or
            PlaybackState.ACTION_PLAY_PAUSE or
            PlaybackState.ACTION_STOP
        if (canNext) actions = actions or PlaybackState.ACTION_SKIP_TO_NEXT
        if (canPrevious) actions = actions or PlaybackState.ACTION_SKIP_TO_PREVIOUS
        if (canSeek) actions = actions or PlaybackState.ACTION_SEEK_TO

        val stateBuilder = PlaybackState.Builder()
            .setActions(actions)
            .setState(sessionState, currentPositionLocked(), if (isPlayingNow) playbackRate else 0f)
        if (status == MediaPlaybackStatus.ERROR && lastErrorMessage != null) {
            stateBuilder.setErrorMessage(lastErrorMessage)
        }
        session.setPlaybackState(stateBuilder.build())

        val foregroundActive = isPlayingNow || isBufferingNow
        val notification = buildMediaNotification(session, foregroundActive)
        MediaPlaybackService.publish(appContext, notification, foregroundActive)
    }

    private fun buildMediaNotification(
        session: MediaSession,
        isPlayingOrBuffering: Boolean,
    ): Notification {
        val compactIndices = ArrayList<Int>(3)
        var actionIndex = 0

        val deepLinkUri = deepLink?.let { runCatching { Uri.parse(it) }.getOrNull() }
        val builder = Notification.Builder(appContext, MediaPlaybackService.CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_media_music)
            .setContentTitle(currentTitle)
            .setContentText(currentArtist)
            .setSubText(currentAlbum.takeIf { it.isNotEmpty() })
            .setContentIntent(MediaPlaybackService.contentPendingIntent(appContext, deepLinkUri))
            .setDeleteIntent(MediaPlaybackService.dismissPendingIntent(appContext))
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setOnlyAlertOnce(true)
            .setOngoing(isPlayingOrBuffering)
            .setCategory(Notification.CATEGORY_TRANSPORT)

        currentArtworkBitmap?.let { builder.setLargeIcon(it) }

        if (canPrevious) {
            builder.addAction(
                Notification.Action.Builder(
                    android.graphics.drawable.Icon.createWithResource(
                        appContext,
                        R.drawable.ic_media_previous,
                    ),
                    appContext.getString(R.string.media_action_previous),
                    MediaPlaybackService.actionPendingIntent(
                        appContext,
                        MediaPlaybackService.ACTION_PREVIOUS,
                    ),
                ).build(),
            )
            compactIndices += actionIndex++
        }

        val toggleAction = if (isPlayingOrBuffering) {
            Notification.Action.Builder(
                android.graphics.drawable.Icon.createWithResource(
                    appContext,
                    R.drawable.ic_media_pause,
                ),
                appContext.getString(R.string.media_action_pause),
                MediaPlaybackService.actionPendingIntent(
                    appContext,
                    MediaPlaybackService.ACTION_PAUSE,
                ),
            ).build()
        } else {
            Notification.Action.Builder(
                android.graphics.drawable.Icon.createWithResource(
                    appContext,
                    R.drawable.ic_media_play,
                ),
                appContext.getString(R.string.media_action_play),
                MediaPlaybackService.actionPendingIntent(
                    appContext,
                    MediaPlaybackService.ACTION_PLAY,
                ),
            ).build()
        }
        builder.addAction(toggleAction)
        compactIndices += actionIndex++

        if (canNext) {
            builder.addAction(
                Notification.Action.Builder(
                    android.graphics.drawable.Icon.createWithResource(
                        appContext,
                        R.drawable.ic_media_next,
                    ),
                    appContext.getString(R.string.media_action_next),
                    MediaPlaybackService.actionPendingIntent(
                        appContext,
                        MediaPlaybackService.ACTION_NEXT,
                    ),
                ).build(),
            )
            compactIndices += actionIndex
        }

        val mediaStyle = Notification.MediaStyle()
            .setMediaSession(session.sessionToken)
            .setShowActionsInCompactView(*compactIndices.toIntArray())
        builder.style = mediaStyle

        return builder.build()
    }

    private fun requestAudioFocus(): Boolean {
        if (hasAudioFocus) return true
        val manager = audioManager ?: return true
        val request = audioFocusRequest ?: AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(
                AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build(),
            )
            .setOnAudioFocusChangeListener(audioFocusListener, mainHandler)
            .build()
            .also { audioFocusRequest = it }
        val granted = manager.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        hasAudioFocus = granted
        return granted
    }

    private fun abandonAudioFocus() {
        if (!hasAudioFocus) return
        val manager = audioManager
        val request = audioFocusRequest
        if (manager != null && request != null) {
            runCatching { manager.abandonAudioFocusRequest(request) }
        }
        hasAudioFocus = false
    }

    private fun registerNoisyReceiver() {
        if (noisyReceiverRegistered) return
        runCatching {
            ContextCompat.registerReceiver(
                appContext,
                noisyReceiver,
                IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY),
                ContextCompat.RECEIVER_NOT_EXPORTED,
            )
            noisyReceiverRegistered = true
        }
    }

    private fun unregisterNoisyReceiver() {
        if (!noisyReceiverRegistered) return
        runCatching { appContext.unregisterReceiver(noisyReceiver) }
        noisyReceiverRegistered = false
    }

    private fun currentPositionLocked(): Long {
        val mp = player ?: return pendingSeekMs.coerceAtLeast(0L)
        if (!prepared) return pendingSeekMs.coerceAtLeast(0L)
        return runCatching { mp.currentPosition.toLong().coerceAtLeast(0L) }
            .getOrDefault(pendingSeekMs.coerceAtLeast(0L))
    }

    private fun snapshotLocked(): MediaPlaybackSnapshot =
        MediaPlaybackSnapshot(
            status = status,
            positionMs = currentPositionLocked(),
            durationMs = currentDurationMs,
            playbackRate = playbackRate,
            volume = volume,
            muted = muted,
            trackId = currentTrackId,
            errorMessage = lastErrorMessage,
        )

    private fun emitStateLocked(): MediaPlaybackSnapshot {
        val snapshot = snapshotLocked()
        listener?.onStateChanged(snapshot)
        return snapshot
    }

    private fun runOnMain(action: () -> Unit) {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            action()
        } else {
            mainHandler.post(action)
        }
    }

    private fun <T> runOnMainSync(action: () -> T): T {
        if (Looper.myLooper() == Looper.getMainLooper()) {
            return action()
        }
        var result: Result<T>? = null
        val latch = CountDownLatch(1)
        val posted = mainHandler.post {
            result = runCatching(action)
            latch.countDown()
        }
        if (!posted) {
            throw IllegalStateException("Main looper unavailable for media playback operation")
        }
        latch.await()
        return result!!.getOrThrow()
    }

    companion object {
        private const val MAX_ARTWORK_BYTES = 2 * 1024 * 1024
        private const val MAX_ARTWORK_DIMENSION = 512

        private fun readBoundedBytes(body: ResponseBody, maxBytes: Int): ByteArray? {
            val contentLength = body.contentLength()
            if (contentLength > maxBytes) return null
            val initialCapacity = if (contentLength in 1..maxBytes) contentLength.toInt() else 8 * 1024
            val out = ByteArrayOutputStream(initialCapacity)
            val buffer = ByteArray(8 * 1024)
            var total = 0
            body.byteStream().use { stream ->
                while (true) {
                    val read = stream.read(buffer)
                    if (read <= 0) break
                    total += read
                    if (total > maxBytes) return null
                    out.write(buffer, 0, read)
                }
            }
            return if (total == 0) null else out.toByteArray()
        }

        private fun calculateInSampleSize(width: Int, height: Int, maxDim: Int): Int {
            var inSampleSize = 1
            while ((width / inSampleSize) > maxDim * 2 || (height / inSampleSize) > maxDim * 2) {
                inSampleSize *= 2
            }
            return inSampleSize
        }
    }
}
