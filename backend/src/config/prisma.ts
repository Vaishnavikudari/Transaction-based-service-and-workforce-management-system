import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config();

import { PrismaClient } from "../../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL?.trim();

if (!connectionString) {
  throw new Error(
    "Missing DATABASE_URL. Copy backend/.env.example to backend/.env, configure DATABASE_URL and JWT_SECRET (>= 32 chars), then run `npx prisma migrate deploy`."
  );
}

let cleanUrl: URL;
try {
  cleanUrl = new URL(connectionString);
} catch {
  throw new Error("Invalid DATABASE_URL format in backend/.env. Expected a valid PostgreSQL connection URI.");
}
cleanUrl.searchParams.delete("sslmode");

const isLocalDatabase =
  cleanUrl.hostname === "localhost" ||
  cleanUrl.hostname === "127.0.0.1";

export const pool = new Pool({
  connectionString: cleanUrl.toString(),
  ssl: isLocalDatabase
    ? false
    : {
      rejectUnauthorized: false,
    },
});

const adapter = new PrismaPg(pool);

export const prisma = new PrismaClient({
  adapter,
});
