# Logo storage

The business logo is stored permanently in PostgreSQL.

Primary storage:
- table: `business_settings`
- row: `id = default`
- field inside JSONB `data`: `logo`

The API also exposes:
- GET `/api/business/logo`
- POST `/api/business/logo`

The existing full business-settings synchronization continues to include `business.logo`.
