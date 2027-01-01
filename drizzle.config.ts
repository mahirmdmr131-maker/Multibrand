import { defineConfig } from "drizzle-kit";
import * as dotenv from "dotenv";

dotenv.config();

const sqlHost = process.env.SQL_HOST || 'localhost';
const sqlPort = parseInt(process.env.SQL_PORT || '5432');
const sqlDbName = process.env.SQL_DB_NAME || 'am_manager';
const user = process.env.SQL_USER || 'postgres';
const password = process.env.SQL_PASSWORD;

if (!password) {
  console.warn("⚠️ Warning: SQL_PASSWORD environment variable is missing.");
}

export default defineConfig({
  schema: "./src/db/schema.ts",
  out: "./drizzle",
  dialect: "postgresql",
  schemaFilter: ["public"],
  dbCredentials: {
    host: sqlHost,
    port: sqlPort,
    user: user,
    password: password || '',
    database: sqlDbName,
    ssl: false,
  },
  verbose: true,
});
