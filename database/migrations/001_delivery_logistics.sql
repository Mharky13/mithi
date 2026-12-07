-- =====================================================
-- MITHI E-COMMERCE SYSTEM
-- Module 5: Delivery and Logistics Management System
-- Migration: 001_delivery_logistics.sql
-- =====================================================

-- Target database: Local development only
USE mithi_dev;

-- =====================================================
-- SECTION 1: EXTEND USER ROLES
-- =====================================================

ALTER TABLE users
MODIFY COLUMN role ENUM(
    'customer',
    'seller',
    'admin',
    'logistics_staff',
    'rider'
) NOT NULL DEFAULT 'customer';

-- =====================================================
-- SECTION 2: EXTEND DELIVERIES TABLE
-- =====================================================

ALTER TABLE deliveries
    ADD COLUMN store_id BIGINT UNSIGNED DEFAULT NULL
        AFTER order_id,

    ADD COLUMN shipping_fee DECIMAL(12,2) DEFAULT NULL,

    ADD COLUMN cod_amount DECIMAL(12,2) DEFAULT NULL,

    ADD COLUMN pickup_address TEXT DEFAULT NULL,

    ADD COLUMN current_lat DECIMAL(10,7) DEFAULT NULL,

    ADD COLUMN current_lng DECIMAL(10,7) DEFAULT NULL,

    ADD COLUMN location_updated_at DATETIME DEFAULT NULL,

    ADD COLUMN ready_at DATETIME DEFAULT NULL,

    ADD COLUMN picked_up_at DATETIME DEFAULT NULL,

    ADD COLUMN confirmed_at DATETIME DEFAULT NULL,

    ADD COLUMN created_at DATETIME DEFAULT NULL,

    ADD INDEX idx_deliveries_store (store_id),

    ADD INDEX idx_deliveries_status (status),

    ADD CONSTRAINT fk_deliveries_store
        FOREIGN KEY (store_id)
        REFERENCES stores(id)
        ON DELETE RESTRICT;

-- =====================================================
-- SECTION 3: CREATE DELIVERY PERSONNEL TABLE
-- =====================================================

CREATE TABLE delivery_personnel (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NOT NULL,
    employee_code VARCHAR(30) NOT NULL,

    vehicle_type ENUM(
        'motorcycle',
        'bicycle',
        'car',
        'van',
        'other'
    ) NOT NULL,

    plate_number VARCHAR(20) DEFAULT NULL,

    availability ENUM(
        'available',
        'busy',
        'offline'
    ) NOT NULL DEFAULT 'offline',

    employment_status ENUM(
        'active',
        'inactive',
        'suspended'
    ) NOT NULL DEFAULT 'active',

    created_at DATETIME NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    updated_at DATETIME NOT NULL
        DEFAULT CURRENT_TIMESTAMP
        ON UPDATE CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_personnel_user (user_id),
    UNIQUE KEY uq_personnel_code (employee_code),

    INDEX idx_personnel_availability (availability),
    INDEX idx_personnel_status (employment_status),

    CONSTRAINT fk_personnel_user
        FOREIGN KEY (user_id)
        REFERENCES users(id)
        ON DELETE RESTRICT

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

-- =====================================================
-- SECTION 4: CREATE DELIVERY ITEMS TABLE
-- =====================================================

CREATE TABLE delivery_items (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    delivery_id BIGINT UNSIGNED NOT NULL,

    order_item_id BIGINT UNSIGNED NOT NULL,

    created_at DATETIME NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_delivery_order_item (order_item_id),

    INDEX idx_delivery_items_delivery (delivery_id),

    CONSTRAINT fk_delivery_items_delivery
        FOREIGN KEY (delivery_id)
        REFERENCES deliveries(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_delivery_items_order_item
        FOREIGN KEY (order_item_id)
        REFERENCES order_items(id)
        ON DELETE RESTRICT

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

-- =====================================================
-- SECTION 5: CREATE DELIVERY ASSIGNMENTS TABLE
-- =====================================================

CREATE TABLE delivery_assignments (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    delivery_id BIGINT UNSIGNED NOT NULL,

    rider_id BIGINT UNSIGNED NOT NULL,

    assigned_by BIGINT UNSIGNED NOT NULL,

    status ENUM(
        'assigned',
        'accepted',
        'rejected',
        'completed',
        'cancelled',
        'reassigned'
    ) NOT NULL DEFAULT 'assigned',

    assigned_at DATETIME NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    accepted_at DATETIME DEFAULT NULL,

    completed_at DATETIME DEFAULT NULL,

    ended_at DATETIME DEFAULT NULL,

    remarks VARCHAR(500) DEFAULT NULL,

    PRIMARY KEY (id),

    INDEX idx_assignments_delivery (delivery_id),

    INDEX idx_assignments_rider (rider_id),

    INDEX idx_assignments_status (status),

    CONSTRAINT fk_assignments_delivery
        FOREIGN KEY (delivery_id)
        REFERENCES deliveries(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_assignments_rider
        FOREIGN KEY (rider_id)
        REFERENCES delivery_personnel(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_assignments_staff
        FOREIGN KEY (assigned_by)
        REFERENCES users(id)
        ON DELETE RESTRICT

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

  -- =====================================================
-- SECTION 6: CREATE DELIVERY STATUS HISTORY TABLE
-- =====================================================

CREATE TABLE delivery_status_history (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    delivery_id BIGINT UNSIGNED NOT NULL,

    previous_status VARCHAR(32) DEFAULT NULL,

    new_status VARCHAR(32) NOT NULL,

    changed_by BIGINT UNSIGNED DEFAULT NULL,

    remarks VARCHAR(500) DEFAULT NULL,

    created_at DATETIME NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    INDEX idx_delivery_history_delivery (delivery_id),

    INDEX idx_delivery_history_date (created_at),

    CONSTRAINT fk_delivery_history_delivery
        FOREIGN KEY (delivery_id)
        REFERENCES deliveries(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_delivery_history_user
        FOREIGN KEY (changed_by)
        REFERENCES users(id)
        ON DELETE RESTRICT

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

  -- =====================================================
-- SECTION 7: CREATE PROOF OF DELIVERY TABLE
-- =====================================================

CREATE TABLE delivery_proofs (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    delivery_id BIGINT UNSIGNED NOT NULL,

    rider_id BIGINT UNSIGNED NOT NULL,

    recipient_name VARCHAR(150) NOT NULL,

    photo_path VARCHAR(500) NOT NULL,

    remarks VARCHAR(500) DEFAULT NULL,

    delivered_at DATETIME NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    created_at DATETIME NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    PRIMARY KEY (id),

    UNIQUE KEY uq_proof_delivery (delivery_id),

    INDEX idx_proof_rider (rider_id),

    INDEX idx_proof_date (delivered_at),

    CONSTRAINT fk_proof_delivery
        FOREIGN KEY (delivery_id)
        REFERENCES deliveries(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_proof_rider
        FOREIGN KEY (rider_id)
        REFERENCES delivery_personnel(id)
        ON DELETE RESTRICT

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;

  -- =====================================================
-- SECTION 8: CREATE DELIVERY ATTEMPTS TABLE
-- =====================================================

CREATE TABLE delivery_attempts (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,

    delivery_id BIGINT UNSIGNED NOT NULL,

    rider_id BIGINT UNSIGNED NOT NULL,

    attempt_number INT UNSIGNED NOT NULL,

    result ENUM(
        'successful',
        'failed'
    ) NOT NULL,

    failure_reason ENUM(
        'recipient_unavailable',
        'incorrect_address',
        'recipient_refused',
        'payment_unavailable',
        'weather_condition',
        'vehicle_problem',
        'other'
    ) DEFAULT NULL,

    remarks VARCHAR(500) DEFAULT NULL,

    attempted_at DATETIME NOT NULL
        DEFAULT CURRENT_TIMESTAMP,

    rescheduled_at DATETIME DEFAULT NULL,

    PRIMARY KEY (id),

    UNIQUE KEY uq_delivery_attempt (
        delivery_id,
        attempt_number
    ),

    INDEX idx_attempts_rider (rider_id),

    INDEX idx_attempts_result (result),

    INDEX idx_attempts_date (attempted_at),

    CONSTRAINT fk_attempts_delivery
        FOREIGN KEY (delivery_id)
        REFERENCES deliveries(id)
        ON DELETE RESTRICT,

    CONSTRAINT fk_attempts_rider
        FOREIGN KEY (rider_id)
        REFERENCES delivery_personnel(id)
        ON DELETE RESTRICT

) ENGINE=InnoDB
  DEFAULT CHARSET=utf8mb4
  COLLATE=utf8mb4_unicode_ci;
