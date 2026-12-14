import type { FailoverConfig } from "./config";
import { classifyError, errorMessage, NoDatabaseAvailableError, WriteRejectedError } from "./errors";
import { HealthMonitor, type TargetHealth } from "./health-monitor";
import { IdAllocator } from "./id-allocator";
import { prepareOps } from "./ops";
import { SyncWorker, type SyncTargetReport } from "./sync-worker";
import { TempJsonEngine, type JournalStats } from "./temp-json-engine";
import { consoleLogger, otherTarget, type DataStore, type Logger, type TargetName, type WriteBatch } from "./types";
import { withTimeout } from "./util";

export interface FailoverReadHandlers<T> {
  label?: string;
  oracle: () => Promise<T>;
  mongo: () => Promise<T>;
}

export interface FailoverReadResult<T> {
  data: T;
  source: TargetName;
}

export interface FailoverWriteOptions {
  /** Keep entry queued in TempJsonEngine if both Oracle and MongoDB fail with connectivity errors. */
  queueIfBothDown?: boolean;
}

export interface FailoverWriteResult {
  entryId: string;
  seq: number;
  appliedTo: TargetName | null;
  pendingSyncTo: TargetName[];
}

export interface FailoverStatusSnapshot {
  enabled: boolean;
  health: Record<TargetName, Readonly<TargetHealth>>;
  journal: JournalStats;
}

export interface FailoverCoordinatorDeps {
  config: FailoverConfig;
  stores: Record<TargetName, DataStore>;
  journal: TempJsonEngine;
  health: HealthMonitor;
  syncWorker: SyncWorker;
  ids: IdAllocator;
  logger: Logger;
  now?: () => number;
}

/**
 * Dual-database failover and deferred sync coordinator:
 * - Reads check Oracle availability first; when Oracle recovers with pending journal writes and
 *   `read.afterSync` is enabled, drains pending Oracle entries before reading.
 * - Writes validate and stage batches in the Temp JSON Engine, persist to the currently active
 *   database (`oracle` or fallback `mongo`), and replay pending entries when the other recovers.
 */
export class FailoverCoordinator {
  readonly config: FailoverConfig;
  readonly stores: Record<TargetName, DataStore>;
  readonly journal: TempJsonEngine;
  readonly health: HealthMonitor;
  readonly syncWorker: SyncWorker;
  readonly ids: IdAllocator;
  readonly logger: Logger;
  private readonly now: () => number;

  private constructor(deps: FailoverCoordinatorDeps) {
    this.config = deps.config;
    this.stores = deps.stores;
    this.journal = deps.journal;
    this.health = deps.health;
    this.syncWorker = deps.syncWorker;
    this.ids = deps.ids;
    this.logger = deps.logger;
    this.now = deps.now ?? Date.now;
  }

  static async create(options: {
    config: FailoverConfig;
    stores: Record<TargetName, DataStore>;
    logger?: Logger;
    now?: () => number;
    startWorker?: boolean;
  }): Promise<FailoverCoordinator> {
    const logger = options.logger ?? consoleLogger;
    const now = options.now ?? Date.now;
    const journal = await TempJsonEngine.open(options.config.tempDir, logger, now);

    const workers: { sync?: SyncWorker } = {};

    const health = new HealthMonitor({
      probes: {
        oracle: (timeoutMs) => options.stores.oracle.ping(timeoutMs),
        mongo: (timeoutMs) => options.stores.mongo.ping(timeoutMs),
      },
      timeoutMs: options.config.health.timeoutMs,
      intervalMs: options.config.health.intervalMs,
      logger,
      now,
      onChange: (target, state, previous) => {
        if (state === "up" && previous !== "up" && journal.pendingCount(target) > 0) {
          workers.sync?.triggerTarget(target);
        }
      },
    });

    const syncWorker = new SyncWorker({
      journal,
      stores: options.stores,
      health,
      config: options.config.sync,
      logger,
      now,
    });
    workers.sync = syncWorker;

    const ids = new IdAllocator(options.config.tempDir, options.stores, logger);
    const coordinator = new FailoverCoordinator({
      config: options.config,
      stores: options.stores,
      journal,
      health,
      syncWorker,
      ids,
      logger,
      now,
    });

    if (options.startWorker) {
      syncWorker.start();
    }

    return coordinator;
  }

  async read<T>(handlers: FailoverReadHandlers<T>): Promise<FailoverReadResult<T>> {
    const oracleUp = await this.health.isUp("oracle");

    if (oracleUp) {
      if (this.config.read.afterSync && this.journal.pendingCount("oracle") > 0) {
        try {
          await withTimeout(
            this.drainPendingOracle(),
            this.config.read.recoveryDrainWaitMs,
            "Oracle recovery drain before read",
          );
        } catch (error) {
          this.logger.warn(
            `Oracle recovery drain skipped/incomplete before read (${handlers.label ?? "query"}): ${errorMessage(error)}`,
          );
        }
      }

      if (this.health.get("oracle").state === "up") {
        try {
          const data = await handlers.oracle();
          return { data, source: "oracle" };
        } catch (error) {
          if (classifyError(error) !== "connectivity") {
            throw error;
          }
          this.health.markDown("oracle", error);
          this.logger.warn(
            `Oracle 19c read failed (${handlers.label ?? "query"}); falling back to MongoDB: ${errorMessage(error)}`,
          );
        }
      }
    }

    const mongoUp = await this.health.isUp("mongo");
    if (!mongoUp && this.health.get("oracle").state === "down") {
      throw new NoDatabaseAvailableError();
    }

    try {
      const data = await handlers.mongo();
      this.health.markUp("mongo");
      return { data, source: "mongo" };
    } catch (error) {
      if (classifyError(error) === "connectivity") {
        this.health.markDown("mongo", error);
        if (this.health.get("oracle").state === "down") {
          throw new NoDatabaseAvailableError();
        }
      }
      throw error;
    }
  }

  async write(batch: WriteBatch, options: FailoverWriteOptions = {}): Promise<FailoverWriteResult> {
    const ops = prepareOps(batch.ops, new Date(this.now()));

    let primary: TargetName | null = null;
    if (await this.health.isUp("oracle")) {
      primary = "oracle";
    } else if (await this.health.isUp("mongo")) {
      primary = "mongo";
    }

    if (primary === null && !options.queueIfBothDown) {
      throw new NoDatabaseAvailableError();
    }

    const entry = await this.journal.append({
      ops,
      label: batch.label,
      origin: primary,
    });
    this.logger.info(`Temp JSON Engine recorded write #${entry.seq} (${batch.label ?? "batch"}).`, {
      entryId: entry.id,
      seq: entry.seq,
      origin: primary,
      opCount: ops.length,
    });

    if (primary === null) {
      return {
        entryId: entry.id,
        seq: entry.seq,
        appliedTo: null,
        pendingSyncTo: ["oracle", "mongo"],
      };
    }

    const appliedTo = await this.executeWriteWithFallback(entry.id, ops, primary, options.queueIfBothDown ?? false);
    if (appliedTo === null) {
      return {
        entryId: entry.id,
        seq: entry.seq,
        appliedTo: null,
        pendingSyncTo: ["oracle", "mongo"],
      };
    }

    const standby = otherTarget(appliedTo);
    // Keep standby warm asynchronously when active without failing or blocking primary write.
    if (this.health.get(standby).state === "up" || this.health.get(standby).state === "unknown") {
      this.syncWorker.triggerTarget(standby);
    }

    const refreshed = this.journal.get(entry.id);
    const pendingSyncTo = (["oracle", "mongo"] as const).filter(
      (target) => refreshed?.targets[target].state !== "applied",
    );

    return {
      entryId: entry.id,
      seq: entry.seq,
      appliedTo,
      pendingSyncTo,
    };
  }

  syncNow(target?: TargetName): Promise<SyncTargetReport | Record<TargetName, SyncTargetReport>> {
    return target ? this.syncWorker.syncTarget(target) : this.syncWorker.syncAll();
  }

  getStatus(): FailoverStatusSnapshot {
    return {
      enabled: this.config.enabled,
      health: {
        oracle: { ...this.health.get("oracle") },
        mongo: { ...this.health.get("mongo") },
      },
      journal: this.journal.stats(),
    };
  }

  async close(): Promise<void> {
    await this.syncWorker.stop();
  }

  private async drainPendingOracle(): Promise<void> {
    while (this.journal.pendingCount("oracle") > 0) {
      const report = await this.syncWorker.syncTarget("oracle");
      if (report.skippedBecauseDown || report.applied === 0) break;
    }
  }

  private async executeWriteWithFallback(
    entryId: string,
    ops: ReturnType<typeof prepareOps>,
    initialTarget: TargetName,
    queueIfBothDown: boolean,
  ): Promise<TargetName | null> {
    const attemptTarget = async (target: TargetName): Promise<boolean> => {
      if (!this.journal.claim(entryId, target)) {
        return true;
      }
      try {
        await this.stores[target].applyBatch(ops);
        await this.journal.markApplied(entryId, target);
        return true;
      } catch (error) {
        if (classifyError(error) === "data") {
          const msg = errorMessage(error);
          await this.journal.markRejected(entryId, msg);
          throw new WriteRejectedError(msg, error);
        }
        this.health.markDown(target, error);
        this.logger.warn(
          `Write #${entryId} failed connectivity on ${target}: ${errorMessage(error)}`,
          { entryId, target },
        );
        return false;
      } finally {
        this.journal.release(entryId, target);
      }
    };

    if (await attemptTarget(initialTarget)) {
      return initialTarget;
    }

    const fallback = otherTarget(initialTarget);
    if (await this.health.isUp(fallback)) {
      if (await attemptTarget(fallback)) {
        return fallback;
      }
    }

    if (queueIfBothDown) {
      return null;
    }

    await this.journal.markRejected(entryId, "Neither Oracle 19c nor MongoDB was reachable.");
    throw new NoDatabaseAvailableError();
  }
}
