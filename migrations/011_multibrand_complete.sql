-- =============================================================================
-- Migration 011: Complete Multi-Brand Business Management Upgrade (Idempotent)
-- Safe to run repeatedly. Preserves all existing data mapped to brand 'amfp'.
-- =============================================================================
BEGIN;

-- 1. Legal Entities (optional common entity shared by multiple brands)
CREATE TABLE IF NOT EXISTS legal_entities (
  id text PRIMARY KEY,
  name text NOT NULL,
  gstin text,
  fssai text,
  pan text,
  address text,
  phone text,
  email text,
  bank_details jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Ensure default brand 'amfp' exists & extend brands metadata columns
INSERT INTO brands (id, name, config)
VALUES ('amfp', 'AM Food Processing', '{"prefix":"AMFP","active":true,"currency":"INR","currencySymbol":"₹","financialYearStartMonth":4}'::jsonb)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE brands
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS legal_entity_id text REFERENCES legal_entities(id),
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now(),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'brands_status_check') THEN
    ALTER TABLE brands ADD CONSTRAINT brands_status_check CHECK (status IN ('active', 'inactive', 'archived'));
  END IF;
END $$;

-- 3. Extend products master fields (Super Admin only writes enforced in API)
ALTER TABLE products
  ADD COLUMN IF NOT EXISTS sku text,
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS description text,
  ADD COLUMN IF NOT EXISTS purchase_price double precision,
  ADD COLUMN IF NOT EXISTS retail_price double precision,
  ADD COLUMN IF NOT EXISTS is_active boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

-- Unique product lookup helpers without preventing same name across different brands
CREATE INDEX IF NOT EXISTS products_brand_idx ON products(brand_id);
CREATE INDEX IF NOT EXISTS products_barcode_idx ON products(barcode_number) WHERE barcode_number IS NOT NULL;
CREATE INDEX IF NOT EXISTS products_sku_brand_idx ON products(brand_id, sku) WHERE sku IS NOT NULL;

-- 4. Brand-scope additional operational records
ALTER TABLE future_orders
  ADD COLUMN IF NOT EXISTS brand_id text NOT NULL DEFAULT 'amfp' REFERENCES brands(id);
CREATE INDEX IF NOT EXISTS future_orders_brand_idx ON future_orders(brand_id);
CREATE INDEX IF NOT EXISTS sales_brand_date_idx ON sales(brand_id, date);
CREATE INDEX IF NOT EXISTS sales_checkout_idx ON sales(checkout_id) WHERE checkout_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS expenses_brand_date_idx ON expenses(brand_id, date);
CREATE INDEX IF NOT EXISTS purchases_brand_date_idx ON purchases(brand_id, date);

-- 5. Extend sales for non-destructive cancellation & payment allocation metadata
ALTER TABLE sales
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'Issued',
  ADD COLUMN IF NOT EXISTS cancelled_at timestamptz,
  ADD COLUMN IF NOT EXISTS cancelled_reason text,
  ADD COLUMN IF NOT EXISTS payment_allocations jsonb;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'sales_status_check') THEN
    ALTER TABLE sales ADD CONSTRAINT sales_status_check CHECK (status IN ('Issued', 'Partially Returned', 'Returned', 'Cancelled'));
  END IF;
END $$;

-- 6. Checkout Groups (links mixed-brand invoices created in one checkout session)
CREATE TABLE IF NOT EXISTS checkout_groups (
  id text PRIMARY KEY,
  customer_id text,
  customer_name text,
  brand_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_paise bigint NOT NULL DEFAULT 0,
  paid_paise bigint NOT NULL DEFAULT 0,
  payment_mode text NOT NULL DEFAULT 'combined',
  payment_method text NOT NULL,
  split_payments jsonb,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 7. Payment Allocations (maps receipts/tenders across brand invoices)
CREATE TABLE IF NOT EXISTS payment_allocations (
  id text PRIMARY KEY,
  checkout_id text REFERENCES checkout_groups(id),
  sale_id text NOT NULL REFERENCES sales(id),
  brand_id text NOT NULL REFERENCES brands(id),
  method text NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  reference text,
  allocated_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_allocations_sale_idx ON payment_allocations(sale_id);
CREATE INDEX IF NOT EXISTS payment_allocations_brand_idx ON payment_allocations(brand_id);

-- 8. Stock Movements & Inter-Brand Transfers (never mutates product.brand_id)
CREATE TABLE IF NOT EXISTS stock_movements (
  id text PRIMARY KEY,
  product_id text NOT NULL REFERENCES products(id),
  brand_id text NOT NULL REFERENCES brands(id),
  warehouse_id text,
  movement_type text NOT NULL,
  quantity_delta double precision NOT NULL,
  stock_after double precision,
  reference_type text,
  reference_id text,
  notes text,
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS stock_movements_brand_idx ON stock_movements(brand_id, created_at DESC);
CREATE INDEX IF NOT EXISTS stock_movements_product_idx ON stock_movements(product_id, created_at DESC);

CREATE TABLE IF NOT EXISTS inventory_transfers (
  id text PRIMARY KEY,
  from_brand_id text NOT NULL REFERENCES brands(id),
  to_brand_id text NOT NULL REFERENCES brands(id),
  from_product_id text NOT NULL REFERENCES products(id),
  to_product_id text REFERENCES products(id),
  quantity double precision NOT NULL CHECK (quantity > 0),
  from_warehouse_id text,
  to_warehouse_id text,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'Completed',
  actor text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 9. Extend invoice_adjustments to also allow 'cancellation'
ALTER TABLE invoice_adjustments DROP CONSTRAINT IF EXISTS invoice_adjustments_kind_check;
ALTER TABLE invoice_adjustments
  ADD CONSTRAINT invoice_adjustments_kind_check
  CHECK (kind IN ('receipt', 'refund', 'return', 'cancellation'));

-- 10. Server-side Append-Only Audit Logs
CREATE TABLE IF NOT EXISTS audit_logs (
  id text PRIMARY KEY,
  user_id text,
  username text,
  user_role text,
  brand_id text,
  category text NOT NULL,
  action text NOT NULL,
  entity_type text,
  entity_id text,
  before_data jsonb,
  after_data jsonb,
  details text,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_brand_idx ON audit_logs(brand_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_category_idx ON audit_logs(category, created_at DESC);

CREATE OR REPLACE FUNCTION prevent_audit_log_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit logs are append-only and cannot be modified or deleted';
END;
$$;

DROP TRIGGER IF EXISTS audit_logs_immutable ON audit_logs;
CREATE TRIGGER audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_change();

-- 11. Migration version tracking
CREATE TABLE IF NOT EXISTS schema_migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO schema_migrations (version) VALUES ('011_multibrand_complete') ON CONFLICT (version) DO NOTHING;

COMMIT;
