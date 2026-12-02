package org.wbfmh.dailyexpenses

import android.os.Bundle
import androidx.activity.OnBackPressedCallback
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {

    private var credentialVault: CredentialVault? = null
    private var speechBridge: AndroidSpeechBridge? = null
    private var backCallback: OnBackPressedCallback? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val callback = object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                val wv = bridge?.webView
                if (wv == null) {
                    isEnabled = false
                    onBackPressedDispatcher.onBackPressed()
                    isEnabled = true
                    return
                }
                wv.evaluateJavascript(
                    "(function(){try{return window.__dailyExpensesGoBack?Boolean(window.__dailyExpensesGoBack()):false;}catch(e){return false;}})()"
                ) { result ->
                    if (result == "true") {
                        return@evaluateJavascript
                    }
                    if (wv.canGoBack()) {
                        wv.goBack()
                    } else {
                        isEnabled = false
                        onBackPressedDispatcher.onBackPressed()
                        isEnabled = true
                    }
                }
            }
        }
        backCallback = callback
        onBackPressedDispatcher.addCallback(this, callback)

        val webView = bridge.webView ?: return

        val vault = CredentialVault(
            activity = this,
            webView = webView,
        )
        credentialVault = vault

        val speech = AndroidSpeechBridge(
            activity = this,
            webView = webView,
        )
        speechBridge = speech

        webView.settings.javaScriptEnabled = true

        webView.addJavascriptInterface(
            vault,
            "DailyExpensesCredentialVault",
        )
        webView.addJavascriptInterface(
            speech,
            "DailyExpensesSpeech",
        )
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        if (speechBridge?.onPermissionResult(requestCode, grantResults) == true) {
            return
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    }

    override fun onDestroy() {
        backCallback?.remove()
        backCallback = null

        bridge.webView?.removeJavascriptInterface(
            "DailyExpensesCredentialVault",
        )
        bridge.webView?.removeJavascriptInterface(
            "DailyExpensesSpeech",
        )

        credentialVault = null
        speechBridge?.destroy()
        speechBridge = null

        super.onDestroy()
    }
}
