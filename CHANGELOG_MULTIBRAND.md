# Multi-Brand Upgrade Changelog (BillingAM)

## Added
- **Database & Migrations**: Added `migrations/011_multibrand_complete.sql` and `migrations/011_multibrand_complete.rollback.sql`, extended Drizzle schema (`src/db/schema.ts`), and upgraded the dual-mode offline in-memory store (`src/db/index.ts`).
- **Super Admin Brand Management**: Full CRUD, status lifecycle (active / inactive / archived), logo / UPI QR / authorized signature uploads, legal entity & optional GSTIN/FSSAI/bank details, independent FY-based invoice prefix & sequence configuration (`components/BrandSettings.tsx`).
- **Global Brand Selector**: Header brand switcher (`src/context/BrandContext.tsx`) scoping Dashboard, Products, Inventory, and Invoices across `All Brands` or any accessible brand.
- **Product Master Governance**: Extended product fields (SKU, category, description, purchase/retail/wholesale prices, HSN/SAC, tax rate, image, active/archived), Super Admin-only brand transfer and CSV/JSON bulk import modals (`components/Products.tsx`), and strict backend `403` enforcement.
- **Automatic Brand-Based Billing & Mixed-Brand Checkout**: Cart automatically detects brand identity from selected products with zero manual brand selection, splits mixed-brand carts into independent sequential FY-numbered brand invoices, detects differing legal entities/bank accounts (`409 SEPARATE_PAYMENT_REQUIRED`), supports per-brand payment allocations, and prints a Consolidated Payment Summary explicitly labeled **NOT A TAX INVOICE** (`components/Sales.tsx`, `components/Invoices.tsx`).
- **Brand Finance & Compliance**: Tabbed console (`components/BrandFinance.tsx`) for brand accounts, shared expense allocation (`equal`, `percentage`, `sales`, `custom`), journal & trial balance, receipts/returns/refunds, GST tax register grouped by legal entity/GSTIN, bank matching, local server SHA-256 backups, and protected Super Admin reset.
- **Inventory Movements & Inter-Brand Transfers**: Added `/api/inventory/movements`, `/api/inventory/adjust`, and `/api/inventory/transfer` plus UI history & transfer controls (`components/Inventory.tsx`) that preserve product master `brandId`.
- **Append-Only Audit Logs**: Added `src/routes/audit.ts` with secret/token redaction and immutable database trigger; `PUT`/`DELETE` on `/api/audit-logs` return `403`. Upgraded `components/AuditLogViewer.tsx` to load immutable server logs.
- **User-to-Brand Access Control**: Added Super Admin brand assignment modal and lock badges for Super Admin-only permissions in `components/AccessControl.tsx`.

## Security Hardening
- Removed hardcoded bypass login/recovery codes from `components/Login.tsx`.
- Disabled `/api/secrets` read/write endpoints (`403 Forbidden`).
- Protected `/api/postgres-status`, `/api/postgres-test`, `/api/business-settings`, `/api/business/logo`, `/api/upload`, and all brand/product/finance/backup/reset endpoints with server-side JWT + Super Admin authorization.
- Replaced native `window.alert`, `window.confirm`, `window.prompt`, and `window.open` calls across updated components with inline notices and confirmation modals.

## Changed
- Moved `BrandFinance` out of `NavigationTab.Reports` into its own Super Admin-only `NavigationTab.BrandFinance` route, and added `NavigationTab.Brands`.
- Replaced destructive invoice deletion with non-destructive cancellation reversal (`/api/sales/:id/cancel`).
