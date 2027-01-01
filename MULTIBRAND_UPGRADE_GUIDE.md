# Multi-Brand Business Management Upgrade Guide (BillingAM)

## Architecture Overview
BillingAM runs as a single centralized web application backed by an Express API server (`server.ts`) and PostgreSQL (`am_manager` on port `5432` by default). It supports unlimited dynamic brands operating under a single legal entity or separate legal entities/GSTINs, without hardcoding brand names or creating separate apps per brand.

- **Default LAN Server**: `192.168.1.14:3000` (Express API + built React SPA)
- **PostgreSQL Database**: `am_manager` (port `5432`)
- **Preview Fallback**: When `DATABASE_URL` / `PG*` env vars are not configured, the server starts with an offline in-memory Drizzle store pre-seeded with the default `amfp` brand so previews and API smoke tests run without PostgreSQL. **Note**: in-memory data resets on every server restart; production deployments must use PostgreSQL.

## Database Migration & Rollback
Apply the additive, idempotent upgrade migration on PostgreSQL:

```bash
psql "$DATABASE_URL" -f migrations/011_multibrand_complete.sql
```

Rollback (preserves core `sales`, `products`, and `users` tables):

```bash
psql "$DATABASE_URL" -f migrations/011_multibrand_complete.rollback.sql
```

What `011_multibrand_complete.sql` adds:
- `legal_entities` table and `brands.legal_entity_id`, `brands.status`, timestamps
- Extended `products` master columns (`sku`, `category`, `description`, `purchase_price`, `retail_price`, `is_active`, `is_archived`)
- `checkout_groups` and `payment_allocations` for mixed-brand single checkout
- `sales.status`, `sales.cancelled_at`, `sales.cancelled_reason`, `sales.checkout_id`
- `stock_movements` and `inventory_transfers`
- Append-only `audit_logs` with trigger `audit_logs_immutable` blocking `UPDATE` and `DELETE`
- `invoice_adjustments` supporting `'receipt'`, `'return'`, `'refund'`, and `'cancellation'`
- `schema_migrations` version tracking

## Role & Permission Matrix
- **Super Admin Only (HTTP 403 enforced server-side & hidden in UI)**:
  - Brand Management (create, edit, activate, deactivate, archive, delete empty brands)
  - Product Master Management (create, edit, delete, archive, activate/deactivate, brand transfer, bulk update, CSV/JSON import)
  - User-to-Brand Access assignment
  - Brand Finance mutations (shared expense allocation, journal entries, bank reconciliation, receipts/returns/refunds, invoice cancellation reversals)
  - Backups & Protected Data Reset (requires password re-authentication + confirmation phrase + automatic pre-reset SHA-256 snapshot)
- **Admins / Managers / Employees**:
  - May only view, search, scan barcodes, bill, and perform authorized stock adjustments/transfers and purchases for their assigned brands.
  - All product master and brand mutations return `HTTP 403 Forbidden`.

## Platform Build Steps
- **Web Production Build**: `npm run build` then `npm start` (`node server.ts`).
- **Desktop (Electron / Tauri)**: See `DESKTOP_BUILD_GUIDE.md`. Point the client server URL to `http://192.168.1.14:3000`.
- **Android (Capacitor)**: See `ANDROID_STUDIO_GUIDE.md`. Run `npm run build && npx cap sync android`, then build in Android Studio.
- **Windows Print Agent**: See `WINDOWS_PRINT_AGENT.md`. Keep `PRINT_QUEUE_GUIDE.md` setup pointed at the centralized Express server.

## Security Notes
- Never expose `JWT_SECRET` or database credentials in client bundles or `.env.example`.
- All `/api/secrets` endpoints are disabled (`403 Forbidden`).
- Local server backups store SHA-256 checksums and enforce `path.resolve` + `path.sep` traversal guards.
- Issued tax invoices are never hard-deleted; cancellations are recorded as non-destructive reversals that restore stock and log to the append-only audit trail.
