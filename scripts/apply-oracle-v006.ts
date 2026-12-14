import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { OracleDataStore } from "../src/lib/db/failover/oracle-store";

function loadEnvFiles(): void {
  for (const filename of [".env", ".env.local"]) {
    const filePath = resolve(process.cwd(), filename);
    if (!existsSync(filePath)) continue;
    const raw = readFileSync(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }
}

async function main(): Promise<void> {
  loadEnvFiles();
  const sqlPath = resolve(process.cwd(), "database/migrations/V006__identity_by_default.sql");
  const rawSql = await readFile(sqlPath, "utf8");

  const statements = rawSql
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith("--"))
    .join("\n")
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean);

  const store = new OracleDataStore();
  try {
    await store.ping(5000);
    await store.withConnection(async (connection) => {
      for (const stmt of statements) {
        try {
          await connection.execute(stmt);
          console.info(`Applied: ${stmt}`);
        } catch (error) {
          const msg = error instanceof Error ? error.message : String(error);
          // ORA-30673: column to be modified is not an identity column (or already altered cleanly)
          if (msg.includes("ORA-30673")) {
            console.info(`Skipped (already compatible): ${stmt}`);
          } else {
            throw error;
          }
        }
      }
      await connection.commit();
    });
    console.info(`V006 identity migration complete (${statements.length} statements checked).`);
  } finally {
    await store.close();
  }
}

main().catch((error) => {
  console.error("Oracle V006 migration failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
