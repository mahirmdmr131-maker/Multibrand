# Production LAN Setup

Server: `192.168.1.14`
PWA/API: `http://192.168.1.14:3000`
PostgreSQL: `192.168.1.14:5432`

1. Install Node.js 20+ and PostgreSQL.
2. Create database `am_manager`.
3. Run `npm install`.
4. Run `npm run setup:lan` and enter the PostgreSQL password.
5. Run `npm run build`, then `npm start`.
6. Open `http://192.168.1.14:3000` from LAN devices.
7. Allow TCP 3000 through the private Windows firewall. Do not expose PostgreSQL 5432 to the internet.
8. Check `http://192.168.1.14:3000/api/health`.

Telegram OTP is preconfigured in the server `.env`. Keep this ZIP private because it contains the bot credential. If the credential is ever exposed publicly, revoke it with BotFather and replace it.

## Telegram OTP

Password-reset OTPs can be delivered through a Telegram bot. See `TELEGRAM_OTP_SETUP.md`.
Run `npm run setup:lan` and provide the Telegram bot token and receiving chat ID, or set `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `.env` manually.
