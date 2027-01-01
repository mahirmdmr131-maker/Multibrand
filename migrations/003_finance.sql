BEGIN;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS brand_id text NOT NULL DEFAULT 'amfp' REFERENCES brands(id);
ALTER TABLE purchases ADD COLUMN IF NOT EXISTS brand_id text NOT NULL DEFAULT 'amfp' REFERENCES brands(id);
CREATE TABLE IF NOT EXISTS brand_user_access(user_id integer REFERENCES users(id) ON DELETE CASCADE,brand_id text REFERENCES brands(id),PRIMARY KEY(user_id,brand_id));
CREATE TABLE IF NOT EXISTS invoice_adjustments(id text PRIMARY KEY,sale_id text NOT NULL REFERENCES sales(id),kind text NOT NULL CHECK(kind IN ('receipt','refund','return')),amount_paise bigint NOT NULL CHECK(amount_paise>0),details jsonb NOT NULL,actor text NOT NULL,created_at timestamptz DEFAULT now());
COMMIT;
