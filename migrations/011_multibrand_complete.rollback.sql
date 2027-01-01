-- =============================================================================
-- Rollback for Migration 011 (Non-Destructive for Core Sales/Products/Users)
-- WARNING: Review before running on production. Export a full backup first.
-- =============================================================================
BEGIN;

DROP TRIGGER IF EXISTS audit_logs_immutable ON audit_logs;
DROP FUNCTION IF EXISTS prevent_audit_log_change();

DROP TABLE IF EXISTS inventory_transfers;
DROP TABLE IF EXISTS stock_movements;
DROP TABLE IF EXISTS payment_allocations;
DROP TABLE IF EXISTS checkout_groups;
DROP TABLE IF EXISTS audit_logs;

ALTER TABLE sales DROP CONSTRAINT IF EXISTS sales_status_check;
ALTER TABLE sales
  DROP COLUMN IF EXISTS status,
  DROP COLUMN IF EXISTS cancelled_at,
  DROP COLUMN IF EXISTS cancelled_reason,
  DROP COLUMN IF EXISTS payment_allocations;

ALTER TABLE future_orders DROP COLUMN IF EXISTS brand_id;

ALTER TABLE products
  DROP COLUMN IF EXISTS sku,
  DROP COLUMN IF EXISTS category,
  DROP COLUMN IF EXISTS description,
  DROP COLUMN IF EXISTS purchase_price,
  DROP COLUMN IF EXISTS retail_price,
  DROP COLUMN IF EXISTS is_active,
  DROP COLUMN IF EXISTS is_archived;

ALTER TABLE brands DROP CONSTRAINT IF EXISTS brands_status_check;
ALTER TABLE brands
  DROP COLUMN IF EXISTS status,
  DROP COLUMN IF EXISTS legal_entity_id,
  DROP COLUMN IF EXISTS created_at,
  DROP COLUMN IF EXISTS updated_at;

DROP TABLE IF EXISTS legal_entities;

ALTER TABLE invoice_adjustments DROP CONSTRAINT IF EXISTS invoice_adjustments_kind_check;
ALTER TABLE invoice_adjustments
  ADD CONSTRAINT invoice_adjustments_kind_check
  CHECK (kind IN ('receipt', 'refund', 'return'));

DELETE FROM schema_migrations WHERE version = '011_multibrand_complete';

COMMIT;
