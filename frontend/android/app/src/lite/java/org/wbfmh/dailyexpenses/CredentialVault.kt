package org.wbfmh.dailyexpenses

import android.webkit.JavascriptInterface
import android.webkit.WebView

/**
 * No-op stub for Lite Mode APK (androidx.credentials is excluded from the lite flavor).
 */
class CredentialVault(
    @Suppress("UNUSED_PARAMETER") activity: MainActivity,
    @Suppress("UNUSED_PARAMETER") webView: WebView,
) {
    @JavascriptInterface
    fun isAvailable(): Boolean = false
}
