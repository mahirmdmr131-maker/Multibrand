# AM Food Processing Manager - LAN Server Architecture Guide

This application has been upgraded to a **multi-device local LAN/Wi-Fi architecture**.

Instead of storing data only on a single browser's IndexedDB, you can now run a central server on one PC. All other PCs, tablets, and mobile devices on the same Wi-Fi network will connect to this central server via its IP address, sharing a single **PostgreSQL Database**.

---

## 1. Setting up the Central Server (Main PC)

This PC will hold the main PostgreSQL database and run the Node.js backend.

### Prerequisites
1. **Node.js** (v20+ recommended) - Download from [nodejs.org](https://nodejs.org)
2. **PostgreSQL** (v14+ recommended) - Download from [postgresql.org](https://postgresql.org/download/)

### Database Setup
1. Install PostgreSQL. During installation, remember the password you set for the default `postgres` user.
2. Open pgAdmin or `psql` and create a database named `amfood_db`:
   ```sql
   CREATE DATABASE amfood_db;
   ```

### Application Setup
1. Copy the application folder to this PC.
2. Open a terminal in the folder and install dependencies:
   ```bash
   npm install
   ```
3. Configure the `.env` file in the root folder with your PostgreSQL credentials:
   ```env
   SQL_HOST=localhost
   SQL_DB_NAME=amfood_db
   SQL_USER=postgres
   SQL_PASSWORD=your_password_here
   SQL_ADMIN_USER=postgres
   SQL_ADMIN_PASSWORD=your_password_here
   JWT_SECRET=<generated automatically by npm run setup:lan>
   ```
4. Initialize the database schema:
   ```bash
   npm run build
   npx drizzle-kit push
   ```
5. Start the central server:
   ```bash
   npm run start
   ```
   *The server will run on `http://localhost:3000` or your PC's IP address.*

### Find Your Server's IP Address
To allow other devices to connect, you need the IPv4 address of this Main PC.
- **Windows**: Open Command Prompt and type `ipconfig`. Look for the "IPv4 Address" (e.g., `192.168.1.100`).
- **Linux/Mac**: Type `ifconfig` or `ip a` in the terminal.

---

## 2. Connecting Client Devices (Tablets, Mobile, Other PCs)

Once the main server is running, you can connect to it from any device on the same Wi-Fi network.

1. Open the browser on your client device (e.g., Tablet).
2. Type the main server's IP address and port in the URL bar:
   ```text
   http://192.168.1.100:3000
   ```
3. Go to **Settings > ⚡ Cloud Sync**.
4. In the **LAN Server Architecture** section, enter the central server IP/port: `http://192.168.1.100:3000`.
5. Restart the app. The client device is now synchronized with the central server!

---

## 3. Data Migration (Important)

If you have existing data stored locally on your device:
1. Start the server and connect your client device as instructed above.
2. Go to **Settings > ⚡ Cloud Sync**.
3. Click the **Migrate Local Data to PostgreSQL Server** button.
4. All your existing products, customers, invoices, and expenses will be securely copied to the new central database without losing your local backups.

---

## 4. Backups

- The PostgreSQL database is the single source of truth. You can configure automatic pg_dump backups or use the app's manual Export tools.
- Invoice files and documents are handled seamlessly across devices on the LAN.
