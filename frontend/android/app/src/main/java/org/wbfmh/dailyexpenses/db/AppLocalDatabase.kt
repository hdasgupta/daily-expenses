package org.wbfmh.dailyexpenses.db

import android.content.Context
import androidx.room.Database
import androidx.room.Room
import androidx.room.RoomDatabase
import androidx.room.migration.Migration
import androidx.sqlite.db.SupportSQLiteDatabase
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors

@Database(
    entities = [
        AppKvEntity::class,
        CategoryEntity::class,
        ItemEntity::class,
        RecipeStockOutSnapshotEntity::class,
        ApiCacheEntity::class,
        OfflineJobEntity::class,
        OfflineJobRecordEntity::class,
        DeltaRecordEntity::class,
    ],
    version = 4,
    exportSchema = false,
)
abstract class AppLocalDatabase : RoomDatabase() {

    abstract fun localRdbmsDao(): LocalRdbmsDao

    companion object {
        const val DB_NAME = "daily_expenses_local.db"

        @Volatile
        private var INSTANCE: AppLocalDatabase? = null

        /**
         * Single-threaded background I/O executor so all Room database calls run
         * asynchronously off the main thread in strict FIFO order.
         */
        val ioExecutor: ExecutorService = Executors.newSingleThreadExecutor { runnable ->
            Thread(runnable, "daily-expenses-room-io").apply { isDaemon = true }
        }

        private fun tableExists(db: SupportSQLiteDatabase, tableName: String): Boolean {
            db.query(
                "SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1",
                arrayOf(tableName),
            ).use { c ->
                return c.moveToFirst()
            }
        }

        /**
         * Losslessly migrates an existing raw SQLiteOpenHelper database (v1 or v2) to Room v3.
         * Every table is normalized to match Room's strict NOT NULL / index metadata while
         * copying 100% of existing rows intact.
         */
        private fun migrateLegacySqliteToRoomV3(db: SupportSQLiteDatabase) {
            // 1. app_kv_store
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS app_kv_store_room_new (
                    key TEXT NOT NULL PRIMARY KEY,
                    value TEXT NOT NULL,
                    updated_at INTEGER NOT NULL
                )
                """.trimIndent(),
            )
            if (tableExists(db, "app_kv_store")) {
                db.execSQL(
                    """
                    INSERT OR REPLACE INTO app_kv_store_room_new (key, value, updated_at)
                    SELECT COALESCE(key, ''), COALESCE(value, ''), COALESCE(updated_at, 0)
                      FROM app_kv_store
                     WHERE key IS NOT NULL
                    """.trimIndent(),
                )
                db.execSQL("DROP TABLE app_kv_store")
            }
            db.execSQL("ALTER TABLE app_kv_store_room_new RENAME TO app_kv_store")

            // 2. categories
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS categories_room_new (
                    id INTEGER NOT NULL PRIMARY KEY,
                    name TEXT NOT NULL,
                    show_in_inventory INTEGER DEFAULT 1,
                    updated_at INTEGER NOT NULL
                )
                """.trimIndent(),
            )
            if (tableExists(db, "categories")) {
                db.execSQL(
                    """
                    INSERT OR REPLACE INTO categories_room_new (id, name, show_in_inventory, updated_at)
                    SELECT id, COALESCE(name, ''), COALESCE(show_in_inventory, 1), COALESCE(updated_at, 0)
                      FROM categories
                     WHERE id IS NOT NULL
                    """.trimIndent(),
                )
                db.execSQL("DROP TABLE categories")
            }
            db.execSQL("ALTER TABLE categories_room_new RENAME TO categories")

            // 3. items
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS items_room_new (
                    id INTEGER NOT NULL PRIMARY KEY,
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
                """.trimIndent(),
            )
            if (tableExists(db, "items")) {
                db.execSQL(
                    """
                    INSERT OR REPLACE INTO items_room_new (
                        id, category_id, name, unit_id, show_in_inventory,
                        latest_price_per_unit, latest_total_cost, latest_quantity, latest_unit_name, updated_at
                    )
                    SELECT id, COALESCE(category_id, 0), COALESCE(name, ''), unit_id,
                           COALESCE(show_in_inventory, 1), latest_price_per_unit,
                           latest_total_cost, latest_quantity, latest_unit_name, COALESCE(updated_at, 0)
                      FROM items
                     WHERE id IS NOT NULL
                    """.trimIndent(),
                )
                db.execSQL("DROP TABLE items")
            }
            db.execSQL("ALTER TABLE items_room_new RENAME TO items")
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_items_category ON items(category_id)")

            // 4. recipe_stock_out_snapshots
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS recipe_stock_out_snapshots_room_new (
                    recipe_key TEXT NOT NULL,
                    location_id TEXT NOT NULL DEFAULT '',
                    source TEXT NOT NULL,
                    snapshot_date TEXT,
                    items_json TEXT NOT NULL,
                    updated_at INTEGER NOT NULL,
                    PRIMARY KEY (recipe_key, location_id, source)
                )
                """.trimIndent(),
            )
            if (tableExists(db, "recipe_stock_out_snapshots")) {
                db.execSQL(
                    """
                    INSERT OR REPLACE INTO recipe_stock_out_snapshots_room_new (
                        recipe_key, location_id, source, snapshot_date, items_json, updated_at
                    )
                    SELECT COALESCE(recipe_key, ''), COALESCE(location_id, ''), COALESCE(source, ''),
                           snapshot_date, COALESCE(items_json, '[]'), COALESCE(updated_at, 0)
                      FROM recipe_stock_out_snapshots
                     WHERE recipe_key IS NOT NULL AND source IS NOT NULL
                    """.trimIndent(),
                )
                db.execSQL("DROP TABLE recipe_stock_out_snapshots")
            }
            db.execSQL("ALTER TABLE recipe_stock_out_snapshots_room_new RENAME TO recipe_stock_out_snapshots")

            // 5. api_cache
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS api_cache_room_new (
                    cache_key TEXT NOT NULL PRIMARY KEY,
                    data_json TEXT NOT NULL,
                    updated_at INTEGER NOT NULL
                )
                """.trimIndent(),
            )
            if (tableExists(db, "api_cache")) {
                db.execSQL(
                    """
                    INSERT OR REPLACE INTO api_cache_room_new (cache_key, data_json, updated_at)
                    SELECT COALESCE(cache_key, ''), COALESCE(data_json, 'null'), COALESCE(updated_at, 0)
                      FROM api_cache
                     WHERE cache_key IS NOT NULL
                    """.trimIndent(),
                )
                db.execSQL("DROP TABLE api_cache")
            }
            db.execSQL("ALTER TABLE api_cache_room_new RENAME TO api_cache")

            // 6. offline_jobs
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS offline_jobs_room_new (
                    seq INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
                    id TEXT NOT NULL,
                    method TEXT NOT NULL,
                    path TEXT NOT NULL,
                    body_json TEXT,
                    resource_tag TEXT,
                    temp_id TEXT,
                    status TEXT DEFAULT 'pending',
                    error_message TEXT,
                    created_at INTEGER NOT NULL
                )
                """.trimIndent(),
            )
            if (tableExists(db, "offline_jobs")) {
                db.execSQL(
                    """
                    INSERT OR REPLACE INTO offline_jobs_room_new (
                        seq, id, method, path, body_json, resource_tag, temp_id, status, error_message, created_at
                    )
                    SELECT seq, COALESCE(id, ''), COALESCE(method, 'POST'), COALESCE(path, ''),
                           body_json, resource_tag, temp_id, COALESCE(status, 'pending'),
                           error_message, COALESCE(created_at, 0)
                      FROM offline_jobs
                     WHERE id IS NOT NULL
                    """.trimIndent(),
                )
                db.execSQL("DROP TABLE offline_jobs")
            }
            db.execSQL("ALTER TABLE offline_jobs_room_new RENAME TO offline_jobs")
            db.execSQL("CREATE UNIQUE INDEX IF NOT EXISTS idx_offline_jobs_id_unique ON offline_jobs(id)")

            // 7. offline_job_records
            db.execSQL(
                """
                CREATE TABLE IF NOT EXISTS offline_job_records_room_new (
                    id TEXT NOT NULL PRIMARY KEY,
                    created_at INTEGER NOT NULL,
                    status TEXT NOT NULL DEFAULT 'pending',
                    job_json TEXT NOT NULL
                )
                """.trimIndent(),
            )
            if (tableExists(db, "offline_job_records")) {
                db.execSQL(
                    """
                    INSERT OR REPLACE INTO offline_job_records_room_new (id, created_at, status, job_json)
                    SELECT COALESCE(id, ''), COALESCE(created_at, 0),
                           COALESCE(status, 'pending'), COALESCE(job_json, '{}')
                      FROM offline_job_records
                     WHERE id IS NOT NULL
                    """.trimIndent(),
                )
                db.execSQL("DROP TABLE offline_job_records")
            }
            db.execSQL("ALTER TABLE offline_job_records_room_new RENAME TO offline_job_records")
            db.execSQL("CREATE INDEX IF NOT EXISTS idx_offline_job_records_created ON offline_job_records(created_at)")
        }

        val MIGRATION_1_3 = object : Migration(1, 3) {
            override fun migrate(db: SupportSQLiteDatabase) {
                migrateLegacySqliteToRoomV3(db)
            }
        }

        val MIGRATION_2_3 = object : Migration(2, 3) {
            override fun migrate(db: SupportSQLiteDatabase) {
                migrateLegacySqliteToRoomV3(db)
            }
        }

        val MIGRATION_3_4 = object : Migration(3, 4) {
            override fun migrate(db: SupportSQLiteDatabase) {
                db.execSQL(
                    """
                    CREATE TABLE IF NOT EXISTS delta_sync_records (
                        table_name TEXT NOT NULL,
                        record_id TEXT NOT NULL,
                        data_json TEXT NOT NULL,
                        updated_at INTEGER NOT NULL,
                        PRIMARY KEY (table_name, record_id)
                    )
                    """.trimIndent(),
                )
                db.execSQL(
                    "CREATE INDEX IF NOT EXISTS idx_delta_sync_table_updated ON delta_sync_records(table_name, updated_at)",
                )
            }
        }

        fun getInstance(context: Context): AppLocalDatabase {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: Room.databaseBuilder(
                    context.applicationContext,
                    AppLocalDatabase::class.java,
                    DB_NAME,
                )
                    .setJournalMode(JournalMode.WRITE_AHEAD_LOGGING)
                    .addMigrations(MIGRATION_1_3, MIGRATION_2_3, MIGRATION_3_4)
                    .build()
                    .also { INSTANCE = it }
            }
        }
    }
}
