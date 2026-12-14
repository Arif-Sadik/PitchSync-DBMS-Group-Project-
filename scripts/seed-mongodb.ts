import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { loadFailoverConfig, redactUri, resolveMongoUri } from "../src/lib/db/failover/config";
import { ensureMongoIndexes, MongoDataStore } from "../src/lib/db/failover/mongo-store";
import { parseDefaultSeedFiles } from "../src/lib/db/failover/seed-parser";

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
  const dryRun = process.argv.includes("--dry-run");
  const parsed = await parseDefaultSeedFiles(process.cwd());

  console.info(`Parsed ${parsed.totalRows} seed rows across ${Object.keys(parsed.countsByTable).length} tables:`);
  for (const [table, count] of Object.entries(parsed.countsByTable).sort(([a], [b]) => a.localeCompare(b))) {
    console.info(`  - ${table}: ${count}`);
  }

  if (dryRun) {
    console.info("Dry run complete; no MongoDB writes executed.");
    return;
  }

  const config = loadFailoverConfig();
  const uri = resolveMongoUri(config.mongo.uri, config.mongo.password);
  console.info(`Connecting to MongoDB (${redactUri(uri)}, db=${config.mongo.dbName})...`);

  const store = MongoDataStore.fromConfig(config);
  try {
    await store.ping(config.health.timeoutMs);
    const db = await store.getDb();
    await ensureMongoIndexes(db);

    const chunkSize = 50;
    for (let i = 0; i < parsed.ops.length; i += chunkSize) {
      await store.applyBatch(parsed.ops.slice(i, i + chunkSize));
    }

    console.info(`Seeded ${parsed.totalRows} documents into MongoDB "${config.mongo.dbName}" successfully.`);
  } finally {
    await store.close();
  }
}

main().catch((error) => {
  console.error("MongoDB seed failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
