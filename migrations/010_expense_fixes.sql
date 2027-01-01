BEGIN;
-- real keeps ~6 digits; go through text to recover the stored decimal value.
ALTER TABLE expenses ALTER COLUMN paid_amount TYPE double precision USING paid_amount::text::double precision,
  ALTER COLUMN balance TYPE double precision USING balance::text::double precision;

-- Posted expenses stay locked, except that further payments may be recorded and are journalled.
CREATE OR REPLACE FUNCTION protect_posted_expense_fn() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total bigint; was bigint; now_paid bigint; account text; free text[] := ARRAY['updated_at','paid_amount','balance','payment_method'];
BEGIN
IF NOT EXISTS(SELECT 1 FROM accounting_journal WHERE id='auto:expense:'||OLD.id||':accrual') THEN
  IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END IF;
IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Posted expense cannot be deleted'; END IF;
IF to_jsonb(NEW) - free IS DISTINCT FROM to_jsonb(OLD) - free THEN RAISE EXCEPTION 'Only payments can be changed on a posted expense'; END IF;
total:=round(NEW.amount::numeric*100); was:=round(coalesce(OLD.paid_amount,0)::numeric*100); now_paid:=round(coalesce(NEW.paid_amount,0)::numeric*100);
IF now_paid<was OR now_paid>total THEN RAISE EXCEPTION 'Paid amount cannot go down or exceed the expense'; END IF;
IF now_paid>was THEN
  account:=CASE NEW.payment_method WHEN 'Cash' THEN 'cash' WHEN 'UPI' THEN 'clearing' WHEN 'Card' THEN 'clearing' WHEN 'Bank Transfer' THEN 'clearing' END;
  IF account IS NULL THEN RAISE EXCEPTION 'Unsupported expense payment method'; END IF;
  PERFORM auto_post('expense:'||NEW.id||':paid:'||now_paid,NEW.brand_id,(now() AT TIME ZONE 'Asia/Kolkata')::date,NEW.created_by,'accrued_expense',account,now_paid-was);
END IF;
NEW.balance:=(total-now_paid)/100.0;
RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS protect_posted_expense ON expenses;
CREATE TRIGGER protect_posted_expense BEFORE UPDATE OR DELETE ON expenses FOR EACH ROW EXECUTE FUNCTION protect_posted_expense_fn();
COMMIT;
