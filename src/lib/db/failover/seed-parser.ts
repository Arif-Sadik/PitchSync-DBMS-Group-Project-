import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

import { prepareOps } from "./ops";
import { documentId, getTable, tableNames } from "./registry";
import type { ColumnValue, PrimaryKey, RowData, WriteOp } from "./types";

export const DEFAULT_SEED_FILES = [
  "database/seeds/v003_demo_data.sql",
  "database/seeds/V004__seed_integrity_access.sql",
  "database/seeds/V005__seed_integrity_demo.sql",
] as const;

export interface ParsedSeedData {
  ops: WriteOp[];
  countsByTable: Record<string, number>;
  totalRows: number;
}

function stripSqlComments(sql: string): string {
  let out = "";
  let inString = false;
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inString) {
      out += ch;
      if (ch === "'" && next === "'") {
        out += next;
        i += 2;
        continue;
      }
      if (ch === "'") inString = false;
      i += 1;
      continue;
    }

    if (ch === "'") {
      inString = true;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === "-" && next === "-") {
      while (i < sql.length && sql[i] !== "\n") i += 1;
      continue;
    }

    if (ch === "/" && next === "*") {
      i += 2;
      while (i < sql.length && !(sql[i] === "*" && sql[i + 1] === "/")) i += 1;
      i += 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function splitStatements(sql: string): string[] {
  const statements: string[] = [];
  let current = "";
  let inString = false;
  let i = 0;

  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inString) {
      current += ch;
      if (ch === "'" && next === "'") {
        current += next;
        i += 2;
        continue;
      }
      if (ch === "'") inString = false;
      i += 1;
      continue;
    }

    if (ch === "'") {
      inString = true;
      current += ch;
      i += 1;
      continue;
    }

    if (ch === ";") {
      const trimmed = current.trim();
      if (trimmed) statements.push(trimmed);
      current = "";
      i += 1;
      continue;
    }

    current += ch;
    i += 1;
  }

  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

function splitTopLevelComma(input: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  let inString = false;
  let i = 0;

  while (i < input.length) {
    const ch = input[i];
    const next = input[i + 1];

    if (inString) {
      current += ch;
      if (ch === "'" && next === "'") {
        current += next;
        i += 2;
        continue;
      }
      if (ch === "'") inString = false;
      i += 1;
      continue;
    }

    if (ch === "'") {
      inString = true;
      current += ch;
    } else if (ch === "(") {
      depth += 1;
      current += ch;
    } else if (ch === ")") {
      depth -= 1;
      current += ch;
    } else if (ch === "," && depth === 0) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
    i += 1;
  }

  const last = current.trim();
  if (last) parts.push(last);
  return parts;
}

function extractBalancedParens(text: string, openIndex: number): { content: string; endIndex: number } {
  let depth = 0;
  let inString = false;
  let i = openIndex;

  while (i < text.length) {
    const ch = text[i];
    const next = text[i + 1];

    if (inString) {
      if (ch === "'" && next === "'") {
        i += 2;
        continue;
      }
      if (ch === "'") inString = false;
      i += 1;
      continue;
    }

    if (ch === "'") {
      inString = true;
    } else if (ch === "(") {
      depth += 1;
    } else if (ch === ")") {
      depth -= 1;
      if (depth === 0) {
        return { content: text.slice(openIndex + 1, i), endIndex: i };
      }
    }
    i += 1;
  }

  throw new Error(`Unbalanced parentheses in SQL near: ${text.slice(openIndex, openIndex + 80)}`);
}

function unquoteSqlString(literal: string): string {
  return literal.slice(1, -1).replaceAll("''", "'");
}

function parseTimestampText(text: string): string {
  const normalized = text.includes("T") ? text : text.replace(" ", "T");
  const withZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(normalized) ? normalized : `${normalized}Z`;
  const dt = new Date(withZone);
  if (Number.isNaN(dt.getTime())) {
    throw new Error(`Invalid seed timestamp literal: "${text}"`);
  }
  return dt.toISOString();
}

interface SeedRuntime {
  now: Date;
  sequences: Map<string, number>;
  tableIdentities: Map<string, number>;
  vars: Map<string, string | number>;
  tables: Map<string, Map<string, RowData>>;
}

function splitConcatTopLevel(expr: string): string[] {
  const parts: string[] = [];
  let current = "";
  let depth = 0;
  let inString = false;
  let i = 0;

  while (i < expr.length) {
    const ch = expr[i];
    const next = expr[i + 1];

    if (inString) {
      current += ch;
      if (ch === "'" && next === "'") {
        current += next;
        i += 2;
        continue;
      }
      if (ch === "'") inString = false;
      i += 1;
      continue;
    }

    if (ch === "'") {
      inString = true;
      current += ch;
    } else if (ch === "(") {
      depth += 1;
      current += ch;
    } else if (ch === ")") {
      depth -= 1;
      current += ch;
    } else if (ch === "|" && next === "|" && depth === 0) {
      parts.push(current.trim());
      current = "";
      i += 2;
      continue;
    } else {
      current += ch;
    }
    i += 1;
  }

  const tail = current.trim();
  if (tail) parts.push(tail);
  return parts;
}

function evalExpression(
  expr: string,
  runtime: SeedRuntime,
  columnObjectAttrs?: string[],
): ColumnValue {
  const trimmed = expr.trim();

  const concatParts = splitConcatTopLevel(trimmed);
  if (concatParts.length > 1) {
    return concatParts.map((part) => String(evalExpression(part, runtime) ?? "")).join("");
  }

  const toCharMatch = /^TO_CHAR\s*\(([\s\S]+)\)$/i.exec(trimmed);
  if (toCharMatch) {
    const inner = evalExpression(toCharMatch[1], runtime);
    return inner === null ? null : String(inner);
  }

  if (/^NULL$/i.test(trimmed)) return null;
  if (/^SYSDATE$/i.test(trimmed)) return runtime.now.toISOString().slice(0, 10);
  if (/^SYSTIMESTAMP$/i.test(trimmed)) return runtime.now.toISOString();

  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return unquoteSqlString(trimmed);
  }

  const dateMatch = /^DATE\s+'([^']+)'$/i.exec(trimmed);
  if (dateMatch) return dateMatch[1];

  const tsMatch = /^TIMESTAMP\s+'([^']+)'$/i.exec(trimmed);
  if (tsMatch) return parseTimestampText(tsMatch[1]);

  const seqNextMatch = /^([a-z_][a-z0-9_]*)\.NEXTVAL$/i.exec(trimmed);
  if (seqNextMatch) {
    const seq = seqNextMatch[1].toLowerCase();
    const next = (runtime.sequences.get(seq) ?? 0) + 1;
    runtime.sequences.set(seq, next);
    return next;
  }

  const seqCurrMatch = /^([a-z_][a-z0-9_]*)\.CURRVAL$/i.exec(trimmed);
  if (seqCurrMatch) {
    const seq = seqCurrMatch[1].toLowerCase();
    const val = runtime.sequences.get(seq);
    if (val === undefined) throw new Error(`Sequence ${seq}.CURRVAL referenced before NEXTVAL.`);
    return val;
  }

  const objMatch = /^([a-z_][a-z0-9_]*)\s*\(([\s\S]*)\)$/i.exec(trimmed);
  if (objMatch && columnObjectAttrs) {
    const args = splitTopLevelComma(objMatch[2]);
    const obj: Record<string, string | number | null> = {};
    columnObjectAttrs.forEach((attr, idx) => {
      const val = idx < args.length ? evalExpression(args[idx], runtime) : null;
      obj[attr] = val as string | number | null;
    });
    return obj;
  }

  if (/^-?\d+(?:\.\d+)?$/.test(trimmed)) {
    return Number(trimmed);
  }

  const varName = trimmed.toLowerCase();
  if (runtime.vars.has(varName)) {
    return runtime.vars.get(varName)!;
  }

  throw new Error(`Unsupported SQL seed expression: "${trimmed}"`);
}

function getTableRows(runtime: SeedRuntime, tableName: string): Map<string, RowData> {
  let map = runtime.tables.get(tableName);
  if (!map) {
    map = new Map();
    runtime.tables.set(tableName, map);
  }
  return map;
}

function extractKey(tableName: string, row: RowData): PrimaryKey {
  const def = getTable(tableName);
  const key: PrimaryKey = {};
  for (const pkCol of def.primaryKey) {
    const val = row[pkCol];
    if (val === undefined || val === null || typeof val === "object") {
      throw new Error(`Missing primary key column ${tableName}.${pkCol} in seed row.`);
    }
    key[pkCol] = val;
  }
  return key;
}

function allocateTableAutoKeyIfNeeded(tableName: string, row: RowData, runtime: SeedRuntime): void {
  const def = getTable(tableName);
  if (def.primaryKey.length !== 1) return;
  const pkCol = def.primaryKey[0];
  if (row[pkCol] !== undefined) {
    if (typeof row[pkCol] === "number") {
      const seqName = def.columns[pkCol]?.sequence;
      if (seqName) {
        const curr = runtime.sequences.get(seqName) ?? 0;
        if ((row[pkCol] as number) > curr) runtime.sequences.set(seqName, row[pkCol] as number);
      } else {
        const curr = runtime.tableIdentities.get(tableName) ?? 0;
        if ((row[pkCol] as number) > curr) runtime.tableIdentities.set(tableName, row[pkCol] as number);
      }
    }
    return;
  }

  const colDef = def.columns[pkCol];
  if (colDef?.sequence) {
    const next = (runtime.sequences.get(colDef.sequence) ?? 0) + 1;
    runtime.sequences.set(colDef.sequence, next);
    row[pkCol] = next;
    return;
  }

  if (colDef?.identity) {
    const next = (runtime.tableIdentities.get(tableName) ?? 0) + 1;
    runtime.tableIdentities.set(tableName, next);
    row[pkCol] = next;
  }
}

function buildDefaults(tableName: string, now: Date): RowData {
  const def = getTable(tableName);
  const defaults: RowData = {};
  for (const col of Object.values(def.columns)) {
    if (col.defaultValue !== undefined) defaults[col.name] = col.defaultValue;
    else if (col.defaultNow === "date") defaults[col.name] = now.toISOString().slice(0, 10);
    else if (col.defaultNow === "timestamp") defaults[col.name] = now.toISOString();
    else if (!col.notNull && !def.primaryKey.includes(col.name)) defaults[col.name] = null;
  }
  return defaults;
}

function handleInsert(statement: string, runtime: SeedRuntime): void {
  const match = /^INSERT\s+INTO\s+([a-z_][a-z0-9_]*)\s*\(/i.exec(statement);
  if (!match) throw new Error(`Could not parse INSERT statement: ${statement.slice(0, 100)}`);
  const tableName = match[1].toLowerCase();
  const def = getTable(tableName);

  const colsOpen = statement.indexOf("(", match[0].length - 1);
  const colsBlock = extractBalancedParens(statement, colsOpen);
  const columns = splitTopLevelComma(colsBlock.content).map((c) => c.toLowerCase());

  const restAfterCols = statement.slice(colsBlock.endIndex + 1);
  const valuesMatch = /^\s*VALUES\s*\(/i.exec(restAfterCols);
  if (!valuesMatch) throw new Error(`Expected VALUES (...) in INSERT for ${tableName}`);
  const valsOpen = restAfterCols.indexOf("(", valuesMatch[0].length - 1);
  const valsBlock = extractBalancedParens(restAfterCols, valsOpen);
  const valueExprs = splitTopLevelComma(valsBlock.content);

  if (columns.length !== valueExprs.length) {
    throw new Error(`Column/value count mismatch in INSERT INTO ${tableName}: ${columns.length} vs ${valueExprs.length}`);
  }

  const row: RowData = buildDefaults(tableName, runtime.now);
  columns.forEach((colName, idx) => {
    const colDef = def.columns[colName];
    if (!colDef) throw new Error(`Unknown column ${tableName}.${colName} in seed SQL.`);
    row[colName] = evalExpression(valueExprs[idx], runtime, colDef.attributes);
  });

  allocateTableAutoKeyIfNeeded(tableName, row, runtime);

  const tail = restAfterCols.slice(valsBlock.endIndex + 1).trim();
  const retMatch = /^RETURNING\s+([a-z_][a-z0-9_]*)\s+INTO\s+([a-z_][a-z0-9_]*)$/i.exec(tail);
  if (retMatch) {
    const retCol = retMatch[1].toLowerCase();
    const targetVar = retMatch[2].toLowerCase();
    const val = row[retCol];
    if (typeof val !== "number" && typeof val !== "string") {
      throw new Error(`RETURNING ${retCol} produced invalid variable value in ${tableName}`);
    }
    runtime.vars.set(targetVar, val);
  }

  const key = extractKey(tableName, row);
  const id = documentId(tableName, key);
  getTableRows(runtime, tableName).set(id, row);
}

function handleMergeIntegrityAccess(statement: string, runtime: SeedRuntime): void {
  const adminMatch = /(\d+)\s+AS\s+admin_id/i.exec(statement);
  const scopeMatch = /'([^']+)'\s+AS\s+access_scope/i.exec(statement);
  const assignedMatch = /(\d+)\s+AS\s+assigned_by_admin_id/i.exec(statement);
  if (!adminMatch || !scopeMatch || !assignedMatch) {
    throw new Error(`Could not parse MERGE INTO integrity_officer_access: ${statement.slice(0, 120)}`);
  }

  const row: RowData = {
    ...buildDefaults("integrity_officer_access", runtime.now),
    admin_id: Number(adminMatch[1]),
    access_scope: scopeMatch[1],
    assigned_by_admin_id: Number(assignedMatch[1]),
    assigned_at: runtime.now.toISOString(),
    is_deleted: 0,
  };
  const key = extractKey("integrity_officer_access", row);
  getTableRows(runtime, "integrity_officer_access").set(documentId("integrity_officer_access", key), row);
}

function handleV005NormalizationUpdate(statement: string, runtime: SeedRuntime): boolean {
  if (/^UPDATE\s+investigates\b/i.test(statement)) {
    const accessRows = getTableRows(runtime, "integrity_officer_access");
    const managerAdminIds = new Set<number>();
    for (const row of accessRows.values()) {
      if (row.access_scope === "MANAGER" && row.is_deleted === 0 && typeof row.admin_id === "number") {
        managerAdminIds.add(row.admin_id);
      }
    }
    for (const row of getTableRows(runtime, "investigates").values()) {
      if (row.is_deleted === 0 && typeof row.admin_id === "number" && managerAdminIds.has(row.admin_id)) {
        row.is_deleted = 1;
      }
    }
    return true;
  }

  if (/^UPDATE\s+case_record\b/i.test(statement)) {
    const activeCases = new Set<number>();
    for (const row of getTableRows(runtime, "investigates").values()) {
      if (row.is_deleted === 0 && typeof row.case_id === "number") {
        activeCases.add(row.case_id);
      }
    }
    for (const row of getTableRows(runtime, "case_record").values()) {
      if (row.status === "OPEN" && row.is_deleted === 0 && typeof row.case_id === "number" && activeCases.has(row.case_id)) {
        row.status = "UNDER_INVESTIGATION";
      }
    }
    return true;
  }

  return false;
}

function preprocessPlsqlVariables(statement: string, runtime: SeedRuntime): string[] {
  const trimmed = statement.trim();
  const declVarMatch = /^([a-z_][a-z0-9_]*)\s+NUMBER\s*(?::=\s*(\d+))?$/i.exec(trimmed);
  if (declVarMatch) {
    if (declVarMatch[2] !== undefined) {
      runtime.vars.set(declVarMatch[1].toLowerCase(), Number(declVarMatch[2]));
    }
    return [];
  }

  if (/^BEGIN\b/i.test(trimmed)) {
    const remainder = trimmed.replace(/^BEGIN\b\s*/i, "").trim();
    return remainder ? [remainder] : [];
  }

  // Strip PL/SQL `DECLARE ... BEGIN` wrapper if a single block has no variable declarations.
  if (/^DECLARE\b/i.test(trimmed)) {
    const lines = trimmed.split(/\r?\n/);
    const outLines: string[] = [];
    let pastBegin = false;
    for (const line of lines) {
      if (!pastBegin) {
        const declMatch = /^\s*([a-z_][a-z0-9_]*)\s+NUMBER\s*:=\s*(\d+)\s*;?\s*$/i.exec(line);
        if (declMatch) {
          runtime.vars.set(declMatch[1].toLowerCase(), Number(declMatch[2]));
        }
        if (/^\s*BEGIN\b/i.test(line)) {
          pastBegin = true;
        }
        continue;
      }
      outLines.push(line);
    }
    const remainder = outLines.join("\n").trim();
    return remainder ? [remainder] : [];
  }

  return [trimmed];
}

export function parseSeedSqlScripts(
  scripts: readonly string[],
  now: Date = new Date("2026-09-01T12:00:00.000Z"),
): ParsedSeedData {
  const runtime: SeedRuntime = {
    now,
    sequences: new Map([
      ["seq_player_person", 100000],
      ["seq_admin_person", 200000],
      ["seq_match_id", 0],
      ["seq_complaint_id", 0],
      ["seq_case_id", 0],
    ]),
    tableIdentities: new Map(),
    vars: new Map(),
    tables: new Map(),
  };

  for (const rawSql of scripts) {
    const clean = stripSqlComments(rawSql);
    const statements = splitStatements(clean);

    for (const rawStmt of statements) {
      for (const stmt of preprocessPlsqlVariables(rawStmt, runtime)) {
        if (
          stmt === "/" ||
          /^(SET\s+DEFINE|COMMIT|END|BEGIN|EXCEPTION|RAISE|ROLLBACK)\b/i.test(stmt) ||
          /^DBMS_OUTPUT\./i.test(stmt) ||
          /^[a-z_][a-z0-9_]*\s+NUMBER\b/i.test(stmt)
        ) {
          continue;
        }

        if (/^INSERT\s+INTO\b/i.test(stmt)) {
          handleInsert(stmt, runtime);
          continue;
        }

        if (/^MERGE\s+INTO\s+integrity_officer_access\b/i.test(stmt)) {
          handleMergeIntegrityAccess(stmt, runtime);
          continue;
        }

        if (handleV005NormalizationUpdate(stmt, runtime)) {
          continue;
        }

        throw new Error(`Unsupported statement in seed script: ${stmt.slice(0, 120)}`);
      }
    }
  }

  const orderedTables = tableNames();
  const seenTables = new Set<string>();
  const ops: WriteOp[] = [];
  const countsByTable: Record<string, number> = {};

  // Emit parent tables before child tables based on foreign keys for clean dependency ordering.
  const remaining = new Set(runtime.tables.keys());
  while (remaining.size > 0) {
    let progressed = false;
    for (const name of orderedTables) {
      if (!remaining.has(name)) continue;
      const def = getTable(name);
      const depsReady = def.foreignKeys.every(
        (fk) => fk.refTable === name || !remaining.has(fk.refTable) || seenTables.has(fk.refTable),
      );
      if (!depsReady) continue;

      const rows = runtime.tables.get(name)!;
      countsByTable[name] = rows.size;
      for (const row of rows.values()) {
        const key = extractKey(name, row);
        const data: RowData = {};
        for (const [col, val] of Object.entries(row)) {
          if (!def.primaryKey.includes(col)) data[col] = val;
        }
        ops.push({ kind: "upsert", table: name, key, data });
      }
      remaining.delete(name);
      seenTables.add(name);
      progressed = true;
    }

    if (!progressed) {
      // Break any self-referential / circular dependency cleanly by emitting remaining tables.
      for (const name of [...remaining]) {
        const def = getTable(name);
        const rows = runtime.tables.get(name)!;
        countsByTable[name] = rows.size;
        for (const row of rows.values()) {
          const key = extractKey(name, row);
          const data: RowData = {};
          for (const [col, val] of Object.entries(row)) {
            if (!def.primaryKey.includes(col)) data[col] = val;
          }
          ops.push({ kind: "upsert", table: name, key, data });
        }
        remaining.delete(name);
      }
    }
  }

  return {
    ops: prepareOps(ops, now),
    countsByTable,
    totalRows: ops.length,
  };
}

export async function parseDefaultSeedFiles(rootDir = process.cwd(), now?: Date): Promise<ParsedSeedData> {
  const contents = await Promise.all(
    DEFAULT_SEED_FILES.map((relPath) => readFile(resolve(rootDir, relPath), "utf8")),
  );
  return parseSeedSqlScripts(contents, now);
}
