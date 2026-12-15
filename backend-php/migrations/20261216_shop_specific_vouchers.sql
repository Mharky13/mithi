-- Shop vouchers share the storefront coupons table.
-- NULL store_id keeps existing marketing vouchers platform-wide.
-- The seller vouchers API adds this column on first use; this file also
-- provides an idempotent manual migration for database administration.

SET @mithi_store_scope_column_exists = (
    SELECT COUNT(*)
    FROM information_schema.columns
    WHERE table_schema = DATABASE()
      AND table_name = 'coupons'
      AND column_name = 'store_id'
);
SET @mithi_store_scope_column_sql = IF(
    @mithi_store_scope_column_exists = 0,
    'ALTER TABLE coupons ADD COLUMN store_id INT NULL DEFAULT NULL',
    'SELECT 1'
);
PREPARE mithi_store_scope_column_stmt FROM @mithi_store_scope_column_sql;
EXECUTE mithi_store_scope_column_stmt;
DEALLOCATE PREPARE mithi_store_scope_column_stmt;

SET @mithi_store_scope_index_exists = (
    SELECT COUNT(*)
    FROM information_schema.statistics
    WHERE table_schema = DATABASE()
      AND table_name = 'coupons'
      AND index_name = 'idx_coupons_store_id'
);
SET @mithi_store_scope_index_sql = IF(
    @mithi_store_scope_index_exists = 0,
    'CREATE INDEX idx_coupons_store_id ON coupons (store_id)',
    'SELECT 1'
);
PREPARE mithi_store_scope_index_stmt FROM @mithi_store_scope_index_sql;
EXECUTE mithi_store_scope_index_stmt;
DEALLOCATE PREPARE mithi_store_scope_index_stmt;
