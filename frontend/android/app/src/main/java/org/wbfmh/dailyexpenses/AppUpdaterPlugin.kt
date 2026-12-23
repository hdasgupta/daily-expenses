package org.wbfmh.dailyexpenses

import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.Intent
import android.content.pm.PackageInfo
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import java.io.BufferedInputStream
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL

@CapacitorPlugin(name = "AppUpdater")
class AppUpdaterPlugin : Plugin() {

    private val updatesDirName = "daily-expenses-updates"
    private val staleApkMaxAgeMs = 7L * 24L * 60L * 60L * 1000L

    override fun load() {
        super.load()
        // Automatically clean up leftover temp files and outdated APKs on every app launch
        Thread {
            try {
                cleanupCachedFilesInternal(keepVersion = null)
            } catch (_: Exception) {
                // Non-fatal startup cleanup
            }
        }.start()
    }

    @PluginMethod
    fun cleanupInstalledOrOldApks(call: PluginCall) {
        val latestVersion = call.getString("latestVersion")?.trim()?.takeIf { it.isNotEmpty() }
        val keepNewer = call.getBoolean("keepNewer") ?: true
        try {
            val deletedCount = cleanupCachedFilesInternal(
                keepVersion = if (keepNewer) latestVersion else "",
            )
            call.resolve(
                JSObject().apply {
                    put("deletedCount", deletedCount)
                },
            )
        } catch (error: Exception) {
            call.reject(error.message ?: "Unable to clean up cached APK files.", error)
        }
    }

    private fun cleanupCachedFilesInternal(keepVersion: String?): Int {
        val updatesDir = File(context.cacheDir, updatesDirName)
        if (!updatesDir.exists() || !updatesDir.isDirectory) return 0

        val now = System.currentTimeMillis()
        val installedVersion = try {
            val pm = context.packageManager
            val info = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(
                    context.packageName,
                    android.content.pm.PackageManager.PackageInfoFlags.of(0),
                )
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(context.packageName, 0)
            }
            info.versionName ?: ""
        } catch (_: Exception) {
            ""
        }

        val normalizedKeep = keepVersion?.removePrefix("v")?.removePrefix("V")?.trim()
        val shouldKeepAnyApk = !normalizedKeep.isNullOrEmpty() &&
            compareVersionStrings(normalizedKeep, installedVersion) > 0

        var deleted = 0
        updatesDir.listFiles()?.forEach { file ->
            if (!file.isFile) return@forEach
            val name = file.name.lowercase()
            if (name.endsWith(".part")) {
                if (file.delete()) deleted += 1
                return@forEach
            }
            if (!name.endsWith(".apk")) return@forEach

            val isStale = (now - file.lastModified()) > staleApkMaxAgeMs
            val matchesKeepVersion = shouldKeepAnyApk &&
                normalizedKeep != null &&
                file.name.contains(normalizedKeep, ignoreCase = true)

            val shouldDelete = if (keepVersion == null) {
                // On offline plugin init, delete stale APKs (>7 days) without discarding a fresh download
                isStale
            } else {
                !matchesKeepVersion || isStale
            }
            if (shouldDelete && file.delete()) {
                deleted += 1
            }
        }
        return deleted
    }

    private fun compareVersionStrings(aRaw: String, bRaw: String): Int {
        val a = aRaw.removePrefix("v").removePrefix("V").substringBefore("-")
            .split(".").mapNotNull { it.toIntOrNull() }
        val b = bRaw.removePrefix("v").removePrefix("V").substringBefore("-")
            .split(".").mapNotNull { it.toIntOrNull() }
        val len = maxOf(a.size, b.size)
        for (i in 0 until len) {
            val av = a.getOrElse(i) { 0 }
            val bv = b.getOrElse(i) { 0 }
            if (av > bv) return 1
            if (av < bv) return -1
        }
        return 0
    }

    @PluginMethod
    fun getInstalledVersion(call: PluginCall) {
        try {
            val pm = context.packageManager
            val info: PackageInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                pm.getPackageInfo(
                    context.packageName,
                    android.content.pm.PackageManager.PackageInfoFlags.of(0),
                )
            } else {
                @Suppress("DEPRECATION")
                pm.getPackageInfo(context.packageName, 0)
            }

            val versionCode = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                info.longVersionCode
            } else {
                @Suppress("DEPRECATION")
                info.versionCode.toLong()
            }

            call.resolve(
                JSObject().apply {
                    put("versionName", info.versionName ?: "")
                    put("versionCode", versionCode)
                },
            )
        } catch (error: Exception) {
            call.reject(error.message ?: "Unable to read installed app version.", error)
        }
    }

    @PluginMethod
    fun downloadApkSilently(call: PluginCall) {
        val expectedSize = call.getDouble("expectedSize")?.toLong() ?: 0L
        downloadApkInternal(call, expectedSize = expectedSize, autoLaunchInstaller = false)
    }

    @PluginMethod
    fun downloadAndInstallApk(call: PluginCall) {
        val expectedSize = call.getDouble("expectedSize")?.toLong() ?: 0L
        downloadApkInternal(call, expectedSize = expectedSize, autoLaunchInstaller = true)
    }

    private fun downloadApkInternal(
        call: PluginCall,
        expectedSize: Long,
        autoLaunchInstaller: Boolean,
    ) {
        val urlString = call.getString("url")?.trim()
        val rawFileName = call.getString("fileName") ?: "daily-expenses-update.apk"
        val fileName = sanitizeApkFileName(rawFileName)

        if (urlString.isNullOrBlank()) {
            call.reject("APK download URL is missing.")
            return
        }

        Thread {
            var connection: HttpURLConnection? = null
            try {
                val updatesDir = File(context.cacheDir, updatesDirName)
                if (!updatesDir.exists() && !updatesDir.mkdirs()) {
                    call.reject("Unable to create update download directory.")
                    return@Thread
                }

                val targetFile = File(updatesDir, fileName)
                // Reuse already-downloaded APK if it matches the expected release size
                val hasValidCache = targetFile.exists() &&
                    targetFile.isFile &&
                    targetFile.length() > 0L &&
                    (expectedSize <= 0L || targetFile.length() == expectedSize)

                if (hasValidCache) {
                    if (autoLaunchInstaller) {
                        launchApkInstaller(targetFile, fileName, call)
                    } else {
                        call.resolve(
                            JSObject().apply {
                                put("status", "ready")
                                put("fileName", fileName)
                                put("cached", true)
                                put("size", targetFile.length())
                            },
                        )
                    }
                    return@Thread
                }

                // Clear older cached APKs before downloading the latest one
                updatesDir.listFiles()?.forEach { oldFile ->
                    if (oldFile.isFile && oldFile.name != fileName) {
                        oldFile.delete()
                    }
                }

                val tempFile = File(updatesDir, "$fileName.part")
                if (tempFile.exists()) tempFile.delete()

                var currentUrl = urlString
                var redirects = 0
                while (redirects < 8) {
                    val conn = (URL(currentUrl).openConnection() as HttpURLConnection).apply {
                        requestMethod = "GET"
                        connectTimeout = 20_000
                        readTimeout = 60_000
                        instanceFollowRedirects = true
                        setRequestProperty("Accept", "application/octet-stream, application/vnd.android.package-archive, */*")
                        setRequestProperty("User-Agent", "DailyExpenses-Android-Updater")
                    }
                    connection = conn
                    val code = conn.responseCode
                    if (code in 300..399) {
                        val location = conn.getHeaderField("Location")
                        conn.disconnect()
                        if (location.isNullOrBlank()) {
                            call.reject("APK download redirect had no destination URL.")
                            return@Thread
                        }
                        currentUrl = URL(URL(currentUrl), location).toString()
                        redirects += 1
                        continue
                    }
                    if (code !in 200..299) {
                        conn.disconnect()
                        call.reject("Failed to download APK (HTTP $code).")
                        return@Thread
                    }
                    break
                }

                val activeConn = connection
                    ?: run {
                        call.reject("Could not connect to APK download server.")
                        return@Thread
                    }

                val totalBytes = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                    activeConn.contentLengthLong
                } else {
                    @Suppress("DEPRECATION")
                    activeConn.contentLength.toLong()
                }

                var receivedBytes = 0L
                var lastEmitAt = 0L

                BufferedInputStream(activeConn.inputStream).use { input ->
                    FileOutputStream(tempFile).use { output ->
                        val buffer = ByteArray(16 * 1024)
                        while (true) {
                            val read = input.read(buffer)
                            if (read <= 0) break
                            output.write(buffer, 0, read)
                            receivedBytes += read

                            val now = System.currentTimeMillis()
                            if (now - lastEmitAt >= 180L || (totalBytes > 0 && receivedBytes >= totalBytes)) {
                                lastEmitAt = now
                                val percent = if (totalBytes > 0) {
                                    ((receivedBytes * 100.0) / totalBytes).toInt().coerceIn(0, 100)
                                } else {
                                    -1
                                }
                                notifyListeners(
                                    "downloadProgress",
                                    JSObject().apply {
                                        put("receivedBytes", receivedBytes)
                                        put("totalBytes", totalBytes)
                                        put("percent", percent)
                                    },
                                )
                            }
                        }
                        output.flush()
                    }
                }

                if (targetFile.exists()) targetFile.delete()
                if (!tempFile.renameTo(targetFile)) {
                    tempFile.copyTo(targetFile, overwrite = true)
                    tempFile.delete()
                }

                if (autoLaunchInstaller) {
                    launchApkInstaller(targetFile, fileName, call)
                } else {
                    call.resolve(
                        JSObject().apply {
                            put("status", "ready")
                            put("fileName", fileName)
                            put("cached", false)
                            put("size", targetFile.length())
                        },
                    )
                }
            } catch (error: Exception) {
                call.reject(error.message ?: "Failed to download APK update.", error)
            } finally {
                connection?.disconnect()
            }
        }.start()
    }

    @PluginMethod
    fun installCachedApk(call: PluginCall) {
        val rawFileName = call.getString("fileName") ?: "daily-expenses-update.apk"
        val fileName = sanitizeApkFileName(rawFileName)
        val file = File(File(context.cacheDir, updatesDirName), fileName)

        if (!file.exists() || !file.isFile) {
            call.reject("Downloaded APK file was not found. Please download the update again.")
            return
        }

        launchApkInstaller(file, fileName, call)
    }

    private fun launchApkInstaller(file: File, fileName: String, call: PluginCall) {
        // Android 8+ requires user permission to install unknown APKs from this app
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !context.packageManager.canRequestPackageInstalls()) {
            val settingsIntent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${context.packageName}"),
            ).apply {
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            }
            try {
                context.startActivity(settingsIntent)
            } catch (_: ActivityNotFoundException) {
                // Fall through with permission_required so UI can instruct the user
            }
            call.resolve(
                JSObject().apply {
                    put("status", "permission_required")
                    put("fileName", fileName)
                },
            )
            return
        }

        try {
            val uri = FileProvider.getUriForFile(
                context,
                "${context.packageName}.fileprovider",
                file,
            )

            val installIntent = Intent(Intent.ACTION_VIEW).apply {
                setDataAndType(uri, "application/vnd.android.package-archive")
                addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                clipData = ClipData.newRawUri(fileName, uri)
            }

            context.startActivity(installIntent)
            call.resolve(
                JSObject().apply {
                    put("status", "installer_launched")
                    put("fileName", fileName)
                    put("uri", uri.toString())
                },
            )
        } catch (error: ActivityNotFoundException) {
            call.reject("No package installer found on this device.", error)
        } catch (error: Exception) {
            call.reject(error.message ?: "Unable to launch the Android installer.", error)
        }
    }

    private fun sanitizeApkFileName(value: String): String {
        val cleaned = value
            .replace(Regex("[<>:\"/\\\\|?*\\u0000-\\u001F]"), "-")
            .replace(Regex("\\s+"), "-")
            .replace(Regex("-+"), "-")
            .trim('-')
        val base = if (cleaned.isBlank()) "daily-expenses-update.apk" else cleaned
        return if (base.lowercase().endsWith(".apk")) base else "$base.apk"
    }
}
