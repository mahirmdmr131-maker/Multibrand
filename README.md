# AM Food Processing Manager

This repository contains a full-stack, cross-platform Point of Sale (POS) and Management system. The application can run as a web app, a local server, a Progressive Web App (PWA), a Windows Executable (.exe), or an Android App (.apk).

## Table of Contents
- [Prerequisites](#prerequisites)
- [General Setup](#general-setup)
- [Local Server & PWA Hosting](#local-server--pwa-hosting)
- [SQL Database Setup](#sql-database-setup)
- [Windows Executable (.exe) Generation](#windows-executable-exe-generation)
- [Android APK Generation](#android-apk-generation)

---

## Prerequisites

To build and run this project across all platforms, you will need:
- **Node.js**: v20.0.0 or higher.
- **Git**: For version control.
- **Java Development Kit (JDK) 17**: Required for building Android apps.
- **Android Studio**: Required for Android SDKs and emulator/APK building.
- **Rust (Optional)**: If you plan to use the Tauri build target instead of Electron.

---

## General Setup

1. Clone the repository and navigate to the root directory.
2. Install dependencies:
   ```bash
   npm install
   ```
3. Set up your `.env` file (you can also configure this dynamically in the app via the Super Admin Settings -> Secrets tab):
   ```env
   JWT_SECRET=<generated automatically by npm run setup:lan>
   # If using PostgreSQL backend via Drizzle:
   DATABASE_URL=postgresql://user:password@localhost:5432/am_manager
   ```

---

## Local Server & PWA Hosting

The application is built using Vite (React frontend) and Express (Node.js backend) which serves the PWA.

### Development Mode (Recommended for testing)
To run the local development server (with hot-module reloading and frontend/backend running together directly from source without needing a build step):
```bash
npm run dev
```
The app will be available at `http://localhost:3000`.

### Production PWA Hosting
To compile the application and run it as a standalone local production server:
1. Build the production assets:
   ```bash
   npm run build
   ```
2. Start the production Node server:
   ```bash
   npm run start
   ```
> **Note on `npm run start`:** If you download or extract a fresh copy of the project, you must run `npm run build` once before `npm run start` so the bundled `dist/server.cjs` and frontend files are generated. We have also included an automatic `prestart` check that will build the project if `dist/` is missing.

This will host your PWA on `http://localhost:3000`. Users on the same Local Area Network (LAN) can access the app by navigating to your computer's IP address (e.g., `http://192.168.1.100:3000`).

---

## SQL Database Setup

This application utilizes a hybrid storage architecture:

### 1. Frontend Offline SQLite (Built-in)
The web client includes an offline-first SQLite database running entirely in the browser memory using WebAssembly (`sql.js`). 
- **No setup is required** for this. It initializes automatically on load and caches encrypted data to your browser's local storage.

### 2. Backend PostgreSQL (Via Drizzle ORM)
If you are deploying a centralized backend for multiple LAN clients to sync with, configure the PostgreSQL database:
1. Ensure PostgreSQL is installed and running on your host machine.
2. Add the `DATABASE_URL` to your `.env` file.
3. Push the schema to the database using Drizzle Kit:
   ```bash
   npx drizzle-kit push
   ```

---

## Windows Executable (.exe) Generation

The project is configured with **Electron** to package the app into a standalone desktop application.

To build the `.exe` for Windows:
1. Ensure all standard dependencies are installed (`npm install`).
2. Run the Windows build command:
   ```bash
   npm run electron:build:win
   ```
3. Once the build finishes, your executable file will be located in the `dist/` or `release/` output folder (as configured by `electron-builder.json`).

*(Alternative: You can also build via Tauri using `npm run tauri:build` if you have Rust installed).*

---

## Android APK Generation

The project uses **Capacitor** to bridge the web app to a native Android application.

### Setup Android Studio
1. Install Android Studio and ensure the Android SDK is configured.
2. Install Capacitor globally (optional but helpful): `npm install -g @capacitor/cli`

### Build Instructions
1. Build the web assets and sync them to the Android folder:
   ```bash
   npm run cap:sync
   ```
   *(Or use `npm run android:sync`)*
2. To open the project in Android Studio (useful for visual building, signing, or running on an emulator):
   ```bash
   npm run cap:open
   ```
3. **To build a Debug APK via command line:**
   ```bash
   npm run cap:build:apk
   ```
   *(Or `npm run android:build:debug`)*. The output APK will be in `android/app/build/outputs/apk/debug/`.
4. **To build a Release APK:**
   ```bash
   npm run android:build:release
   ```
   The release APK will be in `android/app/build/outputs/apk/release/` (you will need to sign this APK via Android Studio for the Google Play Store).

## Local host configuration

- PWA/API server: `http://192.168.1.14:3000`
- PostgreSQL host: `localhost`
- PostgreSQL port: `5432`

Configure the database credentials using `.env`.

## Telegram OTP

The password-recovery OTP flow uses a server-side Telegram bot. Configure `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in `.env`; never place the bot token in frontend code. See `TELEGRAM_OTP_SETUP.md`.
