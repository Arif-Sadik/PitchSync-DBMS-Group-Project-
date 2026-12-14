import { z } from "zod";

const bool = (fallback: boolean) =>
  z
    .enum(["true", "false", "1", "0", "yes", "no"])
    .optional()
    .transform((value) => (value === undefined ? fallback : ["true", "1", "yes"].includes(value)));

const int = (fallback: number, min = 0) =>
  z.coerce.number().int().min(min).default(fallback);

const environmentSchema = z.object({
  FAILOVER_ENABLED: bool(false),
  FAILOVER_TEMP_DIR: z.string().trim().min(1).optional(),

  FAILOVER_HEALTH_TIMEOUT_MS: int(3000, 100),
  FAILOVER_HEALTH_INTERVAL_MS: int(5000, 0),

  FAILOVER_SYNC_INTERVAL_MS: int(10_000, 500),
  FAILOVER_SYNC_BATCH_SIZE: int(50, 1),
  FAILOVER_SYNC_MAX_ATTEMPTS: int(8, 1),
  FAILOVER_SYNC_BACKOFF_BASE_MS: int(1000, 0),
  FAILOVER_SYNC_BACKOFF_MAX_MS: int(60_000, 0),
  FAILOVER_JOURNAL_RETENTION_MS: int(86_400_000, 0),

  FAILOVER_READ_AFTER_SYNC: bool(true),
  FAILOVER_RECOVERY_DRAIN_WAIT_MS: int(3000, 0),

  MONGODB_URI: z.string().trim().optional(),
  MONGODB_PASSWORD: z.string().optional(),
  MONGODB_DB_NAME: z.string().trim().min(1).default("pitchsync"),
  MONGODB_SERVER_SELECTION_TIMEOUT_MS: int(3000, 100),
  MONGODB_USE_TRANSACTIONS: bool(true),
});

export interface FailoverConfig {
  enabled: boolean;
  /** Directory holding the temp JSON engine files (journal, acks, id counters). */
  tempDir: string;
  health: { timeoutMs: number; intervalMs: number };
  sync: {
    intervalMs: number;
    batchSize: number;
    maxAttempts: number;
    backoffBaseMs: number;
    backoffMaxMs: number;
    retentionMs: number;
  };
  read: {
    /** When Oracle is back but still has queued writes, drain them before serving reads. */
    afterSync: boolean;
    recoveryDrainWaitMs: number;
  };
  mongo: {
    uri: string | undefined;
    password: string | undefined;
    dbName: string;
    serverSelectionTimeoutMs: number;
    useTransactions: boolean;
  };
}

export function loadFailoverConfig(env: Record<string, string | undefined> = process.env): FailoverConfig {
  const parsed = environmentSchema.safeParse(env);
  if (!parsed.success) {
    const detail = parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; ");
    throw new Error(`Invalid failover configuration. ${detail}`);
  }
  const e = parsed.data;
  const requestedTempDir = e.FAILOVER_TEMP_DIR ?? ".data/failover";
  // Vercel serverless functions mount the app directory read-only; only /tmp is writable.
  const tempDir =
    env.VERCEL && !requestedTempDir.startsWith("/tmp")
      ? "/tmp/pitchsync-failover"
      : requestedTempDir;
  return {
    enabled: e.FAILOVER_ENABLED,
    tempDir,
    health: { timeoutMs: e.FAILOVER_HEALTH_TIMEOUT_MS, intervalMs: e.FAILOVER_HEALTH_INTERVAL_MS },
    sync: {
      intervalMs: e.FAILOVER_SYNC_INTERVAL_MS,
      batchSize: e.FAILOVER_SYNC_BATCH_SIZE,
      maxAttempts: e.FAILOVER_SYNC_MAX_ATTEMPTS,
      backoffBaseMs: e.FAILOVER_SYNC_BACKOFF_BASE_MS,
      backoffMaxMs: e.FAILOVER_SYNC_BACKOFF_MAX_MS,
      retentionMs: e.FAILOVER_JOURNAL_RETENTION_MS,
    },
    read: { afterSync: e.FAILOVER_READ_AFTER_SYNC, recoveryDrainWaitMs: e.FAILOVER_RECOVERY_DRAIN_WAIT_MS },
    mongo: {
      uri: e.MONGODB_URI || undefined,
      password: e.MONGODB_PASSWORD || undefined,
      dbName: e.MONGODB_DB_NAME,
      serverSelectionTimeoutMs: e.MONGODB_SERVER_SELECTION_TIMEOUT_MS,
      useTransactions: e.MONGODB_USE_TRANSACTIONS,
    },
  };
}

/**
 * Atlas gives a connection string with a `<db_password>` placeholder. The password is kept in its own
 * variable so it never has to be pasted into (or URL-encoded inside) the URI itself.
 */
export function resolveMongoUri(uri: string | undefined, password: string | undefined): string {
  if (!uri) throw new Error("MongoDB is not configured. Set MONGODB_URI (and MONGODB_PASSWORD).");
  const placeholder = /<(?:db_)?password>/i;
  if (!placeholder.test(uri)) return uri;
  if (!password) throw new Error("MONGODB_URI contains <db_password> but MONGODB_PASSWORD is not set.");
  return uri.replace(placeholder, encodeURIComponent(password));
}

/** Redacts credentials so a URI can be logged. */
export function redactUri(uri: string): string {
  return uri.replace(/\/\/([^:/@]+):[^@]*@/, "//$1:***@");
}
