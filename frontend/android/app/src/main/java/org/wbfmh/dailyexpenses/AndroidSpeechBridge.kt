package org.wbfmh.dailyexpenses

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.media.ToneGenerator
import android.os.Build
import android.os.Bundle
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject

class AndroidSpeechBridge(
    private val activity: Activity,
    private val webView: WebView,
) {
    companion object {
        const val REQUEST_RECORD_AUDIO = 9412
    }

    private var speechRecognizer: SpeechRecognizer? = null
    private var pendingLang: String? = null
    private var btPermissionRequested = false
    private var btScoActive = false
    private var savedAudioMode: Int = AudioManager.MODE_NORMAL

    @JavascriptInterface
    fun playBeep() {
        activity.runOnUiThread {
            try {
                val stream = if (btScoActive) {
                    AudioManager.STREAM_VOICE_CALL
                } else {
                    AudioManager.STREAM_NOTIFICATION
                }
                val tone = ToneGenerator(stream, 80)
                tone.startTone(ToneGenerator.TONE_PROP_BEEP, 130)
                webView.postDelayed({
                    try {
                        tone.release()
                    } catch (_: Exception) {
                        // Ignore release errors
                    }
                }, 260L)
            } catch (_: Exception) {
                // Ignore beep errors on devices without tone generator support
            }
        }
    }

    @JavascriptInterface
    fun isAvailable(): Boolean {
        return SpeechRecognizer.isRecognitionAvailable(activity)
    }

    @JavascriptInterface
    fun hasPermission(): Boolean {
        return ContextCompat.checkSelfPermission(
            activity,
            Manifest.permission.RECORD_AUDIO,
        ) == PackageManager.PERMISSION_GRANTED
    }

    private fun hasBluetoothPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            ContextCompat.checkSelfPermission(
                activity,
                Manifest.permission.BLUETOOTH_CONNECT,
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    @JavascriptInterface
    fun startListening(lang: String?) {
        val targetLang = if (lang.isNullOrBlank()) "en-IN" else lang.trim()
        activity.runOnUiThread {
            val missing = mutableListOf<String>()
            if (!hasPermission()) {
                missing.add(Manifest.permission.RECORD_AUDIO)
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S &&
                !hasBluetoothPermission() &&
                !btPermissionRequested
            ) {
                btPermissionRequested = true
                missing.add(Manifest.permission.BLUETOOTH_CONNECT)
            }
            if (missing.isNotEmpty()) {
                pendingLang = targetLang
                ActivityCompat.requestPermissions(
                    activity,
                    missing.toTypedArray(),
                    REQUEST_RECORD_AUDIO,
                )
                return@runOnUiThread
            }
            enableBluetoothHeadsetMic()
            beginRecognition(targetLang)
        }
    }

    @JavascriptInterface
    fun stopListening() {
        activity.runOnUiThread {
            try {
                speechRecognizer?.stopListening()
            } catch (_: Exception) {
                // Ignore stop errors
            }
            releaseBluetoothHeadsetMic()
        }
    }

    fun onPermissionResult(requestCode: Int, grantResults: IntArray): Boolean {
        if (requestCode != REQUEST_RECORD_AUDIO) return false
        val lang = pendingLang ?: "en-IN"
        pendingLang = null
        // Check actual RECORD_AUDIO permission state so speech still works even if BLUETOOTH_CONNECT is declined
        if (hasPermission()) {
            activity.runOnUiThread {
                enableBluetoothHeadsetMic()
                beginRecognition(lang)
            }
        } else {
            emitEvent("error", "not-allowed")
            emitEvent("end", "")
        }
        return true
    }

    private fun enableBluetoothHeadsetMic() {
        if (btScoActive) return
        val audioManager = activity.getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                if (!hasBluetoothPermission()) return
                val btDevice = audioManager.availableCommunicationDevices.firstOrNull { dev ->
                    dev.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO ||
                        dev.type == AudioDeviceInfo.TYPE_BLE_HEADSET
                } ?: return
                savedAudioMode = audioManager.mode
                audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
                val ok = audioManager.setCommunicationDevice(btDevice)
                if (ok) {
                    btScoActive = true
                } else {
                    audioManager.mode = savedAudioMode
                }
            } else {
                @Suppress("DEPRECATION")
                if (!audioManager.isBluetoothScoAvailableOffCall) return
                savedAudioMode = audioManager.mode
                audioManager.mode = AudioManager.MODE_IN_COMMUNICATION
                @Suppress("DEPRECATION")
                audioManager.startBluetoothSco()
                @Suppress("DEPRECATION")
                audioManager.isBluetoothScoOn = true
                btScoActive = true
            }
        } catch (_: Exception) {
            // Fall back silently to phone mic if Bluetooth routing fails
            btScoActive = false
        }
    }

    private fun releaseBluetoothHeadsetMic() {
        if (!btScoActive) return
        val audioManager = activity.getSystemService(Context.AUDIO_SERVICE) as? AudioManager
        btScoActive = false
        if (audioManager == null) return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                audioManager.clearCommunicationDevice()
            } else {
                @Suppress("DEPRECATION")
                audioManager.isBluetoothScoOn = false
                @Suppress("DEPRECATION")
                audioManager.stopBluetoothSco()
            }
            audioManager.mode = savedAudioMode
        } catch (_: Exception) {
            // Ignore cleanup errors
        }
    }

    private fun beginRecognition(lang: String) {
        if (!SpeechRecognizer.isRecognitionAvailable(activity)) {
            emitEvent("error", "service-not-allowed")
            emitEvent("end", "")
            return
        }

        destroyRecognizer()

        val recognizer = SpeechRecognizer.createSpeechRecognizer(activity)
        speechRecognizer = recognizer

        recognizer.setRecognitionListener(object : RecognitionListener {
            override fun onReadyForSpeech(params: Bundle?) {
                emitEvent("start", "")
            }

            override fun onBeginningOfSpeech() {}
            private var rmsFloorDb = 2.0f
            private var lastLevelEmitAt = 0L
            override fun onRmsChanged(rmsdB: Float) {
                if (rmsdB < rmsFloorDb + 1.5f) {
                    rmsFloorDb = rmsFloorDb * 0.92f + rmsdB * 0.08f
                }
                val now = System.currentTimeMillis()
                if (now - lastLevelEmitAt >= 80L) {
                    lastLevelEmitAt = now
                    val normalized = ((rmsdB - rmsFloorDb) / 8.0f).coerceIn(0.0f, 1.0f)
                    emitEvent("level", String.format(java.util.Locale.US, "%.2f", normalized))
                }
            }
            override fun onBufferReceived(buffer: ByteArray?) {}

            override fun onEndOfSpeech() {
                // Do NOT emit "end" here: Android invokes onResults() or onError() afterwards.
                // Emitting "end" early triggers a JS restart that destroys the recognizer before results arrive.
                emitEvent("level", "0.00")
                emitEvent("processing", "")
            }

            override fun onError(error: Int) {
                val code = when (error) {
                    SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "not-allowed"
                    SpeechRecognizer.ERROR_NO_MATCH,
                    SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "no-speech"
                    SpeechRecognizer.ERROR_NETWORK,
                    SpeechRecognizer.ERROR_NETWORK_TIMEOUT -> "network"
                    SpeechRecognizer.ERROR_AUDIO -> "audio-capture"
                    SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "busy"
                    else -> "speech-error"
                }
                // Emit only "error" so JS keeps its error-specific backoff (e.g. 1200ms for "busy",
                // 1800ms for "network") instead of being overwritten by an immediate "end" restart.
                emitEvent("level", "0.00")
                emitEvent("error", code)
            }

            override fun onResults(results: Bundle?) {
                val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    ?.map { it.trim() }
                    ?.filter { it.isNotEmpty() }
                    .orEmpty()
                val preferred = matches.firstOrNull { m ->
                    Regex("\\b(raja|raza|rajah|roger|open|click|select|write|change|filter|report|diet|inventory)\\b", RegexOption.IGNORE_CASE).containsMatchIn(m)
                } ?: matches.firstOrNull().orEmpty()
                emitEvent("level", "0.00")
                if (preferred.isNotEmpty()) {
                    emitEvent("final", preferred)
                }
                emitEvent("end", "")
            }

            override fun onPartialResults(partialResults: Bundle?) {
                val matches = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                val partial = matches?.firstOrNull()?.trim().orEmpty()
                if (partial.isNotEmpty()) {
                    emitEvent("interim", partial)
                }
            }

            override fun onEvent(eventType: Int, params: Bundle?) {}
        })

        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE, lang)
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, lang)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5)
            putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false)
            putExtra("android.speech.extra.EXTRA_ADDITIONAL_LANGUAGES", arrayOf("en-IN", "en-GB", "en-US"))
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1500L)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1200L)
            putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_MINIMUM_LENGTH_MILLIS, 1000L)
        }

        try {
            recognizer.startListening(intent)
        } catch (_: Exception) {
            emitEvent("error", "speech-error")
            emitEvent("end", "")
        }
    }

    private fun emitEvent(type: String, value: String) {
        val payload = JSONObject().apply {
            put("type", type)
            put("value", value)
        }.toString()
        webView.post {
            webView.evaluateJavascript(
                "window.__onNativeVoiceEvent && window.__onNativeVoiceEvent($payload);",
                null,
            )
        }
    }

    private fun destroyRecognizer() {
        try {
            speechRecognizer?.cancel()
            speechRecognizer?.destroy()
        } catch (_: Exception) {
            // Ignore cleanup errors
        }
        speechRecognizer = null
    }

    fun destroy() {
        activity.runOnUiThread {
            destroyRecognizer()
            releaseBluetoothHeadsetMic()
        }
    }
}
