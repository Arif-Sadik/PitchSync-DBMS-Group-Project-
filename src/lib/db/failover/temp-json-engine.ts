import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { dependencyKeysOf, keysConflict, writeKeysOf } from "./keys";
import { TARGETS, type Logger, type TargetName, type WriteOp } from "./types";
import { Mutex } from "./util";

export type EntryState = "pending" | "applied" | "dead" | "rejected";

export interface TargetStatus {
  state: EntryState;
  /** Failed replay attempts that count against the retry limit (outages do not count). */
  attempts: number;
  /** Epoch ms before which the entry must not be retried (exponential backoff). */
  nextAttemptAt: number;
  lastError?: string;
}

export interface JournalEntry {
  id: string;
  /** Strictly increasing write order. */
  seq: number;
  createdAt: string;
  label?: string;
  /** The database that was meant to take the write directly (null: both were down). */
  origin: TargetName | null;
  ops: WriteOp[];
  writeKeys: string[];
  depKeys: string[];
  targets: Record<TargetName, TargetStatus>;
}

type StoredEntry = Omit<JournalEntry, "targets">;

interface AckLine {
  id: string;
  target: TargetName;
  state: EntryState;
  attempts: number;
  nextAttemptAt: number;
  error?: string;
  at: string;
}

export interface JournalStats {
  total: number;
  pending: Record<TargetName, number>;
  dead: Record<TargetName, number>;
  oldestPendingAt: Record<TargetName, string | null>;
}

const freshStatus = (): TargetStatus => ({ state: "pending", attempts: 0, nextAttemptAt: 0 });

/**
 * The Temp JSON Engine: a durable, append-only journal of writes on local disk.
 *
 *   journal.jsonl  one line per accepted write batch (ops + the order they happened in)
 *   acks.jsonl     one line per state change of a batch on one database (applied / retry / dead)
 *
 * Both files are append-only (a crash can at worst leave one truncated trailing line, which is ignored
 * on load), so an accepted write is never lost. State is rebuilt from the two files on startup.
 * Intended for a single server process; run one instance per journal directory.
 */
export class TempJsonEngine {
  private readonly entries: JournalEntry[] = [];
  private readonly byId = new Map<string, JournalEntry>();
  private readonly claimed = new Set<string>();
  private readonly mutex = new Mutex();
  private lastSeq = 0;

  private constructor(
    private readonly dir: string,
    private readonly logger: Logger,
    private readonly now: () => number,
  ) {}

  private get journalPath() { return join(this.dir, "journal.jsonl"); }
  private get acksPath() { return join(this.dir, "acks.jsonl"); }

  static async open(dir: string, logger: Logger, now: () => number = Date.now): Promise<TempJsonEngine> {
    const engine = new TempJsonEngine(dir, logger, now);
    await mkdir(dir, { recursive: true });
    await engine.load();
    return engine;
  }

  // ---------------------------------------------------------------------------------- writes

  /** Durably records a write batch. Resolves only after the line has been flushed to disk. */
  append(input: { ops: WriteOp[]; label?: string; origin: TargetName | null }): Promise<JournalEntry> {
    return this.mutex.run(async () => {
      const stored: StoredEntry = {
        id: randomUUID(),
        seq: this.lastSeq + 1,
        createdAt: new Date(this.now()).toISOString(),
        label: input.label,
        origin: input.origin,
        ops: input.ops,
        writeKeys: writeKeysOf(input.ops),
        depKeys: dependencyKeysOf(input.ops),
      };
      await this.appendLine(this.journalPath, stored);
      this.lastSeq = stored.seq;
      return this.register(stored);
    });
  }

  markApplied(id: string, target: TargetName): Promise<void> {
    return this.ack(id, target, (status) => ({ ...status, state: "applied", nextAttemptAt: 0, lastError: undefined }));
  }

  /** The database refused the write for a data reason: it will never succeed anywhere. */
  markRejected(id: string, error: string): Promise<void> {
    return this.mutex.run(async () => {
      for (const target of TARGETS) await this.ackLocked(id, target, (s) => ({ ...s, state: "rejected", lastError: error }));
    });
  }

  /**
   * Records a failed replay. `countAttempt` is false for connectivity failures: an outage is not the
   * entry's fault and must never push it towards the dead letter state.
   */
  recordFailure(
    id: string,
    target: TargetName,
    failure: { error: string; countAttempt: boolean; maxAttempts: number; backoffMs: (attempt: number) => number },
  ): Promise<TargetStatus> {
    return this.mutex.run(async () => {
      let result!: TargetStatus;
      await this.ackLocked(id, target, (status) => {
        const attempts = status.attempts + (failure.countAttempt ? 1 : 0);
        const dead = failure.countAttempt && attempts >= failure.maxAttempts;
        result = {
          state: dead ? "dead" : "pending",
          attempts,
          nextAttemptAt: dead || !failure.countAttempt ? status.nextAttemptAt : this.now() + failure.backoffMs(attempts),
          lastError: failure.error,
        };
        return result;
      });
      return result;
    });
  }

  /** Gives dead entries another chance (after an operator has fixed the cause). */
  requeueDead(target?: TargetName): Promise<number> {
    return this.mutex.run(async () => {
      let count = 0;
      for (const entry of this.entries) {
        for (const t of target ? [target] : TARGETS) {
          if (entry.targets[t].state === "dead") {
            await this.ackLocked(entry.id, t, () => ({ state: "pending", attempts: 0, nextAttemptAt: 0 }));
            count += 1;
          }
        }
      }
      return count;
    });
  }

  // ----------------------------------------------------------------------------------- reads

  get(id: string): JournalEntry | undefined {
    return this.byId.get(id);
  }

  list(): readonly JournalEntry[] {
    return this.entries;
  }

  pendingCount(target: TargetName): number {
    return this.entries.filter((e) => e.targets[target].state === "pending" || e.targets[target].state === "dead").length;
  }

  /**
   * The next entry that may be replayed to `target` right now, or undefined. Entries replay in write
   * order; an entry is skipped while an earlier unapplied entry shares one of its row keys or parent
   * rows (per-record ordering) or while it is backing off / dead.
   */
  nextRunnable(target: TargetName): JournalEntry | undefined {
    const blocked: string[] = [];
    const now = this.now();
    for (const entry of this.entries) {
      const status = entry.targets[target];
      if (status.state === "applied" || status.state === "rejected") continue;

      const conflicts = [...entry.writeKeys, ...entry.depKeys].some((key) => blocked.some((other) => keysConflict(key, other)));
      const runnable =
        !conflicts && status.state === "pending" && status.nextAttemptAt <= now && !this.claimed.has(this.claimKey(entry.id, target));
      if (runnable) return entry;
      blocked.push(...entry.writeKeys);
    }
    return undefined;
  }

  /** Prevents two code paths (write-through and the sync worker) replaying the same entry at once. */
  claim(id: string, target: TargetName): boolean {
    const key = this.claimKey(id, target);
    if (this.claimed.has(key)) return false;
    this.claimed.add(key);
    return true;
  }

  release(id: string, target: TargetName): void {
    this.claimed.delete(this.claimKey(id, target));
  }

  stats(): JournalStats {
    const empty = <T,>(value: T): Record<TargetName, T> => ({ oracle: value, mongo: value });
    const stats: JournalStats = { total: this.entries.length, pending: empty(0), dead: empty(0), oldestPendingAt: empty(null) };
    for (const entry of this.entries) {
      for (const target of TARGETS) {
        const status = entry.targets[target];
        if (status.state === "pending") {
          stats.pending[target] += 1;
          stats.oldestPendingAt[target] ??= entry.createdAt;
        }
        if (status.state === "dead") stats.dead[target] += 1;
      }
    }
    return stats;
  }

  // ------------------------------------------------------------------------------ housekeeping

  /** Drops entries that are finished everywhere and older than the retention window. */
  compact(retentionMs: number): Promise<number> {
    return this.mutex.run(async () => {
      const cutoff = this.now() - retentionMs;
      const finished = (e: JournalEntry) =>
        TARGETS.every((t) => ["applied", "rejected"].includes(e.targets[t].state)) && Date.parse(e.createdAt) <= cutoff;
      const keep = this.entries.filter((e) => !finished(e));
      const removed = this.entries.length - keep.length;
      if (removed === 0) return 0;

      const journal = keep
        .map(({ id, seq, createdAt, label, origin, ops, writeKeys, depKeys }): string =>
          JSON.stringify({ id, seq, createdAt, label, origin, ops, writeKeys, depKeys }),
        )
        .join("\n");
      const acks = keep.flatMap((e) =>
        TARGETS.filter((t) => e.targets[t].state !== "pending" || e.targets[t].attempts > 0).map((t) =>
          JSON.stringify(this.ackLine(e.id, t, e.targets[t])),
        ),
      ).join("\n");

      // Write-then-rename keeps either the old or the new file intact if we crash half-way.
      await this.replaceFile(this.journalPath, journal ? `${journal}\n` : "");
      await this.replaceFile(this.acksPath, acks ? `${acks}\n` : "");

      this.entries.length = 0;
      this.byId.clear();
      for (const entry of keep) {
        this.entries.push(entry);
        this.byId.set(entry.id, entry);
      }
      this.logger.info(`Journal compacted: removed ${removed} fully synced entries.`, { removed, remaining: keep.length });
      return removed;
    });
  }

  // ----------------------------------------------------------------------------------- private

  private claimKey(id: string, target: TargetName) { return `${target}:${id}`; }

  private register(stored: StoredEntry): JournalEntry {
    const entry: JournalEntry = { ...stored, targets: { oracle: freshStatus(), mongo: freshStatus() } };
    this.entries.push(entry);
    this.byId.set(entry.id, entry);
    return entry;
  }

  private ack(id: string, target: TargetName, change: (status: TargetStatus) => TargetStatus): Promise<void> {
    return this.mutex.run(() => this.ackLocked(id, target, change));
  }

  private ackLocked(id: string, target: TargetName, change: (status: TargetStatus) => TargetStatus): Promise<void> {
    const entry = this.byId.get(id);
    if (!entry) return Promise.resolve();
    const next = change(entry.targets[target]);
    return this.appendLine(this.acksPath, this.ackLine(id, target, next)).then(() => {
      entry.targets[target] = next;
    });
  }

  private ackLine(id: string, target: TargetName, status: TargetStatus): AckLine {
    return { id, target, state: status.state, attempts: status.attempts, nextAttemptAt: status.nextAttemptAt, error: status.lastError, at: new Date(this.now()).toISOString() };
  }

  /** Append + fsync so an acknowledged write survives a process or machine crash. */
  private async appendLine(path: string, value: unknown): Promise<void> {
    const handle = await open(path, "a");
    try {
      await handle.write(`${JSON.stringify(value)}\n`);
      await handle.sync();
    } finally {
      await handle.close();
    }
  }

  private async replaceFile(path: string, content: string): Promise<void> {
    const temporary = `${path}.${process.pid}.tmp`;
    await writeFile(temporary, content);
    await rename(temporary, path);
  }

  private async readLines<T>(path: string): Promise<T[]> {
    let text = "";
    try {
      text = await readFile(path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    const lines = text.split("\n").filter(Boolean);
    const parsed: T[] = [];
    lines.forEach((line, index) => {
      try {
        parsed.push(JSON.parse(line) as T);
      } catch {
        // A crash can truncate only the final line; anything else is corruption worth surfacing.
        const level = index === lines.length - 1 ? "warn" : "error";
        this.logger[level](`Ignoring unreadable line ${index + 1} in ${path}.`);
      }
    });
    return parsed;
  }

  private async load(): Promise<void> {
    for (const stored of await this.readLines<StoredEntry>(this.journalPath)) {
      this.register(stored);
      this.lastSeq = Math.max(this.lastSeq, stored.seq);
    }
    this.entries.sort((a, b) => a.seq - b.seq);
    for (const line of await this.readLines<AckLine>(this.acksPath)) {
      const entry = this.byId.get(line.id);
      if (!entry) continue;
      entry.targets[line.target] = { state: line.state, attempts: line.attempts, nextAttemptAt: line.nextAttemptAt, lastError: line.error };
    }
    const stats = this.stats();
    this.logger.info(`Temp JSON engine opened at ${this.dir}.`, { entries: stats.total, pending: stats.pending, dead: stats.dead });
  }
}
