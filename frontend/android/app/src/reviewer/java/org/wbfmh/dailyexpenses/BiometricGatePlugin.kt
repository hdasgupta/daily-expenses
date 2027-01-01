package org.wbfmh.dailyexpenses

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "BiometricGate")
class BiometricGatePlugin : Plugin() {

    @PluginMethod
    fun isAvailable(call: PluginCall) {
        call.resolve(
            JSObject().apply {
                put("available", false)
                put("biometryAvailable", false)
                put("deviceCredentialAvailable", false)
                put("status", "unsupported")
            },
        )
    }

    @PluginMethod
    fun authenticate(call: PluginCall) {
        call.resolve(
            JSObject().apply {
                put("authenticated", false)
                put("unavailable", true)
                put("status", "unsupported")
                put("errorMessage", "Biometric authentication is not included in this role build.")
            },
        )
    }
}
