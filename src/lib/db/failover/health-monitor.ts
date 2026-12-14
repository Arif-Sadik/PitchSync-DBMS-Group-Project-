import { errorMessage } from "./errors";
import { TARGET_LABEL, type Logger, type TargetName } from "./types";
import { withTimeout } from "./util";

export type HealthState = "up" | "down" | "unknown";

export interface TargetHealth {
  state: HealthState;
  /** Epoch ms of the last probe or failure report. */
  checkedAt: number | null;
  /** Epoch ms when the current state began. */
  since: number | null;
  lastError?: string;
  consecutiveFailures: number;
}

export interface HealthMonitorOptions {
  probes: Record<TargetName, (timeoutMs: number) => Promise<void>>;
  timeoutMs: number;
  /** A cached result younger than this is trusted; 0 probes on every call. */
  intervalMs: number;
  logger: Logger;
  now?: () => number;
  onChange?: (target: TargetName, state: HealthState, previous: HealthState) => void;
}

/**
 * Tracks whether each database is reachable. Results are cached for `intervalMs`, concurrent probes
 * are shared, and a failed real operation can trip the breaker immediately via `markDown` so the next
 * request fails over without waiting for a timeout again.
 */
export class HealthMonitor {
  private readonly now: () => number;
  private readonly health: Record<TargetName, TargetHealth> = {
    oracle: { state: "unknown", checkedAt: null, since: null, consecutiveFailures: 0 },
    mongo: { state: "unknown", checkedAt: null, since: null, consecutiveFailures: 0 },
  };
  private readonly inFlight = new Map<TargetName, Promise<HealthState>>();

  constructor(private readonly options: HealthMonitorOptions) {
    this.now = options.now ?? Date.now;
  }

  get(target: TargetName): Readonly<TargetHealth> {
    return this.health[target];
  }

  async isUp(target: TargetName, force = false): Promise<boolean> {
    const current = this.health[target];
    const fresh = current.checkedAt !== null && this.now() - current.checkedAt < this.options.intervalMs;
    if (fresh && !force) return current.state === "up";
    return (await this.check(target)) === "up";
  }

  check(target: TargetName): Promise<HealthState> {
    const existing = this.inFlight.get(target);
    if (existing) return existing;
    const probe = this.runProbe(target).finally(() => this.inFlight.delete(target));
    this.inFlight.set(target, probe);
    return probe;
  }

  /** Reports that a real operation proved the server unreachable. */
  markDown(target: TargetName, error: unknown): void {
    this.transition(target, "down", errorMessage(error));
  }

  markUp(target: TargetName): void {
    this.transition(target, "up");
  }

  private async runProbe(target: TargetName): Promise<HealthState> {
    try {
      await withTimeout(this.options.probes[target](this.options.timeoutMs), this.options.timeoutMs, `${TARGET_LABEL[target]} health check`);
      this.transition(target, "up");
    } catch (error) {
      this.transition(target, "down", errorMessage(error));
    }
    return this.health[target].state;
  }

  private transition(target: TargetName, next: HealthState, error?: string): void {
    const entry = this.health[target];
    const previous = entry.state;
    const at = this.now();
    entry.checkedAt = at;
    entry.consecutiveFailures = next === "down" ? entry.consecutiveFailures + 1 : 0;
    entry.lastError = next === "down" ? error : undefined;

    if (previous === next) return;
    entry.state = next;
    entry.since = at;

    const label = TARGET_LABEL[target];
    if (next === "down") {
      this.options.logger.warn(`${label} is UNREACHABLE (was ${previous}). ${error ?? ""}`.trim(), { target, previous, error });
    } else {
      this.options.logger.info(`${label} is ACTIVE (was ${previous}).`, { target, previous });
    }
    this.options.onChange?.(target, next, previous);
  }
}
