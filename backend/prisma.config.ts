import "dotenv/config";
import { defineConfig } from "prisma/config";

const configuredUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;
const cliArgs = process.argv.slice(2);
const isGenerateOnly = cliArgs.includes("generate");

if (!configuredUrl && !isGenerateOnly) {
  throw new Error(
    "Database configuration error: DIRECT_URL or DATABASE_URL environment variable is required. Refusing to fall back to a default database."
  );
}

export default defineConfig({
  schema: "prisma/schema.prisma",

  migrations: {
    path: "prisma/migrations",
  },

  datasource: {
    url: configuredUrl || "postgresql://prisma-generate-placeholder:5432/prisma_generate_only",
  },
});
