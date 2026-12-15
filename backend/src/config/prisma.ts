import dotenv from "dotenv";
import path from "path";

dotenv.config({ path: path.resolve(__dirname, "../../.env") });
dotenv.config();

import { PrismaClient } from "../../generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error("DATABASE_URL is missing in the .env file");
}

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
