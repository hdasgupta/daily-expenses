package org.wbfmh.dailyexpenses

import android.content.Context

/**
 * No-op stub for Lite Mode APK (offline SQLite/Room storage is excluded from the lite flavor).
 */
class LocalRdbmsBridge(@Suppress("UNUSED_PARAMETER") context: Context) {
    fun close() {}
}
