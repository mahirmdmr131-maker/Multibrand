# BillingAM LAN deployment

## Target host
- PWA/API: http://192.168.1.14:3000
- PostgreSQL: 192.168.1.14:5432

## Backend environment
Copy `.env.example` to `.env` and set the real PostgreSQL password:
```env
PORT=3000
HOST=0.0.0.0
SQL_HOST=192.168.1.14
SQL_PORT=5432
SQL_DB_NAME=am_manager
SQL_USER=postgres
SQL_PASSWORD=YOUR_REAL_PASSWORD
```

The API server already listens on `0.0.0.0:3000`, which makes it reachable from other LAN devices.

## PWA/API client
`services/apiService.ts` now defaults to `http://192.168.1.14:3000`.
If the PWA is opened directly from the LAN server, it automatically uses the current origin instead.

## PostgreSQL
PostgreSQL must be running on 192.168.1.14:5432 and the database/user must exist. If PostgreSQL is configured to accept only localhost connections, update `postgresql.conf`/`pg_hba.conf` accordingly and restart PostgreSQL.

## Build
```bash
npm install
npm run build
npm start
```

Then open:
http://192.168.1.14:3000
