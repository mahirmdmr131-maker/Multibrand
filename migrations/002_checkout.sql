BEGIN;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS brand_id text NOT NULL DEFAULT 'amfp' REFERENCES brands(id);
ALTER TABLE sales ADD COLUMN IF NOT EXISTS checkout_id text;
ALTER TABLE sales ADD COLUMN IF NOT EXISTS business_snapshot jsonb;
CREATE INDEX IF NOT EXISTS sales_checkout_idx ON sales(checkout_id);
CREATE TABLE IF NOT EXISTS brand_invoice_sequences (brand_id text NOT NULL, fy text NOT NULL, n bigint NOT NULL, PRIMARY KEY(brand_id,fy));
COMMIT;
