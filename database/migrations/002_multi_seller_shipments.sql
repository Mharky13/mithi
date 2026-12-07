-- =====================================================
-- MITHI DELIVERY AND LOGISTICS MANAGEMENT SYSTEM
-- Migration 002: Multi-Seller Shipments
-- =====================================================

USE mithi_dev;

-- 1. ENABLE MULTIPLE SHIPMENTS PER ORDER

ALTER TABLE deliveries
    DROP INDEX uq_deliveries_order,
    ADD UNIQUE KEY uq_deliveries_order_store (
        order_id,
        store_id
    ),
    ADD INDEX idx_deliveries_order (order_id);

-- 2. ENABLE AUTOMATIC DELIVERY ID GENERATION

ALTER TABLE deliveries
    MODIFY COLUMN id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT;

-- 3. ENFORCE UNIQUE TRACKING NUMBERS

ALTER TABLE deliveries
    ADD UNIQUE KEY uq_deliveries_tracking_no (tracking_no);

-- END OF MIGRATION