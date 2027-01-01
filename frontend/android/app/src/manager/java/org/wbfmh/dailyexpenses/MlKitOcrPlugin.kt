package org.wbfmh.dailyexpenses

import android.graphics.BitmapFactory
import android.util.Base64
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

@CapacitorPlugin(name = "MlKitOcr")
class MlKitOcrPlugin : Plugin() {

    private val decodeExecutor: ExecutorService = Executors.newFixedThreadPool(2)
    @Volatile
    private var recognizer: TextRecognizer? = null

    private fun getRecognizer(): TextRecognizer {
        return recognizer ?: synchronized(this) {
            recognizer ?: TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS).also {
                recognizer = it
            }
        }
    }

    @PluginMethod
    fun isAvailable(call: PluginCall) {
        val ret = JSObject()
        ret.put("available", true)
        call.resolve(ret)
    }

    @PluginMethod
    fun recognizeBase64(call: PluginCall) {
        val raw = call.getString("imageBase64")
        if (raw.isNullOrBlank()) {
            call.reject("imageBase64 is required")
            return
        }

        decodeExecutor.execute {
            try {
                val commaIdx = raw.indexOf(',')
                val cleanBase64 = if (commaIdx >= 0) raw.substring(commaIdx + 1) else raw
                val bytes = Base64.decode(cleanBase64, Base64.DEFAULT)
                val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                if (bitmap == null) {
                    call.reject("Failed to decode image bitmap")
                    return@execute
                }

                val inputImage = InputImage.fromBitmap(bitmap, 0)
                getRecognizer()
                    .process(inputImage)
                    .addOnSuccessListener { visionText ->
                        try {
                            val blocksArr = JSArray()
                            for (block in visionText.textBlocks) {
                                val blockObj = JSObject()
                                blockObj.put("text", block.text)
                                val linesArr = JSArray()
                                for (line in block.lines) {
                                    linesArr.put(line.text)
                                }
                                blockObj.put("lines", linesArr)
                                blocksArr.put(blockObj)
                            }
                            val result = JSObject()
                            result.put("text", visionText.text ?: "")
                            result.put("blocks", blocksArr)
                            call.resolve(result)
                        } catch (e: Throwable) {
                            call.reject("Failed to serialize OCR result: ${e.message}", e as? Exception)
                        } finally {
                            if (!bitmap.isRecycled) {
                                bitmap.recycle()
                            }
                        }
                    }
                    .addOnFailureListener { err ->
                        if (!bitmap.isRecycled) {
                            bitmap.recycle()
                        }
                        call.reject("ML Kit OCR failed: ${err.message}", err)
                    }
            } catch (e: Throwable) {
                call.reject("ML Kit OCR error: ${e.message}", e as? Exception)
            }
        }
    }

    override fun handleOnDestroy() {
        try {
            recognizer?.close()
        } catch (_: Throwable) {
        }
        recognizer = null
        try {
            decodeExecutor.shutdown()
        } catch (_: Throwable) {
        }
        super.handleOnDestroy()
    }
}
