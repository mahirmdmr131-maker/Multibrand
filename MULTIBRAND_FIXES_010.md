# Fixes and brand settings
1. Back up (pg_dump). Test on a restored copy. Apply unapplied migrations in order, ending with 008, 009, 010; run 008 and 010 with writers stopped.
2. Rebuild web/desktop/Android.
Fixed: paid amount rounding; later payments on posted expenses; silent save/delete failures; return quantity rounding.
Added: brand create/edit screen with logo upload, brand accounts table, logo on the Invoices print header.
Not done: atomic purchase+stock+supplier save; logo on raw thermal (ESC/POS) printing; purchase returns, COGS.
Not tested: no PostgreSQL run or full build; syntax check only.
