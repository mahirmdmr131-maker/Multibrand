# Fixes (untested against a live database)
Back up, then apply migrations 001-004 in order. Rebuild the Android app. Revoke the old NVIDIA key and set NVIDIA_API_KEY.
Assign employees their brands before use. Only Super Admin gets live updates, discounts and price changes.

## Second update
Login lockout (5 tries, 15 min), locked checkout invoices, password and server-side pre-backup (backups/) for brand reset/restore. The older Settings reset has neither.
