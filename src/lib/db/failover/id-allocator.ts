import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { classifyError, errorMessage } from "./errors";
import { getTable } from "./registry";
import { TARGETS, type DataStore, type Logger, type NumericRange, type TargetName } from "./types";
import { Mutex } from "./util";

export interface CounterSpec {
  counter: string;
  table: string;
  column: string;
  minStart: number;
  range?: NumericRange;
}

/**
 * Allocates monotonic numeric primary keys across Oracle 19c and MongoDB.
 *
 * Uses the highest existing value visible across reachable stores plus a local counter file
 * (`id-counters.json`) so writes accepted while one database is offline never reuse an existing
 * primary key or collide when both databases converge.
 */
export class IdAllocator {
  private readonly mutex = new Mutex();
  private counters: Record<string, number> = {};
  private loaded = false;

  constructor(
    private readonly tempDir: string,
    private readonly stores: Record<TargetName, DataStore>,
    private readonly logger: Logger,
  ) {}

  private get countersPath(): string {
    return join(this.tempDir, "id-counters.json");
  }

  async nextId(spec: CounterSpec): Promise<number> {
    return this.mutex.run(async () => {
      await this.ensureLoaded();

      let current = this.counters[spec.counter];
      if (current === undefined) {
        const observedMax = await this.probeMaxAcrossStores(spec.table, spec.column, spec.range);
        current = Math.max(observedMax, spec.minStart - 1);
      }

      const next = current + 1;
      if (spec.range && next > spec.range.max) {
        throw new Error(`Counter ${spec.counter} exceeded upper bound ${spec.range.max}.`);
      }

      this.counters[spec.counter] = next;
      await this.persist();
      return next;
    });
  }

  nextPlayerPersonId(): Promise<number> {
    return this.nextId({
      counter: "seq_player_person",
      table: "person",
      column: "person_id",
      minStart: 100001,
      range: { min: 100001, max: 199999 },
    });
  }

  nextAdminPersonId(): Promise<number> {
    return this.nextId({
      counter: "seq_admin_person",
      table: "person",
      column: "person_id",
      minStart: 200001,
      range: { min: 200001, max: 299999 },
    });
  }

  nextTableId(tableName: string, minStart = 1): Promise<number> {
    const def = getTable(tableName);
    if (def.primaryKey.length !== 1) {
      throw new Error(`Table "${tableName}" does not have a single-column primary key.`);
    }
    const pkCol = def.primaryKey[0];
    const colDef = def.columns[pkCol];
    return this.nextId({
      counter: colDef?.sequence ?? `pk_${tableName}_${pkCol}`,
      table: tableName,
      column: pkCol,
      minStart,
    });
  }

  private async ensureLoaded(): Promise<void> {
    if (this.loaded) return;
    await mkdir(this.tempDir, { recursive: true });
    try {
      const raw = await readFile(this.countersPath, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const [k, v] of Object.entries(parsed)) {
          if (typeof v === "number" && Number.isFinite(v)) {
            this.counters[k] = v;
          }
        }
      }
    } catch (error) {
      const code = (error as { code?: unknown }).code;
      if (code !== "ENOENT") {
        this.logger.warn(`Failed to load ${this.countersPath}; initializing counters from stores.`, {
          error: errorMessage(error),
        });
      }
    }
    this.loaded = true;
  }

  private async probeMaxAcrossStores(table: string, column: string, range?: NumericRange): Promise<number> {
    let highest = 0;
    const results = await Promise.allSettled(
      TARGETS.map((target) => this.stores[target].maxNumeric(table, column, range)),
    );

    results.forEach((result, idx) => {
      const target = TARGETS[idx];
      if (result.status === "fulfilled") {
        if (typeof result.value === "number" && result.value > highest) {
          highest = result.value;
        }
      } else if (classifyError(result.reason) === "connectivity") {
        this.logger.warn(`Skipped ${target} maxNumeric(${table}.${column}) while unreachable.`, {
          target,
          error: errorMessage(result.reason),
        });
      } else {
        this.logger.warn(`Unexpected error probing ${target} maxNumeric(${table}.${column}).`, {
          target,
          error: errorMessage(result.reason),
        });
      }
    });

    return highest;
  }

  private async persist(): Promise<void> {
    const tmp = `${this.countersPath}.tmp`;
    await writeFile(tmp, `${JSON.stringify(this.counters, null, 2)}\n`, "utf8");
    await rename(tmp, this.countersPath);
  }
}
