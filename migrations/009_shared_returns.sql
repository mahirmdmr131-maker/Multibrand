BEGIN;
-- Shared costs are accrued, not assumed paid.
CREATE OR REPLACE FUNCTION post_shared_cost() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE g shared_expense_groups%ROWTYPE;
BEGIN
SELECT * INTO STRICT g FROM shared_expense_groups WHERE id=NEW.group_id;
PERFORM auto_post('shared:'||NEW.group_id||':'||NEW.brand_id,NEW.brand_id,g.created_at::date,g.actor,'expense','accrued_expense',NEW.amount_paise);
RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS shared_cost_post ON shared_expense_allocations;
CREATE TRIGGER shared_cost_post AFTER INSERT ON shared_expense_allocations FOR EACH ROW EXECUTE FUNCTION post_shared_cost();
-- Reverse original line tax using cumulative quantities, preserving rounding.
CREATE OR REPLACE FUNCTION post_return_tax() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE s sales%ROWTYPE; l jsonb; item jsonb; idx integer; q numeric; prior numeric; tax bigint:=0; line_tax bigint;
BEGIN
IF NEW.kind <> 'return' THEN RETURN NEW; END IF;
SELECT * INTO STRICT s FROM sales WHERE id=NEW.sale_id FOR UPDATE;
IF NOT EXISTS(SELECT 1 FROM accounting_journal WHERE id='auto:sale:'||s.id||':net') THEN RETURN NEW; END IF;
FOR l IN SELECT value FROM jsonb_array_elements(NEW.details->'lines') LOOP
idx:=(l->>'index')::integer; item:=s.items::jsonb->idx; q:=(l->>'quantity')::numeric;
IF item->>'taxAmount' IS NULL OR (item->>'quantity')::numeric<=0 THEN RAISE EXCEPTION 'Original tax snapshot missing'; END IF;
SELECT coalesce(sum((v->>'quantity')::numeric),0) INTO prior FROM invoice_adjustments a CROSS JOIN LATERAL jsonb_array_elements(a.details->'lines') v WHERE a.sale_id=s.id AND a.kind='return' AND a.id<>NEW.id AND (v->>'index')::integer=idx;
line_tax:=round((item->>'taxAmount')::numeric*100);
tax:=tax+round(line_tax*(prior+q)/(item->>'quantity')::numeric)-round(line_tax*prior/(item->>'quantity')::numeric);
END LOOP;
IF tax<0 OR tax>NEW.amount_paise THEN RAISE EXCEPTION 'Invalid return tax'; END IF;
PERFORM auto_post('return:'||NEW.id||':net',s.brand_id,NEW.created_at::date,NEW.actor,'sales','receivable',NEW.amount_paise-tax);
PERFORM auto_post('return:'||NEW.id||':tax',s.brand_id,NEW.created_at::date,NEW.actor,'tax','receivable',tax);
RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS return_tax_post ON invoice_adjustments;
CREATE TRIGGER return_tax_post AFTER INSERT ON invoice_adjustments FOR EACH ROW EXECUTE FUNCTION post_return_tax();
COMMIT;
