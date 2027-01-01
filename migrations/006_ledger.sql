BEGIN;
CREATE TABLE IF NOT EXISTS accounting_journal (
 id text PRIMARY KEY, brand_id text NOT NULL REFERENCES brands(id), posting_date date NOT NULL,
 source_ref text NOT NULL, description text NOT NULL, actor text NOT NULL,
 debit_account text NOT NULL CHECK(debit_account IN ('cash','bank','receivable','inventory','payable','tax','equity','sales','other_income','cogs','expense')),
 credit_account text NOT NULL CHECK(credit_account IN ('cash','bank','receivable','inventory','payable','tax','equity','sales','other_income','cogs','expense')),
 amount_paise bigint NOT NULL CHECK(amount_paise>0), supplier_id text REFERENCES suppliers(id),
 created_at timestamptz NOT NULL DEFAULT now(), CHECK(debit_account<>credit_account),
 CHECK((debit_account<>'payable' AND credit_account<>'payable') OR supplier_id IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS accounting_journal_brand_date ON accounting_journal(brand_id,posting_date);
CREATE OR REPLACE VIEW accounting_lines AS SELECT id,brand_id,posting_date,source_ref,supplier_id,debit_account account,amount_paise debit,0::bigint credit FROM accounting_journal UNION ALL SELECT id,brand_id,posting_date,source_ref,supplier_id,credit_account,0::bigint,amount_paise FROM accounting_journal;
CREATE OR REPLACE FUNCTION prevent_journal_change() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Journal is append-only; post a reversal'; END; $$;
DROP TRIGGER IF EXISTS journal_immutable ON accounting_journal;
CREATE TRIGGER journal_immutable BEFORE UPDATE OR DELETE ON accounting_journal FOR EACH ROW EXECUTE FUNCTION prevent_journal_change();
COMMIT;
