# BillingAM Windows Print Agent

This agent turns the PostgreSQL-backed BillingAM print queue into physical Windows printer output. Phones/tablets/laptops only queue jobs to `192.168.1.14:3000`; they do not need printer drivers.

## 1. Server setup

Run on the BillingAM server:

```bash
npm run setup:lan
```

This generates/preserves `PRINT_AGENT_KEY` in the server `.env`. Keep this secret.

Then:

```bash
npm install
npm run build
npm start
```

## 2. Windows print PC

Install Node.js 20+ and make sure the required printers are installed in Windows.

Copy `print-agent/config.example.json` to `print-agent/config.json` and set:

- `serverUrl`: `http://192.168.1.14:3000`
- `agentId`: unique name for this PC
- `agentKey`: the server's `PRINT_AGENT_KEY`
- each `printerId`: the matching BillingAM printer ID
- `windowsPrinterName`: exact Windows printer name

Example:

```json
{
  "serverUrl": "http://192.168.1.14:3000",
  "agentId": "shop-counter-01",
  "agentKey": "...",
  "pollMs": 2000,
  "printers": [
    { "printerId": "receipt-01", "windowsPrinterName": "EPSON TM-T82", "mode": "text" }
  ]
}
```

## 3. Install as a Windows service-like scheduled task

Open PowerShell as Administrator and run:

```powershell
Set-ExecutionPolicy -Scope Process Bypass
.\install-windows.ps1
```

The agent starts at Windows boot and automatically retries after temporary network/printer failures.

## 4. Queue payloads

The agent accepts a text payload (`payload.text`, `payload.content`, or `payload.rawText`) and PDF payloads (`payload.format = "pdf"` plus base64). The API queue keeps the job until the agent reports success.

## 5. Multiple PCs

You can run multiple agents. Give each agent a unique `agentId`, and assign different `printerId` values to each PC. A printer should normally be owned by one active agent at a time.

## 6. Reliability

Jobs move through `pending -> printing -> completed` or `failed`. Stale `printing` jobs are automatically requeued after the configured timeout. Failed jobs are retried up to three attempts by the supplied agent.

## Security

Do not expose PostgreSQL port 5432 to the internet. The Windows agent communicates only with the BillingAM API on port 3000. Do not commit `print-agent/config.json` because it contains the print-agent key.

### Ready-to-run package note

The supplied final package includes a `print-agent/config.json` with the configured LAN server and the generated `PRINT_AGENT_KEY`. If you move the agent to another server, replace the key from that server's `.env`. If the `printers` array is empty, the agent automatically discovers installed Windows printers and registers any missing printers in BillingAM, so a fresh print PC can be brought online with minimal configuration.
