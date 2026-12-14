import { documentId, getTable, type ColumnDef } from "./registry";
import { WriteValidationError } from "./errors";
import type { ColumnValue, PrimaryKey, RowData, WriteOp } from "./types";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function describe(op: WriteOp): string {
  return `${op.kind} ${op.table}`;
}

function checkScalar(column: ColumnDef, value: ColumnValue, context: string): ColumnValue {
  if (value === null) {
    if (column.notNull) throw new WriteValidationError(`${context}: ${column.name} cannot be null.`);
    return null;
  }
  switch (column.kind) {
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new WriteValidationError(`${context}: ${column.name} must be a finite number.`);
      }
      return value;
    case "string":
      if (typeof value !== "string") throw new WriteValidationError(`${context}: ${column.name} must be a string.`);
      return value;
    case "date":
      if (typeof value !== "string" || !DATE_RE.test(value)) {
        throw new WriteValidationError(`${context}: ${column.name} must be a YYYY-MM-DD date.`);
      }
      return value;
    case "timestamp": {
      const time = typeof value === "string" ? new Date(value) : null;
      if (!time || Number.isNaN(time.getTime())) {
        throw new WriteValidationError(`${context}: ${column.name} must be an ISO timestamp.`);
      }
      // Normalised so Oracle's fixed-width TO_TIMESTAMP mask and MongoDB agree on the text form.
      return time.toISOString();
    }
    case "object": {
      if (typeof value !== "object") throw new WriteValidationError(`${context}: ${column.name} must be an object.`);
      const allowed = new Set(column.attributes ?? []);
      for (const [attribute, attributeValue] of Object.entries(value)) {
        if (!allowed.has(attribute)) throw new WriteValidationError(`${context}: ${column.name}.${attribute} is not an attribute of ${column.objectType}.`);
        if (attributeValue !== null && typeof attributeValue !== "string" && typeof attributeValue !== "number") {
          throw new WriteValidationError(`${context}: ${column.name}.${attribute} must be text, a number or null.`);
        }
      }
      return value;
    }
  }
}

function checkKey(op: { table: string; key: PrimaryKey }, context: string): PrimaryKey {
  const table = getTable(op.table);
  const provided = Object.keys(op.key);
  if (provided.length !== table.primaryKey.length || !table.primaryKey.every((column) => provided.includes(column))) {
    throw new WriteValidationError(`${context}: key must be exactly (${table.primaryKey.join(", ")}).`);
  }
  const normalised: PrimaryKey = {};
  for (const column of table.primaryKey) {
    const value = checkScalar(table.columns[column], op.key[column], context);
    if (value === null || typeof value === "object") throw new WriteValidationError(`${context}: key ${column} is required.`);
    normalised[column] = value;
  }
  return normalised;
}

function checkData(table: string, data: RowData, key: PrimaryKey | null, context: string, mustBePartial: boolean): RowData {
  const def = getTable(table);
  const result: RowData = {};
  for (const [name, value] of Object.entries(data)) {
    const column = def.columns[name];
    if (!column) throw new WriteValidationError(`${context}: ${table} has no column "${name}".`);
    if (def.primaryKey.includes(name)) {
      if (key && String(key[name]) !== String(value)) {
        throw new WriteValidationError(`${context}: primary key column ${name} cannot be changed.`);
      }
      continue; // the key is carried separately
    }
    // A patch may set a NOT NULL column to a value but never to null, same as an upsert.
    result[name] = checkScalar(column, value, context);
  }
  if (mustBePartial && Object.keys(result).length === 0) {
    throw new WriteValidationError(`${context}: nothing to update.`);
  }
  return result;
}

function nowValue(kind: "date" | "timestamp", now: Date): string {
  return kind === "date" ? now.toISOString().slice(0, 10) : now.toISOString();
}

/**
 * Validates operations against the table registry and freezes everything that would otherwise
 * differ between databases or between the original write and a later replay: column defaults
 * (SYSDATE, 0, 'ACTIVE'...) are resolved here, once, into `insertDefaults`.
 */
export function prepareOps(ops: readonly WriteOp[], now: Date): WriteOp[] {
  if (ops.length === 0) throw new WriteValidationError("A write batch needs at least one operation.");
  return ops.map((op) => {
    const context = describe(op);
    const table = getTable(op.table);

    if (op.kind === "delete") return { kind: "delete", table: op.table, key: checkKey(op, context) };

    if (op.kind === "patchWhere") {
      const entries = Object.entries(op.where);
      if (entries.length === 0) throw new WriteValidationError(`${context}: a filter is required.`);
      const where: Record<string, string | number> = {};
      for (const [name, value] of entries) {
        const column = table.columns[name];
        if (!column) throw new WriteValidationError(`${context}: ${op.table} has no column "${name}".`);
        const checked = checkScalar(column, value, context);
        if (checked === null || typeof checked === "object") throw new WriteValidationError(`${context}: filter ${name} is required.`);
        where[name] = checked;
      }
      return { kind: "patchWhere", table: op.table, where, data: checkData(op.table, op.data, null, context, true) };
    }

    const key = checkKey(op, context);
    if (op.kind === "patch") {
      return { kind: "patch", table: op.table, key, data: checkData(op.table, op.data, key, context, true) };
    }

    const data = checkData(op.table, op.data, key, context, false);
    const insertDefaults: RowData = {};
    for (const column of Object.values(table.columns)) {
      if (table.primaryKey.includes(column.name) || column.name in data) continue;
      if (column.defaultNow && (column.kind === "date" || column.kind === "timestamp")) {
        insertDefaults[column.name] = nowValue(column.defaultNow, now);
      } else if (column.defaultValue !== undefined) {
        insertDefaults[column.name] = column.defaultValue;
      } else if (column.notNull && !column.identity && !column.sequence) {
        throw new WriteValidationError(`${context}: ${column.name} is required (NOT NULL, no default).`);
      }
    }
    return { kind: "upsert", table: op.table, key, data, insertDefaults };
  });
}

/** Stable identity of one row, used in logs and for conflict detection. */
export function describeKey(table: string, key: PrimaryKey): string {
  return `${table}#${documentId(table, key)}`;
}
