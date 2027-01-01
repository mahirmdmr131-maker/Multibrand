BEGIN;
ALTER TABLE accounting_journal DROP CONSTRAINT IF EXISTS accounting_journal_debit_account_check;
ALTER TABLE accounting_journal DROP CONSTRAINT IF EXISTS accounting_journal_credit_account_check;
ALTER TABLE accounting_journal ADD CHECK(debit_account IN ('cash','bank','receivable','inventory','payable','tax','equity','sales','other_income','cogs','expense','clearing'));
ALTER TABLE accounting_journal ADD CHECK(credit_account IN ('cash','bank','receivable','inventory','payable','tax','equity','sales','other_income','cogs','expense','clearing'));
CREATE TABLE IF NOT EXISTS bank_matches(journal_id text PRIMARY KEY REFERENCES accounting_journal(id), account_ref text NOT NULL, statement_ref text NOT NULL, statement_date date NOT NULL, amount_paise bigint NOT NULL, actor text NOT NULL, created_at timestamptz DEFAULT now(), UNIQUE(account_ref,statement_ref));
CREATE OR REPLACE FUNCTION auto_post(k text,b text,d date,a text,dr text,cr text,p bigint) RETURNS void LANGUAGE plpgsql AS $$ BEGIN
IF p<0 THEN RAISE EXCEPTION 'Negative posting'; END IF;
IF p>0 THEN INSERT INTO accounting_journal(id,brand_id,posting_date,source_ref,description,actor,debit_account,credit_account,amount_paise) VALUES('auto:'||k,b,d,k,'Automatic posting',coalesce(a,'system'),dr,cr,p); END IF;
END $$;
CREATE OR REPLACE FUNCTION post_sale() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE t bigint; x bigint; p bigint; cash bigint; BEGIN
IF NEW.checkout_id IS NULL THEN RETURN NEW; END IF;
t:=round(NEW.total_amount::numeric*100); x:=round(coalesce(NEW.tax_amount,0)::numeric*100); p:=round(coalesce(NEW.amount_paid,0)::numeric*100);
SELECT coalesce(sum(round((v->>'amount')::numeric*100)),0) INTO cash FROM jsonb_array_elements(coalesce(NEW.split_payments,'[]'::jsonb)) v WHERE v->>'method'='Cash';
PERFORM auto_post('sale:'||NEW.id||':net',NEW.brand_id,left(NEW.date,10)::date,NEW.created_by,'receivable','sales',t-x);
PERFORM auto_post('sale:'||NEW.id||':tax',NEW.brand_id,left(NEW.date,10)::date,NEW.created_by,'receivable','tax',x);
PERFORM auto_post('sale:'||NEW.id||':cash',NEW.brand_id,left(NEW.date,10)::date,NEW.created_by,'cash','receivable',cash);
PERFORM auto_post('sale:'||NEW.id||':electronic',NEW.brand_id,left(NEW.date,10)::date,NEW.created_by,'clearing','receivable',p-cash);
RETURN NEW; END $$;
DROP TRIGGER IF EXISTS sale_auto_post ON sales;
CREATE TRIGGER sale_auto_post AFTER INSERT ON sales FOR EACH ROW EXECUTE FUNCTION post_sale();
CREATE OR REPLACE FUNCTION post_adjustment() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE b text; account text; BEGIN
SELECT brand_id INTO STRICT b FROM sales WHERE id=NEW.sale_id;
account:=CASE WHEN NEW.details->>'method'='Cash' THEN 'cash' ELSE 'clearing' END;
IF NEW.kind='receipt' THEN PERFORM auto_post('adjust:'||NEW.id,b,NEW.created_at::date,NEW.actor,account,'receivable',NEW.amount_paise);
ELSIF NEW.kind='refund' THEN PERFORM auto_post('adjust:'||NEW.id,b,NEW.created_at::date,NEW.actor,'receivable',account,NEW.amount_paise);
END IF; RETURN NEW; END $$;
DROP TRIGGER IF EXISTS adjustment_auto_post ON invoice_adjustments;
CREATE TRIGGER adjustment_auto_post AFTER INSERT ON invoice_adjustments FOR EACH ROW EXECUTE FUNCTION post_adjustment();
COMMIT;
