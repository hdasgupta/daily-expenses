package org.wbfmh.dailyexpenses.db

import androidx.room.Dao
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.Query

@Dao
interface LocalRdbmsDao {

    // --- app_kv_store ---
    @Query("SELECT value FROM app_kv_store WHERE key = :key LIMIT 1")
    fun getKvValue(key: String): String?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun putKv(entity: AppKvEntity)

    @Query("DELETE FROM app_kv_store WHERE key = :key")
    fun deleteKv(key: String): Int

    @Query("DELETE FROM app_kv_store")
    fun clearKv(): Int

    @Query("SELECT COUNT(*) FROM app_kv_store")
    fun countKv(): Int

    @Query("SELECT key FROM app_kv_store ORDER BY key ASC LIMIT 1 OFFSET :offset")
    fun getKvKeyAt(offset: Int): String?

    @Query("SELECT key FROM app_kv_store ORDER BY key ASC")
    fun getAllKvKeys(): List<String>

    @Query("SELECT * FROM app_kv_store")
    fun getAllKvEntries(): List<AppKvEntity>

    // --- api_cache ---
    @Query("SELECT * FROM api_cache WHERE cache_key = :cacheKey LIMIT 1")
    fun getCacheEntry(cacheKey: String): ApiCacheEntity?

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun putCacheEntry(entity: ApiCacheEntity)

    @Query("DELETE FROM api_cache WHERE LOWER(cache_key) LIKE :pattern")
    fun deleteCacheByPattern(pattern: String): Int

    @Query("DELETE FROM api_cache")
    fun clearCache(): Int

    @Query("SELECT COUNT(*) FROM api_cache")
    fun countCache(): Long

    // --- offline_job_records ---
    @Query("SELECT job_json FROM offline_job_records ORDER BY created_at ASC")
    fun listJobJsons(): List<String>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun putJobRecord(entity: OfflineJobRecordEntity)

    @Query("DELETE FROM offline_job_records WHERE id = :id")
    fun deleteJobRecord(id: String): Int

    @Query("SELECT COUNT(*) FROM offline_job_records")
    fun countJobRecords(): Long

    // --- master / snapshot counts for storage stats ---
    @Query("SELECT COUNT(*) FROM categories")
    fun countCategories(): Long

    @Query("SELECT COUNT(*) FROM items")
    fun countItems(): Long

    @Query("SELECT COUNT(*) FROM recipe_stock_out_snapshots")
    fun countSnapshots(): Long

    // --- delta_sync_records ---
    @Insert(onConflict = OnConflictStrategy.REPLACE)
    fun upsertDeltaRecords(records: List<DeltaRecordEntity>)

    @Query("DELETE FROM delta_sync_records WHERE table_name = :tableName AND record_id IN (:ids)")
    fun deleteDeltaRecords(tableName: String, ids: List<String>): Int

    @Query("SELECT * FROM delta_sync_records WHERE table_name = :tableName ORDER BY updated_at DESC")
    fun listDeltaRecordsByTable(tableName: String): List<DeltaRecordEntity>

    @Query("SELECT COUNT(*) FROM delta_sync_records")
    fun countDeltaRecords(): Long
}
