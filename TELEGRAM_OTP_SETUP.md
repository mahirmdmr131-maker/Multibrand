# Telegram OTP setup

BillingAM password-reset OTPs are generated and verified by the LAN server and delivered through a Telegram bot. The OTP is never returned to the browser.

## 1. Create the bot
1. Open Telegram and message `@BotFather`.
2. Run `/newbot`.
3. Choose a bot name and username.
4. Copy the bot token into `TELEGRAM_BOT_TOKEN` in the server `.env`.

## 2. Get the receiving chat ID
1. Open the new bot in Telegram.
2. Press **Start** and send it a message such as `hello`.
3. Obtain your numeric chat ID using a trusted Telegram bot/API method, or your organization's existing Telegram tooling.
4. Put that numeric value in `TELEGRAM_CHAT_ID`.

## 3. Configure the server
Run `npm run setup:lan` and enter the bot token and chat ID when prompted, or edit `.env` directly:

```text
TELEGRAM_BOT_TOKEN=123456:replace-with-your-token
TELEGRAM_CHAT_ID=123456789
```

Restart the server after changing `.env`.

## Security
- Never put the bot token in React/Vite code, `apiService.ts`, or the PWA bundle.
- Do not commit `.env` to source control.
- OTPs expire after 5 minutes.
- OTP resend is rate-limited to 30 seconds.
- Verification is limited to 5 failed attempts per issued code.
- Telegram must be reachable from the BillingAM server.

## Important limitation
This configuration sends OTPs to the single `TELEGRAM_CHAT_ID` configured on the server. It is intended for an owner/admin recovery workflow. If you need each employee to receive OTPs in their own Telegram account, the user model should store a Telegram chat ID per employee and the recovery endpoint should resolve that ID server-side.
