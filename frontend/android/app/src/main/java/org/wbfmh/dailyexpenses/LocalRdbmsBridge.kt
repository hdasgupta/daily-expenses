package org.wbfmh.dailyexpenses

import android.content.Context
import android.database.Cursor
import android.util.Log
import android.webkit.JavascriptInterface
import androidx.sqlite.db.SimpleSQLiteQuery
import org.json.JSONArray
import org.json.JSONObject
import org.wbfmh.dailyexpenses.db.ApiCacheEntity
import org.wbfmh.dailyexpenses.db.AppKvEntity
import org.wbfmh.dailyexpenses.db.AppLocalDatabase
import org.wbfmh.dailyexpenses.db.OfflineJobRecordEntity
import java.util.concurrent.Callable
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class LocalRdbmsBridge(context: Context) {

    private val appContext = context.applicationContext
    private val database: AppLocalDatabase = AppLocalDatabase.getInstance(appContext)
    private val dao = database.localRdbmsDao()
    private val backupPrefs = appContext.getSharedPreferences(KV_BACKUP_PREFS, Context.MODE_PRIVATE)
    private val kvCache = ConcurrentHashMap<String, String>()
    private val preloadLatch = CountDownLatch(1)

    init {
        // 1. Hydrate immediately from SharedPreferences backup so auth tokens are
        //    available synchronously on cold start before Room finishes opening/migrating.
        try {
            for ((k, v) in backupPrefs.all) {
                if (k != null && v is String) {
                    kvCache[k] = v
                }
            }
        } catch (t: Throwable) {
            Log.w(TAG, "Failed to read KV backup prefs", t)
        }

        // 2. Load Room app_kv_store asynchronously and reconcile with backup prefs.
        AppLocalDatabase.ioExecutor.execute {
            try {
                val roomEntries = dao.getAllKvEntries()
                val editor = backupPrefs.edit()
                var prefsDirty = false
                val roomKeys = HashSet<String>(roomEntries.size)
                for (entry in roomEntries) {
                    roomKeys.add(entry.key)
                    // Keep any value already written during this session; otherwise load from Room.
                    if (!kvCache.containsKey(entry.key)) {
                        kvCache[entry.key] = entry.value
                        editor.putString(entry.key, entry.value)
                        prefsDirty = true
                    }
                }
                // Backfill any backup-only keys (e.g. written right before a process kill) into Room.
                val now = System.currentTimeMillis()
                for ((k, v) in kvCache) {
                    if (!roomKeys.contains(k)) {
                        try {
                            dao.putKv(AppKvEntity(key = k, value = v, updatedAt = now))
                        } catch (_: Throwable) {
                        }
                    }
                }
                if (prefsDirty) {
                    editor.apply()
                }
            } catch (t: Throwable) {
                Log.e(TAG, "Failed to preload app_kv_store from Room", t)
            } finally {
                preloadLatch.countDown()
            }
        }
    }

    private fun awaitPreload() {
        if (preloadLatch.count > 0L) {
            try {
                preloadLatch.await(6000L, TimeUnit.MILLISECONDS)
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
            }
        }
    }

    private fun <T> runOnIo(defaultValue: T, block: () -> T): T {
        return try {
            AppLocalDatabase.ioExecutor.submit(Callable { block() }).get()
        } catch (_: Throwable) {
            defaultValue
        }
    }

    @JavascriptInterface
    fun isAvailable(): Boolean = true

    @JavascriptInterface
    fun getItem(key: String?): String? {
        if (key == null) return null
        // Fast path: return immediately if already hydrated from backup prefs or session writes.
        kvCache[key]?.let { return it }
        awaitPreload()
        kvCache[key]?.let { return it }
        // Final fallback if preload timed out before Room finished opening.
        if (preloadLatch.count > 0L) {
            val fromRoom = runOnIo<String?>(null) { dao.getKvValue(key) }
            if (fromRoom != null) {
                kvCache[key] = fromRoom
                backupPrefs.edit().putString(key, fromRoom).apply()
                return fromRoom
            }
        }
        return null
    }

    @JavascriptInterface
    fun setItem(key: String?, value: String?): Boolean {
        if (key == null) return false
        val safeVal = value ?: ""
        kvCache[key] = safeVal
        try {
            backupPrefs.edit().putString(key, safeVal).apply()
        } catch (_: Throwable) {
        }
        val ts = System.currentTimeMillis()
        AppLocalDatabase.ioExecutor.execute {
            try {
                dao.putKv(AppKvEntity(key = key, value = safeVal, updatedAt = ts))
            } catch (t: Throwable) {
                Log.e(TAG, "Failed to persist KV key=$key to Room", t)
            }
        }
        return true
    }

    @JavascriptInterface
    fun removeItem(key: String?): Boolean {
        if (key == null) return false
        kvCache.remove(key)
        try {
            backupPrefs.edit().remove(key).apply()
        } catch (_: Throwable) {
        }
        AppLocalDatabase.ioExecutor.execute {
            try {
                dao.deleteKv(key)
            } catch (t: Throwable) {
                Log.e(TAG, "Failed to remove KV key=$key from Room", t)
            }
        }
        return true
    }

    @JavascriptInterface
    fun clear(): Boolean {
        kvCache.clear()
        try {
            backupPrefs.edit().clear().apply()
        } catch (_: Throwable) {
        }
        AppLocalDatabase.ioExecutor.execute {
            try {
                dao.clearKv()
            } catch (t: Throwable) {
                Log.e(TAG, "Failed to clear app_kv_store in Room", t)
            }
        }
        return true
    }

    @JavascriptInterface
    fun length(): Int {
        awaitPreload()
        return kvCache.size
    }

    @JavascriptInterface
    fun keyAt(index: Int): String? {
        if (index < 0) return null
        awaitPreload()
        val sorted = kvCache.keys.sorted()
        return if (index < sorted.size) sorted[index] else null
    }

    @JavascriptInterface
    fun keysJson(): String {
        awaitPreload()
        val arr = JSONArray()
        for (k in kvCache.keys.sorted()) {
            arr.put(k)
        }
        return arr.toString()
    }

    private fun parseBindArgs(paramsJson: String?): Array<Any?> {
        if (paramsJson.isNullOrBlank()) return emptyArray()
        val arr = JSONArray(paramsJson)
        return Array(arr.length()) { i ->
            if (arr.isNull(i)) null else arr.get(i)
        }
    }

    // Legacy fallback methods — always execute on AppLocalDatabase.ioExecutor (never main thread)

    @JavascriptInterface
    fun runSql(sql: String?, paramsJson: String?): Boolean {
        if (sql.isNullOrBlank()) return false
        return runOnIo(false) {
            val db = database.openHelper.writableDatabase
            val args = parseBindArgs(paramsJson)
            if (args.isEmpty()) db.execSQL(sql) else db.execSQL(sql, args)
            true
        }
    }

    @JavascriptInterface
    fun executeBatch(statementsJson: String?): Boolean {
        if (statementsJson.isNullOrBlank()) return true
        return runOnIo(false) {
            val arr = JSONArray(statementsJson)
            val db = database.openHelper.writableDatabase
            database.runInTransaction {
                for (i in 0 until arr.length()) {
                    val obj = arr.getJSONObject(i)
                    val stmt = obj.optString("statement", "")
                    if (stmt.isBlank()) continue
                    val vals = obj.optJSONArray("values")
                    if (vals == null || vals.length() == 0) {
                        db.execSQL(stmt)
                    } else {
                        val args = Array<Any?>(vals.length()) { idx ->
                            if (vals.isNull(idx)) null else vals.get(idx)
                        }
                        db.execSQL(stmt, args)
                    }
                }
            }
            true
        }
    }

    @JavascriptInterface
    fun querySql(sql: String?, paramsJson: String?): String {
        if (sql.isNullOrBlank()) return "[]"
        return runOnIo("[]") {
            val rows = JSONArray()
            val args = parseBindArgs(paramsJson)
            val query = if (args.isEmpty()) SimpleSQLiteQuery(sql) else SimpleSQLiteQuery(sql, args)
            database.query(query).use { c ->
                val cols = c.columnNames
                while (c.moveToNext()) {
                    val row = JSONObject()
                    for (i in cols.indices) {
                        when (c.getType(i)) {
                            Cursor.FIELD_TYPE_NULL -> row.put(cols[i], JSONObject.NULL)
                            Cursor.FIELD_TYPE_INTEGER -> row.put(cols[i], c.getLong(i))
                            Cursor.FIELD_TYPE_FLOAT -> row.put(cols[i], c.getDouble(i))
                            Cursor.FIELD_TYPE_STRING -> row.put(cols[i], c.getString(i))
                            else -> row.put(cols[i], c.getString(i))
                        }
                    }
                    rows.put(row)
                }
            }
            rows.toString()
        }
    }

    @JavascriptInterface
    fun cacheGet(cacheKey: String?): String? {
        if (cacheKey.isNullOrEmpty()) return null
        return runOnIo(null) {
            val entry = dao.getCacheEntry(cacheKey) ?: return@runOnIo null
            JSONObject().apply {
                put("key", entry.cacheKey)
                put("dataJson", entry.dataJson)
                put("updatedAt", entry.updatedAt)
            }.toString()
        }
    }

    @JavascriptInterface
    fun cacheSet(cacheKey: String?, dataJson: String?, updatedAt: Long): Boolean {
        if (cacheKey.isNullOrEmpty() || dataJson == null) return false
        val ts = if (updatedAt > 0L) updatedAt else System.currentTimeMillis()
        AppLocalDatabase.ioExecutor.execute {
            try {
                dao.putCacheEntry(ApiCacheEntity(cacheKey = cacheKey, dataJson = dataJson, updatedAt = ts))
            } catch (_: Throwable) {
            }
        }
        return true
    }

    @JavascriptInterface
    fun cacheDeleteBySubstring(needle: String?): Int {
        if (needle.isNullOrEmpty()) return 0
        return runOnIo(0) {
            dao.deleteCacheByPattern("%" + needle.lowercase() + "%")
        }
    }

    @JavascriptInterface
    fun cacheClear(): Boolean {
        AppLocalDatabase.ioExecutor.execute {
            try {
                dao.clearCache()
            } catch (_: Throwable) {
            }
        }
        return true
    }

    @JavascriptInterface
    fun jobListJson(): String {
        return runOnIo("[]") {
            val arr = JSONArray()
            for (json in dao.listJobJsons()) {
                arr.put(json)
            }
            arr.toString()
        }
    }

    @JavascriptInterface
    fun jobPut(id: String?, createdAt: Long, status: String?, jobJson: String?): Boolean {
        if (id.isNullOrEmpty() || jobJson == null) return false
        val ts = if (createdAt > 0L) createdAt else System.currentTimeMillis()
        val safeStatus = status ?: "pending"
        AppLocalDatabase.ioExecutor.execute {
            try {
                dao.putJobRecord(
                    OfflineJobRecordEntity(id = id, createdAt = ts, status = safeStatus, jobJson = jobJson),
                )
            } catch (_: Throwable) {
            }
        }
        return true
    }

    @JavascriptInterface
    fun jobDelete(id: String?): Boolean {
        if (id.isNullOrEmpty()) return false
        AppLocalDatabase.ioExecutor.execute {
            try {
                dao.deleteJobRecord(id)
            } catch (_: Throwable) {
            }
        }
        return true
    }

    @JavascriptInterface
    fun getStorageStatsJson(): String {
        return runOnIo("{}") {
            JSONObject().apply {
                put("app_kv_store", dao.countKv().toLong())
                put("api_cache", dao.countCache())
                put("offline_job_records", dao.countJobRecords())
                put("categories", dao.countCategories())
                put("items", dao.countItems())
                put("recipe_stock_out_snapshots", dao.countSnapshots())
            }.toString()
        }
    }

    fun close() {
        // AppLocalDatabase is a process-wide Room singleton; keep it open across Activity recreations.
    }

    companion object {
        private const val TAG = "LocalRdbmsBridge"
        private const val KV_BACKUP_PREFS = "daily_expenses_kv_backup"
    }
}
