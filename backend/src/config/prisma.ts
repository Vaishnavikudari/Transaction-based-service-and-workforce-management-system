import dotenv from "dotenv";
import path from "path";

// Load .env from backend directory regardless of current working directory
dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config(); // fallback

import { PrismaClient } from "../../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is missing in the .env file");
}

// Clean connection URL to allow explicit SSL bypass for cloud PostgreSQL on Windows
const cleanUrl = new URL(connectionString);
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
