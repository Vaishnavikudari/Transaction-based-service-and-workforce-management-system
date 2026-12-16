import fs from "fs";
import path from "path";
import { Pool, Client, PoolConfig } from "pg";

const testEnvPath = path.resolve(__dirname, "../../.env.test");
if (fs.existsSync(testEnvPath)) {
  const content = fs.readFileSync(testEnvPath, "utf-8");
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("#") && trimmed.includes("=")) {
      const idx = trimmed.indexOf("=");
      const key = trimmed.slice(0, idx).trim();
      const val = trimmed.slice(idx + 1).trim();
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

export function getLocalTestCredentials(): { user: string; password?: string | undefined } {
  const user = process.env.TEST_DB_USER || process.env.PGUSER || "postgres";
  const password = process.env.TEST_DB_PASSWORD || process.env.PGPASSWORD;
  return { user, password };
}

export const APPROVED_TEST_TARGET = {
  host: "127.0.0.1",
  port: 5432,
  database: "swms_e2_test"
};

export function assertPreConnectionSafety(config: { host: string; port: number; database: string; ssl?: any }): void {
  if (!["127.0.0.1", "localhost", "::1"].includes(config.host)) {
    throw new Error(`SECURITY FATAL: Target host '${config.host}' is NOT a local loopback interface.`);
  }

  if (config.port !== 5432) {
    throw new Error(`SECURITY FATAL: Target port ${config.port} is NOT the approved local port 5432.`);
  }

  if (config.database !== "swms_e2_test" && config.database !== "postgres") {
    throw new Error(`SECURITY FATAL: Target database '${config.database}' is neither 'swms_e2_test' nor admin 'postgres'.`);
  }

  const configStr = JSON.stringify(config).toLowerCase();
  if (configStr.includes("neon.tech") || configStr.includes("aws") || configStr.includes("azure")) {
    throw new Error("SECURITY FATAL: Target configuration contains remote cloud indicators.");
  }
}

export async function assertEngineIsolation(client: Client | Pool, expectedDb: string = "swms_e2_test"): Promise<{ ip: string; db: string }> {
  const res = await client.query("SELECT inet_server_addr() AS ip, current_database() AS db;");
  const row = res.rows[0];
  const ip = row.ip ? String(row.ip) : "127.0.0.1";
  const db = String(row.db);

  if (!["127.0.0.1", "::1", "null"].includes(ip.toLowerCase()) && ip !== "127.0.0.1") {
    throw new Error(`SECURITY FATAL: Remote server IP detected: ${ip}. Connection immediately severed.`);
  }

  if (db !== expectedDb) {
    throw new Error(`SECURITY FATAL: Target database is '${db}', expected '${expectedDb}'. Connection immediately severed.`);
  }

  return { ip, db };
}

/**
 * Creates an isolated test connection pool specifically bound to swms_e2_test.
 */
export function createIsolatedTestPool(): Pool {
  const { user, password } = getLocalTestCredentials();

  const config: PoolConfig = {
    host: APPROVED_TEST_TARGET.host,
    port: APPROVED_TEST_TARGET.port,
    database: APPROVED_TEST_TARGET.database,
    user,
    ssl: false,
    max: 10,
    idleTimeoutMillis: 5000,
    connectionTimeoutMillis: 5000
  };
  if (password !== undefined) {
    config.password = password;
  }

  assertPreConnectionSafety(config as any);
  return new Pool(config);
}

/**
 * Inspects or safely initializes the swms_e2_test database on the local PostgreSQL 18 instance.
 */
export async function ensureIsolatedTestDatabase(): Promise<{ exists: boolean; tableCount: number; tables: string[] }> {
  const { user, password } = getLocalTestCredentials();

  const adminConfig: any = {
    host: APPROVED_TEST_TARGET.host,
    port: APPROVED_TEST_TARGET.port,
    database: "postgres",
    user,
    ssl: false,
    connectionTimeoutMillis: 5000
  };
  if (password !== undefined) {
    adminConfig.password = password;
  }

  const adminClient = new Client(adminConfig);

  assertPreConnectionSafety({
    host: APPROVED_TEST_TARGET.host,
    port: APPROVED_TEST_TARGET.port,
    database: "postgres",
    ssl: false
  });

  await adminClient.connect();
  await assertEngineIsolation(adminClient, "postgres");

  try {
    const dbCheck = await adminClient.query(
      "SELECT 1 FROM pg_database WHERE datname = $1;",
      [APPROVED_TEST_TARGET.database]
    );

    let created = false;
    if (dbCheck.rows.length === 0) {
      console.log(`[TEST_DB_SETUP] Creating isolated test database '${APPROVED_TEST_TARGET.database}' on 127.0.0.1:5432...`);
      await adminClient.query(`CREATE DATABASE "${APPROVED_TEST_TARGET.database}";`);
      created = true;
    }

    await adminClient.end();

    const testClientConfig: any = {
      host: APPROVED_TEST_TARGET.host,
      port: APPROVED_TEST_TARGET.port,
      database: APPROVED_TEST_TARGET.database,
      user,
      ssl: false,
      connectionTimeoutMillis: 5000
    };
    if (password !== undefined) {
      testClientConfig.password = password;
    }
    const testClient = new Client(testClientConfig);

    assertPreConnectionSafety({
      host: APPROVED_TEST_TARGET.host,
      port: APPROVED_TEST_TARGET.port,
      database: APPROVED_TEST_TARGET.database,
      ssl: false
    });

    await testClient.connect();
    await assertEngineIsolation(testClient, APPROVED_TEST_TARGET.database);

    const tablesRes = await testClient.query(`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name;
    `);

    const tables = tablesRes.rows.map((r) => r.table_name);
    await testClient.end();

    return {
      exists: !created,
      tableCount: tables.length,
      tables
    };
  } catch (err) {
    await adminClient.end().catch(() => {});
    throw err;
  }
}

/**
 * Provisions the baseline schema and migrations into swms_e2_test if not yet provisioned.
 */
export async function provisionIsolatedSchemaIfNeeded(testPool: Pool): Promise<void> {
  const client = await testPool.connect();
  try {
    await assertEngineIsolation(client, APPROVED_TEST_TARGET.database);

    const checkRes = await client.query(`
      SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'booking';
    `);

    if (checkRes.rows.length > 0) {
      console.log("[TEST_DB_SETUP] Schema already provisioned in swms_e2_test.");
      return;
    }

    console.log("[TEST_DB_SETUP] Provisioning isolated test schema into swms_e2_test in chronological order...");

    const migrationsDir = path.resolve(__dirname, "../../prisma/migrations");

    const initSqlPath = path.join(migrationsDir, "0_init", "migration.sql");
    console.log(" -> Applying 0_init...");
    const initSql = fs.readFileSync(initSqlPath, "utf-8");
    await client.query("BEGIN;");
    await client.query(initSql);
    await client.query("COMMIT;");

    const authSqlPath = path.join(migrationsDir, "20261123060000_add_auth_credential", "migration.sql");
    console.log(" -> Applying 20261123060000_add_auth_credential...");
    const authSql = fs.readFileSync(authSqlPath, "utf-8");
    await client.query("BEGIN;");
    await client.query(authSql);
    await client.query("COMMIT;");

    const integritySqlPath = path.join(migrationsDir, "20261125070000_add_integrity_constraints", "migration.sql");
    console.log(" -> Applying 20261125070000_add_integrity_constraints...");
    const integritySql = fs.readFileSync(integritySqlPath, "utf-8");
    await client.query(integritySql);

    const ownerPwdSqlPath = path.join(migrationsDir, "20261125162500_add_service_owner_password_hash", "migration.sql");
    if (fs.existsSync(ownerPwdSqlPath)) {
      console.log(" -> Applying 20261125162500_add_service_owner_password_hash...");
      const ownerPwdSql = fs.readFileSync(ownerPwdSqlPath, "utf-8");
      await client.query("BEGIN;");
      await client.query(ownerPwdSql);
      await client.query("COMMIT;");
    }

    const indexSqlPath = path.join(migrationsDir, "20261125230000_add_performance_indexes", "migration.sql");
    if (fs.existsSync(indexSqlPath)) {
      console.log(" -> Applying 20261125230000_add_performance_indexes...");
      const indexSql = fs.readFileSync(indexSqlPath, "utf-8");
      await client.query("BEGIN;");
      await client.query(indexSql);
      await client.query("COMMIT;");
    }

    const credLifecycleSqlPath = path.join(
      migrationsDir,
      "20261216100000_add_credential_lifecycle_and_audit",
      "migration.sql"
    );
    if (fs.existsSync(credLifecycleSqlPath)) {
      console.log(" -> Applying 20261216100000_add_credential_lifecycle_and_audit...");
      const credLifecycleSql = fs.readFileSync(credLifecycleSqlPath, "utf-8");
      await client.query("BEGIN;");
      await client.query(credLifecycleSql);
      await client.query("COMMIT;");
    }

    console.log("[TEST_DB_SETUP] Schema successfully provisioned in swms_e2_test.");
  } catch (err) {
    await client.query("ROLLBACK;").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}
