BEGIN;
-- New records only. Historical balances require verified opening journals.
CREATE OR REPLACE FUNCTION post_purchase_new() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p bigint; account text;
BEGIN
p:=round(NEW.total_amount::numeric*100);
IF p<0 THEN RAISE EXCEPTION 'Negative purchase'; END IF;
IF p=0 THEN RETURN NEW; END IF;
account:=CASE NEW.payment_method WHEN 'Pending' THEN 'payable' WHEN 'Cash' THEN 'cash' WHEN 'UPI' THEN 'clearing' WHEN 'Card' THEN 'clearing' WHEN 'Bank Transfer' THEN 'clearing' ELSE NULL END;
IF account IS NULL THEN RAISE EXCEPTION 'Unsupported purchase payment method'; END IF;
INSERT INTO accounting_journal(id,brand_id,posting_date,source_ref,description,actor,debit_account,credit_account,amount_paise,supplier_id) VALUES('auto:purchase:'||NEW.id,NEW.brand_id,left(NEW.date,10)::date,NEW.id,'Purchase (gross cost; input tax not classified)',coalesce(NEW.created_by,'system'),'inventory',account,p,NEW.supplier_id);
RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS purchase_auto_post ON purchases;
CREATE TRIGGER purchase_auto_post AFTER INSERT ON purchases FOR EACH ROW EXECUTE FUNCTION post_purchase_new();
ALTER TABLE accounting_journal DROP CONSTRAINT IF EXISTS accounting_journal_debit_account_check;
ALTER TABLE accounting_journal DROP CONSTRAINT IF EXISTS accounting_journal_credit_account_check;
ALTER TABLE accounting_journal ADD CONSTRAINT accounting_journal_debit_account_check CHECK(debit_account IN ('cash','bank','receivable','inventory','payable','tax','equity','sales','other_income','cogs','expense','clearing','accrued_expense'));
ALTER TABLE accounting_journal ADD CONSTRAINT accounting_journal_credit_account_check CHECK(credit_account IN ('cash','bank','receivable','inventory','payable','tax','equity','sales','other_income','cogs','expense','clearing','accrued_expense'));
CREATE OR REPLACE FUNCTION post_expense_new() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p bigint; paid bigint; account text;
BEGIN
p:=round(NEW.amount::numeric*100); paid:=round(coalesce(NEW.paid_amount,0)::numeric*100);
IF p<0 OR paid<0 OR paid>p THEN RAISE EXCEPTION 'Invalid expense payment'; END IF;
account:=CASE NEW.payment_method WHEN 'Cash' THEN 'cash' WHEN 'UPI' THEN 'clearing' WHEN 'Card' THEN 'clearing' WHEN 'Bank Transfer' THEN 'clearing' ELSE NULL END;
IF paid>0 AND account IS NULL THEN RAISE EXCEPTION 'Unsupported expense payment method'; END IF;
PERFORM auto_post('expense:'||NEW.id||':accrual',NEW.brand_id,left(NEW.date,10)::date,NEW.created_by,'expense','accrued_expense',p);
IF paid>0 THEN PERFORM auto_post('expense:'||NEW.id||':paid',NEW.brand_id,left(NEW.date,10)::date,NEW.created_by,'accrued_expense',account,paid); END IF;
RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS expense_auto_post ON expenses;
CREATE TRIGGER expense_auto_post AFTER INSERT ON expenses FOR EACH ROW EXECUTE FUNCTION post_expense_new();
CREATE OR REPLACE FUNCTION protect_posted_source() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
IF EXISTS(SELECT 1 FROM accounting_journal WHERE id='auto:purchase:'||OLD.id OR id='auto:expense:'||OLD.id||':accrual') THEN
IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Posted source cannot be deleted'; END IF;
IF to_jsonb(NEW) - 'updated_at' IS DISTINCT FROM to_jsonb(OLD) - 'updated_at' THEN RAISE EXCEPTION 'Posted source cannot be edited; use accounting reversal workflow'; END IF;
END IF;
IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS protect_posted_purchase ON purchases;
CREATE TRIGGER protect_posted_purchase BEFORE UPDATE OR DELETE ON purchases FOR EACH ROW EXECUTE FUNCTION protect_posted_source();
DROP TRIGGER IF EXISTS protect_posted_expense ON expenses;
CREATE TRIGGER protect_posted_expense BEFORE UPDATE OR DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION protect_posted_source();
COMMIT;
