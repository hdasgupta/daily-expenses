package org.wbfmh.dailyexpenses

import android.os.Build
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.util.concurrent.atomic.AtomicBoolean

@CapacitorPlugin(name = "BiometricGate")
class BiometricGatePlugin : Plugin() {

    private fun resolveAuthenticators(allowDeviceCredential: Boolean): Int {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            if (allowDeviceCredential) {
                BiometricManager.Authenticators.BIOMETRIC_STRONG or
                    BiometricManager.Authenticators.BIOMETRIC_WEAK or
                    BiometricManager.Authenticators.DEVICE_CREDENTIAL
            } else {
                BiometricManager.Authenticators.BIOMETRIC_STRONG or
                    BiometricManager.Authenticators.BIOMETRIC_WEAK
            }
        } else {
            if (allowDeviceCredential) {
                BiometricManager.Authenticators.BIOMETRIC_WEAK or
                    BiometricManager.Authenticators.DEVICE_CREDENTIAL
            } else {
                BiometricManager.Authenticators.BIOMETRIC_WEAK
            }
        }
    }

    private fun statusLabel(code: Int): String = when (code) {
        BiometricManager.BIOMETRIC_SUCCESS -> "available"
        BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE -> "no_hardware"
        BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE -> "hw_unavailable"
        BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "none_enrolled"
        BiometricManager.BIOMETRIC_ERROR_SECURITY_UPDATE_REQUIRED -> "security_update_required"
        BiometricManager.BIOMETRIC_ERROR_UNSUPPORTED -> "unsupported"
        else -> "unknown"
    }

    @PluginMethod
    fun isAvailable(call: PluginCall) {
        val allowDeviceCredential = call.getBoolean("allowDeviceCredential", true) ?: true
        val manager = BiometricManager.from(context)

        val bioCode = manager.canAuthenticate(resolveAuthenticators(false))
        val combinedCode = manager.canAuthenticate(resolveAuthenticators(allowDeviceCredential))

        val biometryAvailable = bioCode == BiometricManager.BIOMETRIC_SUCCESS
        val available = combinedCode == BiometricManager.BIOMETRIC_SUCCESS

        call.resolve(
            JSObject().apply {
                put("available", available)
                put("biometryAvailable", biometryAvailable)
                put("deviceCredentialAvailable", available && !biometryAvailable)
                put("status", statusLabel(combinedCode))
            },
        )
    }

    @PluginMethod
    fun authenticate(call: PluginCall) {
        val fragmentActivity = activity as? FragmentActivity
        if (fragmentActivity == null) {
            call.reject("BiometricPrompt requires a FragmentActivity host.")
            return
        }

        val title = call.getString("title") ?: "Confirm Admin Action"
        val subtitle = call.getString("subtitle") ?: "Authenticate with fingerprint or face unlock"
        val description = call.getString("description")
        val negativeButtonText = call.getString("negativeButtonText") ?: "Cancel"
        val allowDeviceCredential = call.getBoolean("allowDeviceCredential", true) ?: true

        val authenticators = resolveAuthenticators(allowDeviceCredential)
        val manager = BiometricManager.from(context)
        val canAuth = manager.canAuthenticate(authenticators)
        if (canAuth != BiometricManager.BIOMETRIC_SUCCESS) {
            call.resolve(
                JSObject().apply {
                    put("authenticated", false)
                    put("unavailable", true)
                    put("status", statusLabel(canAuth))
                    put("errorMessage", "Biometric authentication is not available (${statusLabel(canAuth)}).")
                },
            )
            return
        }

        val settled = AtomicBoolean(false)

        fragmentActivity.runOnUiThread {
            try {
                val executor = ContextCompat.getMainExecutor(fragmentActivity)
                val callback = object : BiometricPrompt.AuthenticationCallback() {
                    override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) {
                        if (settled.compareAndSet(false, true)) {
                            call.resolve(
                                JSObject().apply {
                                    put("authenticated", true)
                                    put("authenticationType", result.authenticationType)
                                },
                            )
                        }
                    }

                    override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                        if (settled.compareAndSet(false, true)) {
                            val cancelled =
                                errorCode == BiometricPrompt.ERROR_NEGATIVE_BUTTON ||
                                    errorCode == BiometricPrompt.ERROR_USER_CANCELED ||
                                    errorCode == BiometricPrompt.ERROR_CANCELED
                            call.resolve(
                                JSObject().apply {
                                    put("authenticated", false)
                                    put("cancelled", cancelled)
                                    put("errorCode", errorCode)
                                    put("errorMessage", errString.toString())
                                },
                            )
                        }
                    }

                    override fun onAuthenticationFailed() {
                        // System prompt remains open for retries until user succeeds, cancels, or locks out.
                    }
                }

                val promptInfoBuilder = BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setSubtitle(subtitle)
                    .setConfirmationRequired(true)

                if (!description.isNullOrBlank()) {
                    promptInfoBuilder.setDescription(description)
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                    promptInfoBuilder.setAllowedAuthenticators(authenticators)
                    if (!allowDeviceCredential) {
                        promptInfoBuilder.setNegativeButtonText(negativeButtonText)
                    }
                } else {
                    if (allowDeviceCredential) {
                        @Suppress("DEPRECATION")
                        promptInfoBuilder.setDeviceCredentialAllowed(true)
                    } else {
                        promptInfoBuilder.setNegativeButtonText(negativeButtonText)
                    }
                }

                val biometricPrompt = BiometricPrompt(fragmentActivity, executor, callback)
                biometricPrompt.authenticate(promptInfoBuilder.build())
            } catch (err: Throwable) {
                if (settled.compareAndSet(false, true)) {
                    call.reject("BiometricPrompt error: ${err.message}", err as? Exception)
                }
            }
        }
    }
}
