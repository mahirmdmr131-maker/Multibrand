BEGIN;
CREATE TABLE IF NOT EXISTS brands (id text PRIMARY KEY, name text NOT NULL, config jsonb NOT NULL);
INSERT INTO brands VALUES ('amfp','AM Food Processing','{"prefix":"AMFP","active":true}') ON CONFLICT DO NOTHING;
ALTER TABLE products ADD COLUMN IF NOT EXISTS brand_id text NOT NULL DEFAULT 'amfp' REFERENCES brands(id);
COMMIT;
