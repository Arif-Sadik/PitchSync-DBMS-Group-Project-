import { loadFailoverConfig, type FailoverConfig } from "./config";
import { FailoverCoordinator } from "./failover-coordinator";
import { MongoDataStore } from "./mongo-store";
import { OracleDataStore } from "./oracle-store";
import { consoleLogger, type Logger } from "./types";

export * from "./config";
export * from "./errors";
export * from "./failover-coordinator";
export * from "./health-monitor";
export * from "./id-allocator";
export * from "./keys";
export * from "./mongo-store";
export * from "./ops";
export * from "./oracle-store";
export * from "./registry";
export * from "./sync-worker";
export * from "./temp-json-engine";
export * from "./types";

type FailoverGlobal = typeof globalThis & {
  pitchsyncFailoverCoordinator?: Promise<FailoverCoordinator>;
  pitchsyncMongoStore?: MongoDataStore;
  pitchsyncOracleStore?: OracleDataStore;
};

const failoverGlobal = globalThis as FailoverGlobal;

export function isFailoverEnabled(): boolean {
  return loadFailoverConfig().enabled;
}

export function getSharedMongoStore(config: FailoverConfig = loadFailoverConfig()): MongoDataStore {
  failoverGlobal.pitchsyncMongoStore ??= MongoDataStore.fromConfig(config);
  return failoverGlobal.pitchsyncMongoStore;
}

export function getSharedOracleStore(): OracleDataStore {
  failoverGlobal.pitchsyncOracleStore ??= new OracleDataStore();
  return failoverGlobal.pitchsyncOracleStore;
}

export function getFailoverCoordinator(logger: Logger = consoleLogger): Promise<FailoverCoordinator> {
  if (!failoverGlobal.pitchsyncFailoverCoordinator) {
    const config = loadFailoverConfig();
    const oracle = getSharedOracleStore();
    const mongo = getSharedMongoStore(config);

    failoverGlobal.pitchsyncFailoverCoordinator = FailoverCoordinator.create({
      config,
      stores: { oracle, mongo },
      logger,
      startWorker: config.enabled,
    }).catch((error) => {
      failoverGlobal.pitchsyncFailoverCoordinator = undefined;
      throw error;
    });
  }
  return failoverGlobal.pitchsyncFailoverCoordinator;
}
