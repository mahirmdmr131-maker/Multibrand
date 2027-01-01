# Android Studio Standalone App Guide (Android 14 & 15 / API 34 & 35)

This guide explains how to open, build, and deploy **AM MANAGER** as a standalone native Android application using **Android Studio**.

---

## 1. Prerequisites

- **Android Studio**: Ladybug (2024.2+), Koala, or newer.
- **JDK**: Java 17 or Java 21 (bundled with Android Studio).
- **Android SDK**: API Level 34 (Android 14) or API Level 35 (Android 15).
- **Node.js**: v18+ and npm.

---

## 2. Preparing the Web Build & Syncing Assets

Before opening or building in Android Studio, ensure the web app is built and synced to the Android native assets:

```bash
npm run android:sync
```

*(This command builds the optimized production bundle with Vite and copies all assets into `android/app/src/main/assets/public`)*.

---

## 3. Opening the Project in Android Studio

1. Launch **Android Studio**.
2. Click **Open** (or `File > Open...`).
3. Select the **`android`** folder located inside this project root:
   ```
   /path-to-project/android
   ```
4. Click **OK**.
5. Allow Android Studio to complete the initial **Gradle Sync**.

---

## 4. Running the Standalone App

### On a Physical Device or Emulator:
1. Connect your Android phone via USB (with **USB Debugging** enabled in Developer Options) or start an **Android Virtual Device (AVD)** running Android 14 or 15.
2. In Android Studio, select **`app`** in the run configuration dropdown at the top toolbar.
3. Click the green **Run (▶)** button or press `Shift + F10`.
4. The standalone native APK will install and launch on your device.

---

## 5. Generating Standalone APK / Release AAB (Google Play)

### Method A: Direct Command Line (Quick APK)
From the project root:
```bash
# Debug APK:
npm run android:build:debug

# Release APK:
npm run android:build:release
```
The generated APK will be located at:
- `android/app/build/outputs/apk/debug/app-debug.apk`
- `android/app/build/outputs/apk/release/app-release-unsigned.apk`

### Method B: Using Android Studio UI (Signed APK / App Bundle)
1. Go to **Build > Generate Signed Bundle / APK...** in the top menu.
2. Choose **Android App Bundle** (for Google Play Store) or **APK** (for direct offline install).
3. Select your Keystore credentials (or create a new keystore).
4. Choose the **release** build variant and check **V1 & V2 / V3 Full Signature**.
5. Click **Finish**. Your standalone APK / AAB is ready for distribution.

---

## 6. Built-in Native Device Features Supported

- **Offline Standalone Execution**: All assets and database schemas are stored locally in the APK bundle.
- **Biometric Authentication**: Native fingerprint / face unlock support via `@aparajita/capacitor-biometric-auth`.
- **Bluetooth & USB Thermal Printing**: ESC/POS thermal receipt printing for 58mm and 80mm printers.
- **Barcode & QR Code Scanner**: High-speed camera scanner with permission lifecycle management.
- **Local File Management**: Secure invoice PDF and Excel report saving using `@capacitor/filesystem` and Android 13/14/15 scoped storage.
- **Predictive Back Gesture**: Fully enabled via `android:enableOnBackInvokedCallback="true"`.
