BEGIN;
ALTER TABLE sales ALTER COLUMN sub_total TYPE double precision USING sub_total::text::double precision, ALTER COLUMN tax_amount TYPE double precision USING tax_amount::text::double precision, ALTER COLUMN discount_amount TYPE double precision USING discount_amount::text::double precision, ALTER COLUMN total_amount TYPE double precision USING total_amount::text::double precision, ALTER COLUMN amount_paid TYPE double precision USING amount_paid::text::double precision;
ALTER TABLE customers ALTER COLUMN pending_balance TYPE double precision USING pending_balance::text::double precision;
ALTER TABLE expenses ALTER COLUMN amount TYPE double precision USING amount::text::double precision;
ALTER TABLE purchases ALTER COLUMN total_amount TYPE double precision USING total_amount::text::double precision;
COMMIT;
