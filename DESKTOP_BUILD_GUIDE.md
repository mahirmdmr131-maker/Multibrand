# Standalone Native Desktop App Build Guide

Your project is fully configured to build native standalone desktop applications for **Windows (.exe / .msi)**, **macOS (.dmg / .app)**, and **Linux (.AppImage / .deb)** using **Electron** or **Tauri**.

---

## Option 1: Electron (Recommended for Full Hardware & POS Printer Integration)

Electron provides native thermal ESC/POS direct USB printing, camera barcode scanning, and silent spooling.

### 1. Export or Clone the Project
1. In Google AI Studio, click **Settings &rarr; Export to GitHub** or **Download ZIP**.
2. Unzip and open the folder in your local terminal (VS Code, PowerShell, or Bash).

### 2. Install Dependencies
```bash
npm install
```

### 3. Run in Desktop Development Mode
```bash
npm run electron:dev
```
*This starts both the local Vite/Express backend and launches the native Electron window.*

### 4. Build Standalone Installer / Executable
- **For Windows (`.exe` installer)**:
  ```bash
  npm run electron:build:win
  ```
- **For all platforms (current OS executable in `dist-electron/` or `release/`)**:
  ```bash
  npm run electron:build
  ```

The generated standalone installer (`.exe` on Windows, `.dmg` on Mac, `.AppImage` on Linux) will be placed in the `release/` or `dist/` directory.

---

## Option 2: Tauri (Ultra Lightweight < 15MB Native Binary)

Tauri produces high-performance, lightweight binaries utilizing Rust and native OS webviews.

### 1. Prerequisites (on your local machine)
- Install [Rust & Cargo](https://rustup.rs/)
- For Windows: C++ Build Tools (via Visual Studio Installer)
- For Linux: `libwebkit2gtk-4.1-dev`, `build-essential`, `curl`, `wget`, `file`, `libxdo-dev`, `libssl-dev`

### 2. Run in Desktop Development Mode
```bash
npm run tauri dev
```

### 3. Build Production Standalone Executable
```bash
npm run tauri:build
```
The compiled installer will be located in `src-tauri/target/release/bundle/`.

---

## Option 3: Progressive Web App (PWA) Direct Desktop Installation

If you prefer not to build binaries:
1. Open the app in **Google Chrome**, **Microsoft Edge**, or **Brave**.
2. Click the **Install App** icon in the browser address bar (or Menu &rarr; "Install A M Food Processing Manager").
3. The app will launch as an independent window with desktop shortcut, offline caching, and native notifications.
