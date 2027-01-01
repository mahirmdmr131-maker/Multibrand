# Super Admin Data Reset

The Settings → App → Super Admin Danger Zone contains a destructive reset control visible only to a logged-in `super_admin`.

The server endpoint is additionally protected by a strict JWT check and verifies the current PostgreSQL user is an active, unlocked `super_admin`; LAN guest fallback is not accepted.

## Reset categories
- **Bills & Invoices**: deletes all `sales` and related `settlements` records and clears customer pending balances.
- **Expenses**: deletes all `expenses` records.
- **Stock / Products**: deletes all `products` records, including the product catalog and stock fields.

The reset requires the exact confirmation text `RESET ALL`. The operation runs in a PostgreSQL transaction so a database error prevents a partial commit.

> Back up PostgreSQL before using this control. The operation is permanent.


### Selected component reset
The Super Admin can select any combination of Bills & Invoices, Expenses, and Stock / Products. Unselected components are left untouched. The UI defaults to no selection and requires typing `RESET SELECTED`. `Select All` is available when a full reset is intended.
