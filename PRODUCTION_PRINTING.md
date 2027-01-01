# Production LAN Printing

## Architecture

`Phone/Tablet/Laptop -> http://192.168.1.14:3000 -> PostgreSQL print_jobs -> Windows Print Agent -> Windows printer`

Clients do not need printer drivers. The Windows print PC needs the normal Windows printer driver.

## Server

1. Run `npm run setup:lan` once.
2. Ensure `.env` contains `PRINT_AGENT_KEY`.
3. Run `npm install`, `npm run build`, `npm start`.
4. In BillingAM Print Queue settings, add each printer using the exact Windows printer name. Make one printer default if desired.

## Windows agent

1. Install Node.js 20+.
2. Ensure the printer is visible under Windows Settings / Printers & scanners.
3. Open PowerShell in `print-agent`.
4. Run `Set-ExecutionPolicy -Scope Process Bypass`.
5. Run `./install-windows.ps1`.
6. The agent starts at the user's Windows logon and polls every 2 seconds.

If `config.json` has no printer mappings, the agent discovers installed Windows printers and registers missing printers in BillingAM automatically. For a guaranteed mapping, populate the `printers` array.

## Queue lifecycle

`pending -> printing -> completed`

On an error: `printing -> pending` for the first three attempts, then `failed`.
Stale `printing` jobs are requeued after 10 minutes.

## Multi-PC

Use one agent per Windows print PC. Give each a unique `agentId`. Assign each server printer to only one active agent unless you intentionally want redundant agents.

## Security

- Keep PostgreSQL 5432 off the public internet.
- Keep `PRINT_AGENT_KEY`, JWT secret, and Telegram token private.
- Do not commit `print-agent/config.json` or `.env` to source control.
