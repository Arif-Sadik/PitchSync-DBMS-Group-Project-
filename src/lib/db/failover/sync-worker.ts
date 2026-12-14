import type { FailoverConfig } from "./config";
import { classifyError, errorMessage } from "./errors";
import type { HealthMonitor } from "./health-monitor";
import type { TempJsonEngine } from "./temp-json-engine";
import { TARGETS, TARGET_LABEL, type DataStore, type Logger, type TargetName } from "./types";

export interface SyncTargetReport {
  target: TargetName;
  applied: number;
  retried: number;
  dead: number;
  skippedBecauseDown: boolean;
}

export interface SyncWorkerOptions {
  journal: TempJsonEngine;
  stores: Record<TargetName, DataStore>;
  health: HealthMonitor;
  config: FailoverConfig["sync"];
  logger: Logger;
  now?: () => number;
}

/**
 * Background / on-demand worker that drains queued TempJsonEngine entries in per-record and
 * foreign-key dependency order whenever a database target becomes active again.
 */
export class SyncWorker {
  private readonly now: () => number;
  private timer: ReturnType<typeof setInterval> | undefined;
  private readonly inFlight = new Map<TargetName, Promise<SyncTargetReport>>();

  constructor(private readonly options: SyncWorkerOptions) {
    this.now = options.now ?? Date.now;
  }

  start(): void {
    if (this.timer) return;
    this.timer = setInterval(() => {
      void this.syncAll().catch((error) => {
        this.options.logger.error(`Background sync tick failed: ${errorMessage(error)}`, {
          error: errorMessage(error),
        });
      });
    }, this.options.config.intervalMs);
    this.timer.unref?.();
    this.options.logger.info(`Failover sync worker started (interval=${this.options.config.intervalMs}ms).`);
  }

  async stop(): Promise<void> {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    await Promise.allSettled([...this.inFlight.values()]);
  }

  triggerTarget(target: TargetName): void {
    void this.syncTarget(target).catch((error) => {
      this.options.logger.warn(`Async sync trigger for ${TARGET_LABEL[target]} failed: ${errorMessage(error)}`, {
        target,
        error: errorMessage(error),
      });
    });
  }

  async syncAll(): Promise<Record<TargetName, SyncTargetReport>> {
    const [oracle, mongo] = await Promise.all([this.syncTarget("oracle"), this.syncTarget("mongo")]);
    if (this.options.config.retentionMs >= 0) {
      await this.options.journal.compact(this.options.config.retentionMs).catch(() => 0);
    }
    return { oracle, mongo };
  }

  syncTarget(target: TargetName): Promise<SyncTargetReport> {
    const existing = this.inFlight.get(target);
    if (existing) return existing;

    const run = this.runTarget(target).finally(() => {
      this.inFlight.delete(target);
    });
    this.inFlight.set(target, run);
    return run;
  }

  private async runTarget(target: TargetName): Promise<SyncTargetReport> {
    const label = TARGET_LABEL[target];
    const report: SyncTargetReport = {
      target,
      applied: 0,
      retried: 0,
      dead: 0,
      skippedBecauseDown: false,
    };

    const up = await this.options.health.isUp(target);
    if (!up) {
      report.skippedBecauseDown = true;
      return report;
    }

    const store = this.options.stores[target];
    let processed = 0;

    while (processed < this.options.config.batchSize) {
      const entry = this.options.journal.nextRunnable(target);
      if (!entry) break;

      if (!this.options.journal.claim(entry.id, target)) {
        break;
      }

      processed += 1;
      try {
        await store.applyBatch(entry.ops);
        await this.options.journal.markApplied(entry.id, target);
        report.applied += 1;
        this.options.logger.info(`Synced journal entry #${entry.seq} to ${label}.`, {
          target,
          entryId: entry.id,
          seq: entry.seq,
          label: entry.label,
        });
      } catch (error) {
        const msg = errorMessage(error);
        const kind = classifyError(error);
        if (kind === "connectivity") {
          this.options.health.markDown(target, error);
          await this.options.journal.recordFailure(entry.id, target, {
            error: msg,
            countAttempt: false,
            maxAttempts: this.options.config.maxAttempts,
            backoffMs: () => 0,
          });
          this.options.logger.warn(`Sync to ${label} paused due to connectivity failure on entry #${entry.seq}: ${msg}`, {
            target,
            entryId: entry.id,
            seq: entry.seq,
            error: msg,
          });
          report.skippedBecauseDown = true;
          break;
        }

        const updatedStatus = await this.options.journal.recordFailure(entry.id, target, {
          error: msg,
          countAttempt: true,
          maxAttempts: this.options.config.maxAttempts,
          backoffMs: (attempt) =>
            Math.min(
              this.options.config.backoffMaxMs,
              this.options.config.backoffBaseMs * Math.pow(2, Math.max(0, attempt - 1)),
            ),
        });

        if (updatedStatus.state === "dead") {
          report.dead += 1;
          this.options.logger.error(
            `Journal entry #${entry.seq} moved to dead-letter for ${label} after ${updatedStatus.attempts} attempts: ${msg}`,
            { target, entryId: entry.id, seq: entry.seq, error: msg },
          );
        } else {
          report.retried += 1;
          const retryDelayMs = Math.max(0, updatedStatus.nextAttemptAt - this.now());
          this.options.logger.warn(
            `Sync retry #${updatedStatus.attempts} scheduled for ${label} on entry #${entry.seq} in ${retryDelayMs}ms: ${msg}`,
            {
              target,
              entryId: entry.id,
              seq: entry.seq,
              attempt: updatedStatus.attempts,
              backoffMs: retryDelayMs,
              error: msg,
            },
          );
        }
      } finally {
        this.options.journal.release(entry.id, target);
      }
    }

    if (report.applied > 0 && this.options.journal.pendingCount(target) === 0) {
      this.options.logger.info(`All pending Temp JSON Engine writes synced to ${label}.`, {
        target,
        applied: report.applied,
        remainingTargets: TARGETS.reduce(
          (acc, t) => ({ ...acc, [t]: this.options.journal.pendingCount(t) }),
          {} as Record<TargetName, number>,
        ),
      });
    }

    return report;
  }
}
