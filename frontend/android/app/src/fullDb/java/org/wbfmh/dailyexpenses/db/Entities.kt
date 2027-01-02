package org.wbfmh.dailyexpenses.db

import androidx.room.ColumnInfo
import androidx.room.Entity
import androidx.room.Index
import androidx.room.PrimaryKey

@Entity(tableName = "app_kv_store")
data class AppKvEntity(
    @PrimaryKey
    @ColumnInfo(name = "key")
    val key: String,
    @ColumnInfo(name = "value")
    val value: String,
    @ColumnInfo(name = "updated_at")
    val updatedAt: Long,
)

@Entity(tableName = "categories")
data class CategoryEntity(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: Long,
    @ColumnInfo(name = "name")
    val name: String,
    @ColumnInfo(name = "show_in_inventory", defaultValue = "1")
    val showInInventory: Int? = 1,
    @ColumnInfo(name = "updated_at")
    val updatedAt: Long,
)

@Entity(
    tableName = "items",
    indices = [Index(value = ["category_id"], name = "idx_items_category")],
)
data class ItemEntity(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: Long,
    @ColumnInfo(name = "category_id")
    val categoryId: Long,
    @ColumnInfo(name = "name")
    val name: String,
    @ColumnInfo(name = "unit_id")
    val unitId: Long? = null,
    @ColumnInfo(name = "show_in_inventory", defaultValue = "1")
    val showInInventory: Int? = 1,
    @ColumnInfo(name = "latest_price_per_unit")
    val latestPricePerUnit: Double? = null,
    @ColumnInfo(name = "latest_total_cost")
    val latestTotalCost: Double? = null,
    @ColumnInfo(name = "latest_quantity")
    val latestQuantity: Double? = null,
    @ColumnInfo(name = "latest_unit_name")
    val latestUnitName: String? = null,
    @ColumnInfo(name = "updated_at")
    val updatedAt: Long,
)

@Entity(
    tableName = "recipe_stock_out_snapshots",
    primaryKeys = ["recipe_key", "location_id", "source"],
)
data class RecipeStockOutSnapshotEntity(
    @ColumnInfo(name = "recipe_key")
    val recipeKey: String,
    @ColumnInfo(name = "location_id", defaultValue = "''")
    val locationId: String = "",
    @ColumnInfo(name = "source")
    val source: String,
    @ColumnInfo(name = "snapshot_date")
    val snapshotDate: String? = null,
    @ColumnInfo(name = "items_json")
    val itemsJson: String,
    @ColumnInfo(name = "updated_at")
    val updatedAt: Long,
)

@Entity(tableName = "api_cache")
data class ApiCacheEntity(
    @PrimaryKey
    @ColumnInfo(name = "cache_key")
    val cacheKey: String,
    @ColumnInfo(name = "data_json")
    val dataJson: String,
    @ColumnInfo(name = "updated_at")
    val updatedAt: Long,
)

@Entity(
    tableName = "offline_jobs",
    indices = [Index(value = ["id"], name = "idx_offline_jobs_id_unique", unique = true)],
)
data class OfflineJobEntity(
    @PrimaryKey(autoGenerate = true)
    @ColumnInfo(name = "seq")
    val seq: Long = 0,
    @ColumnInfo(name = "id")
    val id: String,
    @ColumnInfo(name = "method")
    val method: String,
    @ColumnInfo(name = "path")
    val path: String,
    @ColumnInfo(name = "body_json")
    val bodyJson: String? = null,
    @ColumnInfo(name = "resource_tag")
    val resourceTag: String? = null,
    @ColumnInfo(name = "temp_id")
    val tempId: String? = null,
    @ColumnInfo(name = "status", defaultValue = "'pending'")
    val status: String? = "pending",
    @ColumnInfo(name = "error_message")
    val errorMessage: String? = null,
    @ColumnInfo(name = "created_at")
    val createdAt: Long,
)

@Entity(
    tableName = "offline_job_records",
    indices = [Index(value = ["created_at"], name = "idx_offline_job_records_created")],
)
data class OfflineJobRecordEntity(
    @PrimaryKey
    @ColumnInfo(name = "id")
    val id: String,
    @ColumnInfo(name = "created_at")
    val createdAt: Long,
    @ColumnInfo(name = "status", defaultValue = "'pending'")
    val status: String = "pending",
    @ColumnInfo(name = "job_json")
    val jobJson: String,
)


@Entity(
    tableName = "delta_sync_records",
    primaryKeys = ["table_name", "record_id"],
    indices = [Index(value = ["table_name", "updated_at"], name = "idx_delta_sync_table_updated")],
)
data class DeltaRecordEntity(
    @ColumnInfo(name = "table_name")
    val tableName: String,
    @ColumnInfo(name = "record_id")
    val recordId: String,
    @ColumnInfo(name = "data_json")
    val dataJson: String,
    @ColumnInfo(name = "updated_at")
    val updatedAt: Long,
)
