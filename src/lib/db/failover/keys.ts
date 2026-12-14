import { getTable } from "./registry";
import type { PrimaryKey, WriteOp } from "./types";

/**
 * Row identities used to keep replay order correct.
 *
 *   exact key   "player_phone|person_id=100001|phone=%2B88017"
 *   prefix key  "player_phone|person_id=100001"    (a patchWhere on part of the primary key)
 *   wildcard    "user_account|*"                    (a patchWhere on non-key columns)
 *
 * Two keys conflict when they are on the same table and one is a prefix of (or equal to) the
 * other. A journal entry may only be replayed to a database once every earlier, still-unapplied
 * entry that conflicts with its keys or with the parent rows it references has been applied.
 */
export function canonicalKey(table: string, key: PrimaryKey): string {
  const def = getTable(table);
  const parts = def.primaryKey.map((column) => `${column}=${encodeURIComponent(String(key[column]))}`);
  return [table, ...parts].join("|");
}

export function scopeKey(table: string, where: Record<string, string | number>): string {
  const def = getTable(table);
  const columns = Object.keys(where);
  const prefix = def.primaryKey.slice(0, columns.length);
  const isPrefix = prefix.length === columns.length && prefix.every((column) => column in where);
  if (!isPrefix) return `${table}|*`;
  return [table, ...prefix.map((column) => `${column}=${encodeURIComponent(String(where[column]))}`)].join("|");
}

function parse(key: string): { table: string; parts: string[] | null } {
  const [table, ...parts] = key.split("|");
  return { table, parts: parts[0] === "*" ? null : parts };
}

export function keysConflict(a: string, b: string): boolean {
  const left = parse(a);
  const right = parse(b);
  if (left.table !== right.table) return false;
  if (left.parts === null || right.parts === null) return true;
  const shorter = left.parts.length <= right.parts.length ? left.parts : right.parts;
  const longer = shorter === left.parts ? right.parts : left.parts;
  return shorter.every((part, index) => part === longer[index]);
}

export function writeKeysOf(ops: readonly WriteOp[]): string[] {
  const keys = new Set<string>();
  for (const op of ops) {
    keys.add(op.kind === "patchWhere" ? scopeKey(op.table, op.where) : canonicalKey(op.table, op.key));
  }
  return [...keys];
}

/** Parent rows referenced through foreign keys (so a child is never replayed before its parent). */
export function dependencyKeysOf(ops: readonly WriteOp[]): string[] {
  const keys = new Set<string>();
  for (const op of ops) {
    if (op.kind !== "upsert" && op.kind !== "patch") continue;
    const table = getTable(op.table);
    const values: Record<string, unknown> = { ...op.data, ...op.key };
    for (const fk of table.foreignKeys) {
      const parent = getTable(fk.refTable);
      const sameShape =
        parent.primaryKey.length === fk.refColumns.length &&
        parent.primaryKey.every((column) => fk.refColumns.includes(column));
      if (!sameShape) continue;
      const parentKey: PrimaryKey = {};
      let complete = true;
      fk.columns.forEach((column, index) => {
        const value = values[column];
        if (typeof value === "string" || typeof value === "number") parentKey[fk.refColumns[index]] = value;
        else complete = false;
      });
      if (complete) keys.add(canonicalKey(fk.refTable, parentKey));
    }
  }
  return [...keys];
}
