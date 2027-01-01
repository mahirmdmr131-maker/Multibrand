# Central PostgreSQL Print Queue

## Architecture
Any BillingAM client queues a document with `queuePrintJobToServer`. PostgreSQL stores the job. A small print agent running on the computer connected to a physical printer polls `POST /api/print-jobs/claim`, prints the returned payload, then calls `/complete` or `/failed`.

## Multiple printers
Create printers with `POST /api/printers`. Each agent uses one `printerId`, so a receipt printer, A4 invoice printer, and kitchen printer can run independently.

## Print agent loop
1. `claimNextPrintJob(printerId, agentId)` every 1-3 seconds.
2. If no job is returned, wait.
3. Render/print `job.payload`.
4. On success call `completePrintJob(job.id)`.
5. On error call `failPrintJob(job.id, message, true/false)`.

The browser/PWA queues jobs only; actual silent printing must be performed by an installed agent or a device with direct printer access.

## Windows Print Agent

For true multi-device printing, use the included `print-agent` folder and `WINDOWS_PRINT_AGENT.md`. Client devices queue jobs to the central API at `192.168.1.14:3000`; a Windows PC with the printer installed claims and prints the jobs. This avoids requiring printer drivers on phones/tablets.
