import raw from "./table-registry.generated.json";
import type { ColumnValue, PrimaryKey } from "./types";

export type ColumnKind = "number" | "string" | "date" | "timestamp" | "object";

export interface ColumnDef {
  name: string;
  kind: ColumnKind;
  notNull: boolean;
  identity?: boolean;
  sequence?: string;
  defaultValue?: string | number;
  defaultNow?: "date" | "timestamp";
  objectType?: string;
  attributes?: string[];
}

export interface ForeignKeyDef {
  columns: string[];
  refTable: string;
  refColumns: string[];
}

export interface TableDef {
  name: string;
  columns: Record<string, ColumnDef>;
  primaryKey: string[];
  foreignKeys: ForeignKeyDef[];
  uniques: string[][];
}

const registry = raw as unknown as { tables: Record<string, TableDef> };

export class UnknownTableError extends Error {
  constructor(table: string) {
    super(`Unknown table "${table}". It is not in the failover table registry.`);
    this.name = "UnknownTableError";
  }
}

export function getTable(name: string): TableDef {
  const table = registry.tables[name];
  if (!table) throw new UnknownTableError(name);
  return table;
}

export function tableNames(): string[] {
  return Object.keys(registry.tables);
}

/** MongoDB `_id` for a row: the bare value for single-column keys, a JSON array otherwise. */
export function documentId(table: string, key: PrimaryKey): string {
  const def = getTable(table);
  const values = def.primaryKey.map((column) => key[column]);
  return values.length === 1 ? String(values[0]) : JSON.stringify(values);
}

export function isObjectValue(value: ColumnValue): value is Record<string, string | number | null> {
  return typeof value === "object" && value !== null;
}
