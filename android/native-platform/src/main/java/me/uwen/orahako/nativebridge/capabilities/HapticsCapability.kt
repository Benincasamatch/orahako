package me.uwen.orahako.nativebridge.capabilities

import androidx.core.view.HapticFeedbackConstantsCompat
import androidx.core.view.ViewCompat
import me.uwen.orahako.nativebridge.NativeCapability
import me.uwen.orahako.nativebridge.NativeCapabilityBinding
import me.uwen.orahako.nativebridge.NativeCapabilityHost
import me.uwen.orahako.nativebridge.NativeInvokeResult

/**
 * Semantic, permission-free Android haptics backed by the current decor view.
 * AndroidX supplies the documented fallback feedback on older API levels.
 */
class HapticsCapability internal constructor(
    private val host: NativeCapabilityHost,
    override val config: Map<String, Any?>,
    private val performerProvider: () -> HapticFeedbackPerformer?,
) : NativeCapability {

    constructor(host: NativeCapabilityHost, config: Map<String, Any?>) : this(
        host,
        config,
        {
            host.activity?.window?.decorView?.let { view ->
                HapticFeedbackPerformer { effect ->
                    ViewCompat.performHapticFeedback(view, effect)
                }
            }
        },
    )

    override val id: String = ID
    override val version: Int = VERSION
    override val methods: Set<String> = setOf(METHOD_PERFORM)

    override fun bind(): NativeCapabilityBinding = Binding()

    private inner class Binding : NativeCapabilityBinding {

        override fun invoke(
            method: String,
            payload: Map<String, Any?>,
            result: NativeInvokeResult,
        ) {
            when (method) {
                METHOD_PERFORM -> perform(payload, result)
            }
        }

        override fun release() = Unit

        private fun perform(payload: Map<String, Any?>, result: NativeInvokeResult) {
            val effect = payload["effect"] as? String
                ?: throw IllegalArgumentException("Haptic effect must be a string")
            val feedbackConstant = EFFECT_CONSTANTS[effect]
                ?: throw IllegalArgumentException("Unknown haptic effect: $effect")

            host.runOnUiThread {
                try {
                    val performed = performerProvider()?.perform(feedbackConstant) == true
                    result.resolve(mapOf("performed" to performed))
                } catch (error: Exception) {
                    result.reject(
                        "Haptic feedback failed: " +
                            (error.message ?: error.javaClass.simpleName),
                        error,
                    )
                }
            }
        }
    }

    companion object {
        const val ID = "native.haptics"
        const val VERSION = 1
        const val METHOD_PERFORM = "perform"

        private val EFFECT_CONSTANTS = mapOf(
            "tap" to HapticFeedbackConstantsCompat.CONTEXT_CLICK,
            "segment" to HapticFeedbackConstantsCompat.SEGMENT_TICK,
            "segmentFrequent" to HapticFeedbackConstantsCompat.SEGMENT_FREQUENT_TICK,
            "toggleOn" to HapticFeedbackConstantsCompat.TOGGLE_ON,
            "toggleOff" to HapticFeedbackConstantsCompat.TOGGLE_OFF,
            "gestureThresholdActivate" to
                HapticFeedbackConstantsCompat.GESTURE_THRESHOLD_ACTIVATE,
            "gestureThresholdDeactivate" to
                HapticFeedbackConstantsCompat.GESTURE_THRESHOLD_DEACTIVATE,
            "confirm" to HapticFeedbackConstantsCompat.CONFIRM,
            "reject" to HapticFeedbackConstantsCompat.REJECT,
        )
    }
}

/** Injectable view-bound performer; Android framework calls stay out of local unit tests. */
internal fun interface HapticFeedbackPerformer {
    fun perform(effect: Int): Boolean
}
