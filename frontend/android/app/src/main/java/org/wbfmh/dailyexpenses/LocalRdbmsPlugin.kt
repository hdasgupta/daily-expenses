package org.wbfmh.dailyexpenses

import android.database.Cursor
import androidx.sqlite.db.SimpleSQLiteQuery
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONArray
import org.json.JSONObject
import org.wbfmh.dailyexpenses.db.ApiCacheEntity
import org.wbfmh.dailyexpenses.db.AppKvEntity
import org.wbfmh.dailyexpenses.db.AppLocalDatabase
import org.wbfmh.dailyexpenses.db.DeltaRecordEntity
import org.wbfmh.dailyexpenses.db.OfflineJobRecordEntity

@CapacitorPlugin(name = "LocalRdbms")
class LocalRdbmsPlugin : Plugin() {

    private val database: AppLocalDatabase by lazy {
        AppLocalDatabase.getInstance(context.applicationContext)
    }

    private fun parseBindArgs(paramsJson: String?): Array<Any?> {
        if (paramsJson.isNullOrBlank()) return emptyArray()
        val arr = JSONArray(paramsJson)
        return Array(arr.length()) { i ->
            if (arr.isNull(i)) null else arr.get(i)
        }
    }

    // --- Key-Value Store (app_kv_store) ---

    @PluginMethod
    fun kvGet(call: PluginCall) {
        val key = call.getString("key")
        if (key == null) {
            call.resolve(JSObject().put("value", JSObject.NULL))
            return
        }
        AppLocalDatabase.ioExecutor.execute {
            try {
                val value = database.localRdbmsDao().getKvValue(key)
                call.resolve(JSObject().put("value", value ?: JSObject.NULL))
            } catch (err: Throwable) {
                call.reject(err.message ?: "kvGet failed")
            }
        }
    }

    @PluginMethod
    fun kvSet(call: PluginCall) {
        val key = call.getString("key")
        val value = call.getString("value") ?: ""
        if (key == null) {
            call.resolve(JSObject().put("ok", false))
            return
        }
        AppLocalDatabase.ioExecutor.execute {
            try {
                database.localRdbmsDao().putKv(
                    AppKvEntity(key = key, value = value, updatedAt = System.currentTimeMillis()),
                )
                call.resolve(JSObject().put("ok", true))
            } catch (err: Throwable) {
                call.reject(err.message ?: "kvSet failed")
            }
        }
    }

    @PluginMethod
    fun kvRemove(call: PluginCall) {
        val key = call.getString("key")
        if (key == null) {
            call.resolve(JSObject().put("ok", false))
            return
        }
        AppLocalDatabase.ioExecutor.execute {
            try {
                database.localRdbmsDao().deleteKv(key)
                call.resolve(JSObject().put("ok", true))
            } catch (err: Throwable) {
                call.reject(err.message ?: "kvRemove failed")
            }
        }
    }

    @PluginMethod
    fun kvClear(call: PluginCall) {
        AppLocalDatabase.ioExecutor.execute {
            try {
                database.localRdbmsDao().clearKv()
                call.resolve(JSObject().put("ok", true))
            } catch (err: Throwable) {
                call.reject(err.message ?: "kvClear failed")
            }
        }
    }

    // --- API Offline Cache (api_cache) ---

    @PluginMethod
    fun cacheGet(call: PluginCall) {
        val cacheKey = call.getString("cacheKey")
        if (cacheKey.isNullOrEmpty()) {
            call.resolve(JSObject().put("found", false))
            return
        }
        AppLocalDatabase.ioExecutor.execute {
            try {
                val entry = database.localRdbmsDao().getCacheEntry(cacheKey)
                if (entry == null) {
                    call.resolve(JSObject().put("found", false))
                } else {
                    call.resolve(
                        JSObject().apply {
                            put("found", true)
                            put("key", entry.cacheKey)
                            put("dataJson", entry.dataJson)
                            put("updatedAt", entry.updatedAt)
                        },
                    )
                }
            } catch (err: Throwable) {
                call.reject(err.message ?: "cacheGet failed")
            }
        }
    }

    @PluginMethod
    fun cacheSet(call: PluginCall) {
        val cacheKey = call.getString("cacheKey")
        val dataJson = call.getString("dataJson")
        val updatedAt = call.getLong("updatedAt") ?: System.currentTimeMillis()
        if (cacheKey.isNullOrEmpty() || dataJson == null) {
            call.resolve(JSObject().put("ok", false))
            return
        }
        AppLocalDatabase.ioExecutor.execute {
            try {
                database.localRdbmsDao().putCacheEntry(
                    ApiCacheEntity(
                        cacheKey = cacheKey,
                        dataJson = dataJson,
                        updatedAt = if (updatedAt > 0L) updatedAt else System.currentTimeMillis(),
                    ),
                )
                call.resolve(JSObject().put("ok", true))
            } catch (err: Throwable) {
                call.reject(err.message ?: "cacheSet failed")
            }
        }
    }

    @PluginMethod
    fun cacheDeleteBySubstring(call: PluginCall) {
        val needle = call.getString("needle")
        if (needle.isNullOrEmpty()) {
            call.resolve(JSObject().put("deleted", 0))
            return
        }
        AppLocalDatabase.ioExecutor.execute {
            try {
                val deleted = database.localRdbmsDao().deleteCacheByPattern("%" + needle.lowercase() + "%")
                call.resolve(JSObject().put("deleted", deleted))
            } catch (err: Throwable) {
                call.reject(err.message ?: "cacheDeleteBySubstring failed")
            }
        }
    }

    @PluginMethod
    fun cacheClear(call: PluginCall) {
        AppLocalDatabase.ioExecutor.execute {
            try {
                database.localRdbmsDao().clearCache()
                call.resolve(JSObject().put("ok", true))
            } catch (err: Throwable) {
                call.reject(err.message ?: "cacheClear failed")
            }
        }
    }

    // --- Offline Mutation Job Queue (offline_job_records) ---

    @PluginMethod
    fun jobListJson(call: PluginCall) {
        AppLocalDatabase.ioExecutor.execute {
            try {
                val arr = JSONArray()
                for (json in database.localRdbmsDao().listJobJsons()) {
                    arr.put(json)
                }
                call.resolve(JSObject().put("json", arr.toString()))
            } catch (err: Throwable) {
                call.reject(err.message ?: "jobListJson failed")
            }
        }
    }

    @PluginMethod
    fun jobPut(call: PluginCall) {
        val id = call.getString("id")
        val createdAt = call.getLong("createdAt") ?: System.currentTimeMillis()
        val status = call.getString("status") ?: "pending"
        val jobJson = call.getString("jobJson")
        if (id.isNullOrEmpty() || jobJson == null) {
            call.resolve(JSObject().put("ok", false))
            return
        }
        AppLocalDatabase.ioExecutor.execute {
            try {
                database.localRdbmsDao().putJobRecord(
                    OfflineJobRecordEntity(
                        id = id,
                        createdAt = if (createdAt > 0L) createdAt else System.currentTimeMillis(),
                        status = status,
                        jobJson = jobJson,
                    ),
                )
                call.resolve(JSObject().put("ok", true))
            } catch (err: Throwable) {
                call.reject(err.message ?: "jobPut failed")
            }
        }
    }

    @PluginMethod
    fun jobDelete(call: PluginCall) {
        val id = call.getString("id")
        if (id.isNullOrEmpty()) {
            call.resolve(JSObject().put("ok", false))
            return
        }
        AppLocalDatabase.ioExecutor.execute {
            try {
                database.localRdbmsDao().deleteJobRecord(id)
                call.resolve(JSObject().put("ok", true))
            } catch (err: Throwable) {
                call.reject(err.message ?: "jobDelete failed")
            }
        }
    }

    // --- Relational SQL Helpers ---

    @PluginMethod
    fun runSql(call: PluginCall) {
        val sql = call.getString("sql")
        val paramsJson = call.getString("paramsJson")
        if (sql.isNullOrBlank()) {
            call.resolve(JSObject().put("ok", false))
            return
        }
        AppLocalDatabase.ioExecutor.execute {
            try {
                val db = database.openHelper.writableDatabase
                val args = parseBindArgs(paramsJson)
                if (args.isEmpty()) {
                    db.execSQL(sql)
                } else {
                    db.execSQL(sql, args)
                }
                call.resolve(JSObject().put("ok", true))
            } catch (err: Throwable) {
                call.reject(err.message ?: "runSql failed")
            }
        }
    }

    @PluginMethod
    fun executeBatch(call: PluginCall) {
        val statementsJson = call.getString("statementsJson")
        if (statementsJson.isNullOrBlank()) {
            call.resolve(JSObject().put("ok", true))
            return
        }
        AppLocalDatabase.ioExecutor.execute {
            try {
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
                call.resolve(JSObject().put("ok", true))
            } catch (err: Throwable) {
                call.reject(err.message ?: "executeBatch failed")
            }
        }
    }

    @PluginMethod
    fun querySql(call: PluginCall) {
        val sql = call.getString("sql")
        val paramsJson = call.getString("paramsJson")
        if (sql.isNullOrBlank()) {
            call.resolve(JSObject().put("rowsJson", "[]"))
            return
        }
        AppLocalDatabase.ioExecutor.execute {
            try {
                val rows = JSONArray()
                val args = parseBindArgs(paramsJson)
                val query =
                    if (args.isEmpty()) SimpleSQLiteQuery(sql) else SimpleSQLiteQuery(sql, args)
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
                call.resolve(JSObject().put("rowsJson", rows.toString()))
            } catch (err: Throwable) {
                call.reject(err.message ?: "querySql failed")
            }
        }
    }

    @PluginMethod
    fun getStorageStats(call: PluginCall) {
        AppLocalDatabase.ioExecutor.execute {
            try {
                val dao = database.localRdbmsDao()
                call.resolve(
                    JSObject().apply {
                        put("app_kv_store", dao.countKv().toLong())
                        put("api_cache", dao.countCache())
                        put("offline_job_records", dao.countJobRecords())
                        put("categories", dao.countCategories())
                        put("items", dao.countItems())
                        put("recipe_stock_out_snapshots", dao.countSnapshots())
                        put("delta_sync_records", dao.countDeltaRecords())
                    },
                )
            } catch (err: Throwable) {
                call.reject(err.message ?: "getStorageStats failed")
            }
        }
    }

    // --- Delta Sync Atomic Upsert + Tombstone Purge (delta_sync_records) ---

    @PluginMethod
    fun applyDeltaBatch(call: PluginCall) {
        val cursor = call.getString("cursor")
        val tablesJson = call.getString("tablesJson")
        if (tablesJson.isNullOrBlank()) {
            call.resolve(
                JSObject().apply {
                    put("ok", true)
                    put("upserted", 0)
                    put("deleted", 0)
                    put("cursor", cursor ?: JSONObject.NULL)
                },
            )
            return
        }
        AppLocalDatabase.ioExecutor.execute {
            try {
                val tablesObj = JSONObject(tablesJson)
                val dao = database.localRdbmsDao()
                val nowMs = System.currentTimeMillis()
                var totalUpserted = 0
                var totalDeleted = 0

                database.runInTransaction {
                    val keys = tablesObj.keys()
                    while (keys.hasNext()) {
                        val tableName = keys.next()
                        val spec = tablesObj.optJSONObject(tableName) ?: continue

                        val upsertsArr = spec.optJSONArray("upserts")
                        if (upsertsArr != null && upsertsArr.length() > 0) {
                            val batch = ArrayList<DeltaRecordEntity>(upsertsArr.length())
                            for (i in 0 until upsertsArr.length()) {
                                val rowObj = upsertsArr.optJSONObject(i) ?: continue
                                val recId = rowObj.optString("id", "").trim()
                                if (recId.isEmpty()) continue
                                batch.add(
                                    DeltaRecordEntity(
                                        tableName = tableName,
                                        recordId = recId,
                                        dataJson = rowObj.toString(),
                                        updatedAt = nowMs,
                                    ),
                                )
                            }
                            if (batch.isNotEmpty()) {
                                dao.upsertDeltaRecords(batch)
                                totalUpserted += batch.size
                            }
                        }

                        val tombArr = spec.optJSONArray("tombstones")
                        if (tombArr != null && tombArr.length() > 0) {
                            val ids = ArrayList<String>(tombArr.length())
                            for (i in 0 until tombArr.length()) {
                                val rawId = tombArr.optString(i, "").trim()
                                if (rawId.isNotEmpty()) ids.add(rawId)
                            }
                            // Chunk tombstones to stay well below SQLite 999 bind-arg limit
                            var offset = 0
                            while (offset < ids.size) {
                                val end = minOf(offset + 400, ids.size)
                                totalDeleted += dao.deleteDeltaRecords(tableName, ids.subList(offset, end))
                                offset = end
                            }
                        }
                    }

                    if (!cursor.isNullOrBlank()) {
                        dao.putKv(
                            AppKvEntity(
                                key = "sync:delta_cursor",
                                value = cursor,
                                updatedAt = nowMs,
                            ),
                        )
                    }
                }

                call.resolve(
                    JSObject().apply {
                        put("ok", true)
                        put("upserted", totalUpserted)
                        put("deleted", totalDeleted)
                        put("cursor", cursor ?: JSONObject.NULL)
                    },
                )
            } catch (err: Throwable) {
                call.reject(err.message ?: "applyDeltaBatch failed")
            }
        }
    }
}
