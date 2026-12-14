import type { Db } from "mongodb";
import type { Connection } from "oracledb";

import type { IdAllocator } from "./id-allocator";
import { getFailoverCoordinator, getSharedMongoStore, getSharedOracleStore, isFailoverEnabled } from "./index";
import type { WriteOp } from "./types";

/**
 * Routes read queries through FailoverCoordinator (Oracle active -> Oracle; otherwise MongoDB),
 * preserving direct Oracle behavior when FAILOVER_ENABLED is false.
 */
export async function readWithFailover<T>(options: {
  label: string;
  oracle: (connection: Connection) => Promise<T>;
  mongo: (db: Db) => Promise<T>;
}): Promise<T> {
  if (!isFailoverEnabled()) {
    const { withOracleConnection } = await import("@/lib/db/oracle");
    return withOracleConnection(options.oracle);
  }

  const coordinator = await getFailoverCoordinator();
  const mongoStore = getSharedMongoStore(coordinator.config);
  const oracleStore = getSharedOracleStore();

  const result = await coordinator.read({
    label: options.label,
    oracle: () => oracleStore.withConnection(options.oracle, coordinator.config.health.timeoutMs),
    mongo: async () => options.mongo(await mongoStore.getDb()),
  });

  return result.data;
}

/**
 * Routes write batches through the Temp JSON Engine when failover is enabled, allocating
 * deterministic IDs and reading any needed pre-state from the active backend.
 */
export async function writeWithFailover<T>(options: {
  label: string;
  oracleDirect: (connection: Connection) => Promise<T>;
  buildOps: (ctx: {
    ids: IdAllocator;
    readActive: <R>(
      label: string,
      oracle: (c: Connection) => Promise<R>,
      mongo: (db: Db) => Promise<R>,
    ) => Promise<R>;
  }) => Promise<{ ops: WriteOp[]; result: T } | { ops: null; result: T }>;
}): Promise<T> {
  if (!isFailoverEnabled()) {
    const { withOracleTransaction } = await import("@/lib/db/oracle");
    return withOracleTransaction(options.oracleDirect);
  }

  const coordinator = await getFailoverCoordinator();
  const mongoStore = getSharedMongoStore(coordinator.config);
  const oracleStore = getSharedOracleStore();

  const built = await options.buildOps({
    ids: coordinator.ids,
    readActive: async (readLabel, oracleFn, mongoFn) => {
      const res = await coordinator.read({
        label: readLabel,
        oracle: () => oracleStore.withConnection(oracleFn, coordinator.config.health.timeoutMs),
        mongo: async () => mongoFn(await mongoStore.getDb()),
      });
      return res.data;
    },
  });

  if (built.ops && built.ops.length > 0) {
    await coordinator.write({ label: options.label, ops: built.ops });
  }

  return built.result;
}
