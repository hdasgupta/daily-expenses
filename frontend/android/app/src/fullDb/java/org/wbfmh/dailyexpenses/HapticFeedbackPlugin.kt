package org.wbfmh.dailyexpenses

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "HapticFeedback")
class HapticFeedbackPlugin : Plugin() {

    private fun resolveVibrator(): Vibrator? {
        return try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                val manager =
                    context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
                manager?.defaultVibrator
            } else {
                @Suppress("DEPRECATION")
                context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
            }
        } catch (_: Throwable) {
            null
        }
    }

    @PluginMethod
    fun vibrate(call: PluginCall) {
        val pattern = call.getString("pattern")?.trim()?.lowercase() ?: "light"
        try {
            val vibrator = resolveVibrator()
            if (vibrator == null || !vibrator.hasVibrator()) {
                call.resolve(JSObject().put("triggered", false))
                return
            }

            val effect = when (pattern) {
                "success" -> {
                    // Subtle crisp double-tap confirmation
                    VibrationEffect.createWaveform(
                        longArrayOf(0L, 14L, 38L, 22L),
                        intArrayOf(0, 120, 0, 170),
                        -1,
                    )
                }
                "undo" -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        VibrationEffect.createPredefined(VibrationEffect.EFFECT_DOUBLE_CLICK)
                    } else {
                        VibrationEffect.createWaveform(
                            longArrayOf(0L, 12L, 30L, 14L),
                            intArrayOf(0, 130, 0, 130),
                            -1,
                        )
                    }
                }
                "warning" -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        VibrationEffect.createPredefined(VibrationEffect.EFFECT_CLICK)
                    } else {
                        VibrationEffect.createOneShot(22L, 145)
                    }
                }
                "error" -> {
                    VibrationEffect.createWaveform(
                        longArrayOf(0L, 28L, 45L, 28L),
                        intArrayOf(0, 180, 0, 180),
                        -1,
                    )
                }
                else -> {
                    // "light"
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        VibrationEffect.createPredefined(VibrationEffect.EFFECT_TICK)
                    } else {
                        VibrationEffect.createOneShot(12L, 110)
                    }
                }
            }

            vibrator.vibrate(effect)
            call.resolve(JSObject().put("triggered", true))
        } catch (_: Throwable) {
            call.resolve(JSObject().put("triggered", false))
        }
    }
}
