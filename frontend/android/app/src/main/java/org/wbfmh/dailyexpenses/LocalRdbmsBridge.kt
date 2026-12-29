package org.wbfmh.dailyexpenses

import android.content.ContentValues
import android.content.Context
import android.database.Cursor
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject

class LocalRdbmsBridge(context: Context) {

    private class LocalDbHelper(ctx: Context) : SQLiteOpenHelper(ctx, DB_NAME, null, DB_VERSION) {
        override fun onConfigure(db: SQLiteDatabase) {
            super.onConfigure(db)
            try {
                db.enableWriteAheadLogging()
            } catch (_: Throwable) {
            }
        }

        override fun onCreate(db: SQLiteDatabase) {
            createTables(db)
        }

        override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
            createTables(db)
        }

        private fun createTables(db: SQLiteDatabase) {
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS app_kv_store (
                    key TEXT PRIMARY KEY,
                    value TEXT NOT NULL,
                    updated_at INTEGER NOT NULL
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS categories (
                    id INTEGER PRIMARY KEY,
                    name TEXT NOT NULL,
                    show_in_inventory INTEGER DEFAULT 1,
                    updated_at INTEGER NOT NULL
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS items (
                    id INTEGER PRIMARY KEY,
                    category_id INTEGER NOT NULL,
                    name TEXT NOT NULL,
                    unit_id INTEGER,
                    show_in_inventory INTEGER DEFAULT 1,
                    latest_price_per_unit REAL,
                    latest_total_cost REAL,
                    latest_quantity REAL,
                    latest_unit_name TEXT,
                    updated_at INTEGER NOT NULL
                )
                """.trimIndent()
            )
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_items_category ON items(category_id)")
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS recipe_stock_out_snapshots (
                    recipe_key TEXT NOT NULL,
                    location_id TEXT NOT NULL DEFAULT '',
                    source TEXT NOT NULL,
                    snapshot_date TEXT,
                    items_json TEXT NOT NULL,
                    updated_at INTEGER NOT NULL,
                    PRIMARY KEY (recipe_key, location_id, source)
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS api_cache (
                    cache_key TEXT PRIMARY KEY,
                    data_json TEXT NOT NULL,
                    updated_at INTEGER NOT NULL
                )
                """.trimIndent()
            )
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS offline_jobs (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT,
                    id TEXT UNIQUE NOT NULL,
                    method TEXT NOT NULL,
                    path TEXT NOT NULL,
                    body_json TEXT,
                    resource_tag TEXT,
                    temp_id TEXT,
                    status TEXT DEFAULT 'pending',
                    error_message TEXT,
                    created_at INTEGER NOT NULL
                )
                """.trimIndent()
            )
        }
    }

    private val helper = LocalDbHelper(context.applicationContext)

    @JavascriptInterface
    fun isAvailable(): Boolean = true

    @JavascriptInterface
    fun getItem(key: String?): String? {
        if (key == null) return null
        return try {
            val db = helper.readableDatabase
            db.rawQuery("SELECT value FROM app_kv_store WHERE key = ? LIMIT 1", arrayOf(key)).use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        } catch (_: Throwable) {
            null
        }
    }

    @JavascriptInterface
    fun setItem(key: String?, value: String?): Boolean {
        if (key == null) return false
        return try {
            val db = helper.writableDatabase
            val cv = ContentValues().apply {
                put("key", key)
                put("value", value ?: "")
                put("updated_at", System.currentTimeMillis())
            }
            db.insertWithOnConflict("app_kv_store", null, cv, SQLiteDatabase.CONFLICT_REPLACE)
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun removeItem(key: String?): Boolean {
        if (key == null) return false
        return try {
            val db = helper.writableDatabase
            db.delete("app_kv_store", "key = ?", arrayOf(key))
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun clear(): Boolean {
        return try {
            val db = helper.writableDatabase
            db.delete("app_kv_store", null, null)
            true
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun length(): Int {
        return try {
            val db = helper.readableDatabase
            db.rawQuery("SELECT COUNT(*) FROM app_kv_store", null).use { c ->
                if (c.moveToFirst()) c.getInt(0) else 0
            }
        } catch (_: Throwable) {
            0
        }
    }

    @JavascriptInterface
    fun keyAt(index: Int): String? {
        if (index < 0) return null
        return try {
            val db = helper.readableDatabase
            db.rawQuery(
                "SELECT key FROM app_kv_store ORDER BY key ASC LIMIT 1 OFFSET ?",
                arrayOf(index.toString())
            ).use { c ->
                if (c.moveToFirst()) c.getString(0) else null
            }
        } catch (_: Throwable) {
            null
        }
    }

    @JavascriptInterface
    fun keysJson(): String {
        val arr = JSONArray()
        try {
            val db = helper.readableDatabase
            db.rawQuery("SELECT key FROM app_kv_store ORDER BY key ASC", null).use { c ->
                while (c.moveToNext()) {
                    arr.put(c.getString(0))
                }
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

    private fun parseStringArgs(paramsJson: String?): Array<String> {
        if (paramsJson.isNullOrBlank()) return emptyArray()
        val arr = JSONArray(paramsJson)
        return Array(arr.length()) { i ->
            if (arr.isNull(i)) "" else arr.get(i).toString()
        }
    }

    @JavascriptInterface
    fun runSql(sql: String?, paramsJson: String?): Boolean {
        if (sql.isNullOrBlank()) return false
        return try {
            val db = helper.writableDatabase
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
        val db = helper.writableDatabase
        return try {
            val arr = JSONArray(statementsJson)
            db.beginTransaction()
            try {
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
                db.setTransactionSuccessful()
                true
            } finally {
                db.endTransaction()
            }
        } catch (_: Throwable) {
            false
        }
    }

    @JavascriptInterface
    fun querySql(sql: String?, paramsJson: String?): String {
        val rows = JSONArray()
        if (sql.isNullOrBlank()) return rows.toString()
        try {
            val db = helper.readableDatabase
            val args = parseStringArgs(paramsJson)
            db.rawQuery(sql, if (args.isEmpty()) null else args).use { c ->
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

    fun close() {
        try {
            helper.close()
        } catch (_: Throwable) {
        }
    }

    companion object {
        private const val DB_NAME = "daily_expenses_local.db"
        private const val DB_VERSION = 1
    }
}
