import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { getFailoverCoordinator, getSharedMongoStore, getSharedOracleStore } from "../src/lib/db/failover";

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
  const targetArg = process.argv.find((arg) => arg === "oracle" || arg === "mongo") as "oracle" | "mongo" | undefined;
  const coordinator = await getFailoverCoordinator();
  try {
    const result = await coordinator.syncNow(targetArg);
    console.info("Sync report:", JSON.stringify(result, null, 2));
    console.info("Journal stats:", JSON.stringify(coordinator.getStatus(), null, 2));
  } finally {
    await coordinator.close();
    await getSharedOracleStore().close();
    await getSharedMongoStore(coordinator.config).close();
  }
}

main().catch((error) => {
  console.error("Deferred sync failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
