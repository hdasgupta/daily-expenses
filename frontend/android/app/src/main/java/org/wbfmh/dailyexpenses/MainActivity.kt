package org.wbfmh.dailyexpenses

import android.content.Intent
import android.os.Bundle
import androidx.activity.OnBackPressedCallback
import com.getcapacitor.BridgeActivity
import org.json.JSONObject

class MainActivity : BridgeActivity() {

    private var credentialVault: CredentialVault? = null
    private var localRdbmsBridge: LocalRdbmsBridge? = null
    private var backCallback: OnBackPressedCallback? = null

    private fun extractAppLinkPath(intent: Intent?): String? {
        if (intent?.action != Intent.ACTION_VIEW) return null
        val uri = intent.data ?: return null
        val host = uri.host?.lowercase() ?: return null
        if (host != "daily-expenses-wbffmh.vercel.app") return null
        val path = uri.encodedPath?.takeIf { it.isNotEmpty() } ?: "/"
        val query = uri.encodedQuery?.let { "?$it" } ?: ""
        val fragment = uri.encodedFragment?.let { "#$it" } ?: ""
        return "$path$query$fragment"
    }

    private fun dispatchAppLinkToWebView(intent: Intent?) {
        val targetPath = extractAppLinkPath(intent) ?: return
        val wv = bridge?.webView ?: return
        val quoted = JSONObject.quote(targetPath)
        val script =
            "(function(){try{window.__dailyExpensesPendingDeepLink=$quoted;if(window.__dailyExpensesOpenDeepLink){window.__dailyExpensesOpenDeepLink($quoted);}}catch(e){}})()"
        wv.post {
            wv.evaluateJavascript(script, null)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(AppUpdaterPlugin::class.java)
        if (BuildConfig.APP_ROLE != "lite") {
            registerPlugin(FileCachePlugin::class.java)
            registerPlugin(ReminderNotifierPlugin::class.java)
            registerPlugin(LocalRdbmsPlugin::class.java)
            registerPlugin(HapticFeedbackPlugin::class.java)
        }
        registerPlugin(MlKitOcrPlugin::class.java)
        registerPlugin(BiometricGatePlugin::class.java)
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

        webView.settings.javaScriptEnabled = true

        if (BuildConfig.APP_ROLE != "lite") {
            val vault = CredentialVault(
                activity = this,
                webView = webView,
            )
            credentialVault = vault
            webView.addJavascriptInterface(
                vault,
                "DailyExpensesCredentialVault",
            )
        }

        if (BuildConfig.APP_ROLE != "lite") {
            val rdbms = LocalRdbmsBridge(this)
            localRdbmsBridge = rdbms
            webView.addJavascriptInterface(
                rdbms,
                "DailyExpensesLocalRdbms",
            )
        }

        dispatchAppLinkToWebView(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        dispatchAppLinkToWebView(intent)
    }


    override fun onDestroy() {
        backCallback?.remove()
        backCallback = null

        bridge.webView?.removeJavascriptInterface(
            "DailyExpensesCredentialVault",
        )
        bridge.webView?.removeJavascriptInterface(
            "DailyExpensesLocalRdbms",
        )

        localRdbmsBridge?.close()
        localRdbmsBridge = null
        credentialVault = null

        super.onDestroy()
    }
}
