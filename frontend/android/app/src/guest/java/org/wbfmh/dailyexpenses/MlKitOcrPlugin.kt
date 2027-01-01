package org.wbfmh.dailyexpenses

import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "MlKitOcr")
class MlKitOcrPlugin : Plugin() {

    @PluginMethod
    fun isAvailable(call: PluginCall) {
        val ret = JSObject()
        ret.put("available", false)
        call.resolve(ret)
    }

    @PluginMethod
    fun recognizeBase64(call: PluginCall) {
        call.reject("ML Kit OCR is not included in this role build.")
    }
}
