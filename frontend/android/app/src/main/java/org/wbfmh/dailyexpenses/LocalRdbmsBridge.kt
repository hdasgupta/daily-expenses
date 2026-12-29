package org.wbfmh.dailyexpenses

import android.content.Context
import android.database.Cursor
import android.webkit.JavascriptInterface
import androidx.sqlite.db.SimpleSQLiteQuery
import org.json.JSONArray
import org.json.JSONObject
import org.wbfmh.dailyexpenses.db.ApiCacheEntity
import org.wbfmh.dailyexpenses.db.AppKvEntity
import org.wbfmh.dailyexpenses.db.AppLocalDatabase
import org.wbfmh.dailyexpenses.db.OfflineJobRecordEntity

class LocalRdbmsBridge(context: Context) {

    private val database: AppLocalDatabase = AppLocalDatabase.getInstance(context.applicationContext)
    private val dao = database.localRdbmsDao()

    @JavascriptInterface
    fun isAvailable(): Boolean = true

    @JavascriptInterface
    fun getItem(key: String?): String? {
        if (key == null) return null
        return try {
            dao.getKvValue(key)
        } catch (_: Throwable) {
            null
        }
    }

    @JavascriptInterface
    fun setItem(key: String?, value: String?): Boolean {
        if (key == null) return false
        return try {
            dao.putKv(
                AppKvEntity(
                    key = key,
                    value = value ?: "",
                    updatedAt = System.currentTimeMillis(),
                ),
            )
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun removeItem(key: String?): Boolean {
        if (key == null) return false
        return try {
            dao.deleteKv(key)
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun clear(): Boolean {
        return try {
            dao.clearKv()
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun length(): Int {
        return try {
            dao.countKv()
        } catch (_: Throwable) {
            0
        }
    }

    @JavascriptInterface
    fun keyAt(index: Int): String? {
        if (index < 0) return null
        return try {
            dao.getKvKeyAt(index)
        } catch (_: Throwable) {
            null
        }
    }

    @JavascriptInterface
    fun keysJson(): String {
        val arr = JSONArray()
        try {
            for (k in dao.getAllKvKeys()) {
                arr.put(k)
            }
        } catch (_: Throwable) {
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

    @JavascriptInterface
    fun runSql(sql: String?, paramsJson: String?): Boolean {
        if (sql.isNullOrBlank()) return false
        return try {
            val db = database.openHelper.writableDatabase
            val args = parseBindArgs(paramsJson)
            if (args.isEmpty()) {
                db.execSQL(sql)
            } else {
                db.execSQL(sql, args)
            }
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun executeBatch(statementsJson: String?): Boolean {
        if (statementsJson.isNullOrBlank()) return true
        return try {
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
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun querySql(sql: String?, paramsJson: String?): String {
        val rows = JSONArray()
        if (sql.isNullOrBlank()) return rows.toString()
        try {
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
        } catch (_: Throwable) {
        }
        return rows.toString()
    }

    // --- Dedicated API Offline Cache (api_cache table) ---

    @JavascriptInterface
    fun cacheGet(cacheKey: String?): String? {
        if (cacheKey.isNullOrEmpty()) return null
        return try {
            val entry = dao.getCacheEntry(cacheKey) ?: return null
            JSONObject().apply {
                put("key", entry.cacheKey)
                put("dataJson", entry.dataJson)
                put("updatedAt", entry.updatedAt)
            }.toString()
        } catch (_: Throwable) {
            null
        }
    }

    @JavascriptInterface
    fun cacheSet(cacheKey: String?, dataJson: String?, updatedAt: Long): Boolean {
        if (cacheKey.isNullOrEmpty() || dataJson == null) return false
        return try {
            dao.putCacheEntry(
                ApiCacheEntity(
                    cacheKey = cacheKey,
                    dataJson = dataJson,
                    updatedAt = if (updatedAt > 0L) updatedAt else System.currentTimeMillis(),
                ),
            )
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun cacheDeleteBySubstring(needle: String?): Int {
        if (needle.isNullOrEmpty()) return 0
        return try {
            dao.deleteCacheByPattern("%" + needle.lowercase() + "%")
        } catch (_: Throwable) {
            0
        }
    }

    @JavascriptInterface
    fun cacheClear(): Boolean {
        return try {
            dao.clearCache()
            true
        } catch (_: Throwable) {
            false
        }
    }

    // --- Dedicated Offline Mutation Job Queue (offline_job_records table) ---

    @JavascriptInterface
    fun jobListJson(): String {
        val arr = JSONArray()
        try {
            for (json in dao.listJobJsons()) {
                arr.put(json)
            }
        } catch (_: Throwable) {
        }
        return arr.toString()
    }

    @JavascriptInterface
    fun jobPut(id: String?, createdAt: Long, status: String?, jobJson: String?): Boolean {
        if (id.isNullOrEmpty() || jobJson == null) return false
        return try {
            dao.putJobRecord(
                OfflineJobRecordEntity(
                    id = id,
                    createdAt = if (createdAt > 0L) createdAt else System.currentTimeMillis(),
                    status = status ?: "pending",
                    jobJson = jobJson,
                ),
            )
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun jobDelete(id: String?): Boolean {
        if (id.isNullOrEmpty()) return false
        return try {
            dao.deleteJobRecord(id)
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun getStorageStatsJson(): String {
        val obj = JSONObject()
        try {
            obj.put("app_kv_store", dao.countKv().toLong())
            obj.put("api_cache", dao.countCache())
            obj.put("offline_job_records", dao.countJobRecords())
            obj.put("categories", dao.countCategories())
            obj.put("items", dao.countItems())
            obj.put("recipe_stock_out_snapshots", dao.countSnapshots())
        } catch (_: Throwable) {
        }
        return obj.toString()
    }

    fun close() {
        // AppLocalDatabase is a process-wide Room singleton; keep it open across Activity recreations.
    }
}
