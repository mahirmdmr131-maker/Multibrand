BEGIN;
CREATE TABLE IF NOT EXISTS shared_expense_groups(id text PRIMARY KEY, description text NOT NULL, amount_paise bigint NOT NULL CHECK(amount_paise>0), method text NOT NULL, actor text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS shared_expense_allocations(group_id text REFERENCES shared_expense_groups(id), brand_id text REFERENCES brands(id), amount_paise bigint NOT NULL CHECK(amount_paise>0), PRIMARY KEY(group_id,brand_id));
CREATE INDEX IF NOT EXISTS shared_expense_brand_idx ON shared_expense_allocations(brand_id);
COMMIT;
