import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import bcrypt from "bcryptjs";

import { loadFailoverConfig, redactUri, resolveMongoUri } from "../src/lib/db/failover/config";
import { MongoDataStore } from "../src/lib/db/failover/mongo-store";

const DEMO_ACCOUNTS = [
  ["Super Administrator", "superadmin"],
  ["Cricket Board Administrator", "boardadmin"],
  ["Team Performance Manager", "performancemanager"],
  ["Match Official", "matchofficial"],
  ["Integrity & Compliance Officer (Manager)", "integrity1"],
  ["Integrity & Compliance Officer (Investigator)", "integrity2"],
  ["Player 1", "player1"],
  ["Player 2", "player2"],
] as const;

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
  const config = loadFailoverConfig();
  const uri = resolveMongoUri(config.mongo.uri, config.mongo.password);
  console.info(`Activating local demo accounts in MongoDB (${redactUri(uri)}, db=${config.mongo.dbName})...`);

  const store = MongoDataStore.fromConfig(config);
  try {
    await store.ping(config.health.timeoutMs);
    const db = await store.getDb();
    const col = db.collection("user_account");

    let activated = 0;
    for (const [label, username] of DEMO_ACCOUNTS) {
      const password = `p${username}`;
      const passwordHash = await bcrypt.hash(password, 12);
      const res = await col.updateOne(
        { username },
        { $set: { password_hash: passwordHash, account_status: "ACTIVE", is_deleted: 0 } },
      );
      if (res.matchedCount !== 1) {
        throw new Error(`Expected MongoDB user_account "${username}" (${label}) to exist. Run npm run mongo:seed first.`);
      }
      activated += 1;
      console.info(`  - Activated ${username} (${label})`);
    }

    console.info(`Activated ${activated} demo accounts in MongoDB "${config.mongo.dbName}" successfully.`);
  } finally {
    await store.close();
  }
}

main().catch((error) => {
  console.error("MongoDB account activation failed:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
