export type TargetName = "oracle" | "mongo";

export const TARGETS: readonly TargetName[] = ["oracle", "mongo"] as const;

export const TARGET_LABEL: Readonly<Record<TargetName, string>> = {
  oracle: "Oracle 19c",
  mongo: "MongoDB",
};

export function otherTarget(target: TargetName): TargetName {
  return target === "oracle" ? "mongo" : "oracle";
}

export type PrimaryKey = Record<string, string | number>;
/** Object-typed columns (address_type, education_type) are nested objects. */
export type ColumnValue = string | number | null | Record<string, string | number | null>;
export type RowData = Record<string, ColumnValue>;

/**
 * Table-level write operations. Every operation is idempotent so a journal entry can be
 * replayed any number of times against a database without producing duplicates:
 *  - upsert:     MERGE / update-with-upsert (insert defaults apply on insert only)
 *  - patch:      update one existing row (error if the row does not exist)
 *  - patchWhere: update every row matching equality filters (zero rows is fine)
 *  - delete:     remove one row (zero rows is fine)
 */
export type WriteOp =
  | { kind: "upsert"; table: string; key: PrimaryKey; data: RowData; insertDefaults?: RowData }
  | { kind: "patch"; table: string; key: PrimaryKey; data: RowData }
  | { kind: "patchWhere"; table: string; where: Record<string, string | number>; data: RowData }
  | { kind: "delete"; table: string; key: PrimaryKey };

export interface WriteBatch {
  /** Applied atomically per database (one transaction) and journaled as a single unit. */
  ops: WriteOp[];
  /** Human readable description for logs, e.g. "player.create 100009". */
  label?: string;
}

export interface NumericRange {
  min: number;
  max: number;
}

/** One database server (Oracle 19c or MongoDB) as seen by the failover layer. */
export interface DataStore {
  readonly name: TargetName;
  /** Rejects if the server cannot be reached within `timeoutMs`. */
  ping(timeoutMs: number): Promise<void>;
  /** Applies the operations atomically and idempotently. */
  applyBatch(ops: readonly WriteOp[]): Promise<void>;
  /** Highest value of a numeric column (optionally within a range); null when empty. */
  maxNumeric(table: string, column: string, range?: NumericRange): Promise<number | null>;
}

export interface Logger {
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export const consoleLogger: Logger = {
  info: (message, meta) => console.info(`[PitchSync:failover] ${message}`, meta ?? ""),
  warn: (message, meta) => console.warn(`[PitchSync:failover] ${message}`, meta ?? ""),
  error: (message, meta) => console.error(`[PitchSync:failover] ${message}`, meta ?? ""),
};

export const silentLogger: Logger = { info: () => undefined, warn: () => undefined, error: () => undefined };
