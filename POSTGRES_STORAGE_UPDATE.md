# BillingAM PostgreSQL storage update

This build moves the following persistent data to the local PostgreSQL server:

- Business/company profile and logo (`business_settings` JSONB)
- Users and user profile fields
- Login credentials (passwords are bcrypt-hashed server-side)
- Roles and permissions (`roles`)
- Existing products, customers, sales/invoices, expenses, suppliers, purchases, settlements and future orders remain PostgreSQL-backed.

## Apply database schema
Run from the project root:

```bash
npm install
npx drizzle-kit push
```

## Run

```bash
npm run dev
```

The browser/PWA clients should connect to the BillingAM server on the main PC over the LAN. PostgreSQL itself should remain accessible only to the server PC; clients should use the API rather than connecting directly to port 5432.

## Important

LocalStorage/IndexedDB/SQLite are retained as a cache/fallback for app state, but user password hashes are deliberately removed before local persistence. Login uses the PostgreSQL API and will not authenticate against the local user list.
