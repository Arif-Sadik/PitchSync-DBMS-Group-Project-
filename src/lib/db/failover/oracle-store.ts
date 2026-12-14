import oracledb, { type BindParameters, type Connection, type Pool, type PoolAttributes } from "oracledb";
import { z } from "zod";

import { MissingRowError } from "./errors";
import { getTable, isObjectValue, type ColumnDef } from "./registry";
import type { ColumnValue, DataStore, NumericRange, PrimaryKey, RowData, WriteOp } from "./types";
import { withTimeout } from "./util";

const oracleEnvSchema = z.object({
  ORACLE_USER: z.string().trim().min(1),
  ORACLE_PASSWORD: z.string().min(1),
  ORACLE_CONNECT_STRING: z.string().trim().min(1),
});

export interface OracleStoreOptions {
  poolAlias?: string;
  user?: string;
  password?: string;
  connectString?: string;
  connectTimeoutSec?: number;
}

type BindMap = Record<string, string | number | null>;

function bindValueExpr(
  column: ColumnDef,
  value: ColumnValue,
  bindPrefix: string,
  binds: BindMap,
): string {
  if (value === null) {
    // Literal NULL prevents ORA-00932 untyped bind errors for DATE/TIMESTAMP/OBJECT columns.
    return "NULL";
  }

  switch (column.kind) {
    case "number":
    case "string":
      binds[bindPrefix] = value as string | number;
      return `:${bindPrefix}`;
    case "date":
      binds[bindPrefix] = value as string;
      return `TO_DATE(:${bindPrefix}, 'YYYY-MM-DD')`;
    case "timestamp": {
      const iso = new Date(value as string).toISOString();
      binds[bindPrefix] = iso;
      return `TO_TIMESTAMP(:${bindPrefix}, 'YYYY-MM-DD"T"HH24:MI:SS.FF3"Z"')`;
    }
    case "object": {
      if (!isObjectValue(value) || !column.objectType || !column.attributes?.length) {
        return "NULL";
      }
      const args = column.attributes.map((attr, index) => {
        const key = `${bindPrefix}_${index}`;
        binds[key] = (value[attr] ?? null) as string | number | null;
        return `:${key}`;
      });
      return `${column.objectType}(${args.join(", ")})`;
    }
  }
}

export class OracleDataStore implements DataStore {
  readonly name = "oracle" as const;
  private poolPromise: Promise<Pool> | undefined;
  private readonly poolAlias: string;

  constructor(private readonly options: OracleStoreOptions = {}) {
    this.poolAlias = options.poolAlias ?? "pitchsync-failover";
  }

  private getPoolAttributes(): PoolAttributes {
    const parsed = oracleEnvSchema.safeParse({
      ORACLE_USER: this.options.user ?? process.env.ORACLE_USER,
      ORACLE_PASSWORD: this.options.password ?? process.env.ORACLE_PASSWORD,
      ORACLE_CONNECT_STRING: this.options.connectString ?? process.env.ORACLE_CONNECT_STRING,
    });

    if (!parsed.success) {
      throw new Error(
        "Oracle server configuration is incomplete. Check ORACLE_USER, ORACLE_PASSWORD, and ORACLE_CONNECT_STRING.",
      );
    }

    return {
      user: parsed.data.ORACLE_USER,
      password: parsed.data.ORACLE_PASSWORD,
      connectString: parsed.data.ORACLE_CONNECT_STRING,
      poolAlias: this.poolAlias,
      poolMin: 0,
      poolMax: 6,
      poolIncrement: 1,
      poolTimeout: 60,
      queueTimeout: 5_000,
      stmtCacheSize: 30,
      connectTimeout: this.options.connectTimeoutSec ?? 5,
    };
  }

  private async getPool(): Promise<Pool> {
    if (!this.poolPromise) {
      this.poolPromise = oracledb.createPool(this.getPoolAttributes()).catch((error) => {
        this.poolPromise = undefined;
        throw error;
      });
    }
    return this.poolPromise;
  }

  async withConnection<T>(operation: (connection: Connection) => Promise<T>, callTimeoutMs?: number): Promise<T> {
    const pool = await this.getPool();
    let connection: Connection;
    try {
      connection = await pool.getConnection();
    } catch (error) {
      // Clear cached pool if it closed/errored so a future recovery probe can recreate it.
      this.poolPromise = undefined;
      throw error;
    }

    if (callTimeoutMs && callTimeoutMs > 0) {
      connection.callTimeout = callTimeoutMs;
    }

    try {
      return await operation(connection);
    } finally {
      await connection.close().catch(() => undefined);
    }
  }

  async ping(timeoutMs: number): Promise<void> {
    await withTimeout(
      this.withConnection(async (connection) => {
        await connection.execute("SELECT 1 FROM dual");
      }, timeoutMs),
      timeoutMs,
      "Oracle 19c ping",
    );
  }

  async maxNumeric(tableName: string, columnName: string, range?: NumericRange): Promise<number | null> {
    const def = getTable(tableName);
    const column = def.columns[columnName];
    if (!column || column.kind !== "number") {
      throw new Error(`Column ${tableName}.${columnName} is not a numeric column.`);
    }

    return this.withConnection(async (connection) => {
      const binds: BindParameters = range ? { minVal: range.min, maxVal: range.max } : {};
      const whereClause = range ? `WHERE ${columnName} BETWEEN :minVal AND :maxVal` : "";
      const result = await connection.execute<{ MAX_VAL: number | null }>(
        `SELECT MAX(${columnName}) AS MAX_VAL FROM ${tableName} ${whereClause}`,
        binds,
        { outFormat: oracledb.OUT_FORMAT_OBJECT },
      );
      const val = result.rows?.[0]?.MAX_VAL;
      return typeof val === "number" ? val : null;
    });
  }

  async applyBatch(ops: readonly WriteOp[]): Promise<void> {
    await this.withConnection(async (connection) => {
      try {
        for (let i = 0; i < ops.length; i += 1) {
          await this.executeOp(connection, ops[i], i);
        }
        await connection.commit();
      } catch (error) {
        await connection.rollback().catch(() => undefined);
        throw error;
      }
    });
  }

  async close(): Promise<void> {
    const promise = this.poolPromise;
    this.poolPromise = undefined;
    if (!promise) return;
    const pool = await promise.catch(() => null);
    if (pool) await pool.close(0).catch(() => undefined);
  }

  private async executeOp(connection: Connection, op: WriteOp, opIndex: number): Promise<void> {
    switch (op.kind) {
      case "upsert":
        return this.executeUpsert(connection, op, opIndex);
      case "patch":
        return this.executePatch(connection, op.table, op.key, op.data, opIndex, true);
      case "patchWhere":
        return this.executePatch(connection, op.table, op.where, op.data, opIndex, false);
      case "delete":
        return this.executeDelete(connection, op.table, op.key, opIndex);
    }
  }

  private async executeUpsert(
    connection: Connection,
    op: Extract<WriteOp, { kind: "upsert" }>,
    opIndex: number,
  ): Promise<void> {
    const def = getTable(op.table);
    const binds: BindMap = {};

    const sourceExprs = def.primaryKey.map((pkCol, idx) => {
      const expr = bindValueExpr(def.columns[pkCol], op.key[pkCol], `pk_${opIndex}_${idx}`, binds);
      return `${expr} AS ${pkCol}`;
    });

    const onClause = def.primaryKey.map((pkCol) => `t.${pkCol} = s.${pkCol}`).join(" AND ");

    const updateCols = Object.keys(op.data).filter((col) => !def.primaryKey.includes(col));
    const updateClause =
      updateCols.length > 0
        ? `WHEN MATCHED THEN UPDATE SET ${updateCols
            .map((col, idx) => `t.${col} = ${bindValueExpr(def.columns[col], op.data[col], `u_${opIndex}_${idx}`, binds)}`)
            .join(", ")}`
        : "";

    const insertRow: RowData = { ...(op.insertDefaults ?? {}), ...op.data, ...op.key };
    const insertCols = Object.keys(insertRow);
    const insertExprs = insertCols.map((col, idx) =>
      bindValueExpr(def.columns[col], insertRow[col], `ins_${opIndex}_${idx}`, binds),
    );

    const sql = [
      `MERGE INTO ${op.table} t`,
      `USING (SELECT ${sourceExprs.join(", ")} FROM dual) s`,
      `ON (${onClause})`,
      updateClause,
      `WHEN NOT MATCHED THEN INSERT (${insertCols.join(", ")}) VALUES (${insertExprs.join(", ")})`,
    ]
      .filter(Boolean)
      .join("\n");

    await connection.execute(sql, binds, { autoCommit: false });
  }

  private async executePatch(
    connection: Connection,
    tableName: string,
    where: PrimaryKey | Record<string, string | number>,
    data: RowData,
    opIndex: number,
    requireMatch: boolean,
  ): Promise<void> {
    const def = getTable(tableName);
    const binds: BindMap = {};

    const setCols = Object.keys(data);
    const setClause = setCols
      .map((col, idx) => `${col} = ${bindValueExpr(def.columns[col], data[col], `s_${opIndex}_${idx}`, binds)}`)
      .join(", ");

    const whereCols = Object.keys(where);
    const whereClause = whereCols
      .map((col, idx) => {
        const colDef = def.columns[col];
        if (!colDef) throw new Error(`${tableName} has no column "${col}".`);
        return `${col} = ${bindValueExpr(colDef, where[col], `w_${opIndex}_${idx}`, binds)}`;
      })
      .join(" AND ");

    const result = await connection.execute(
      `UPDATE ${tableName} SET ${setClause} WHERE ${whereClause}`,
      binds,
      { autoCommit: false },
    );

    if (requireMatch && (!result.rowsAffected || result.rowsAffected === 0)) {
      throw new MissingRowError(tableName, JSON.stringify(where));
    }
  }

  private async executeDelete(
    connection: Connection,
    tableName: string,
    key: PrimaryKey,
    opIndex: number,
  ): Promise<void> {
    const def = getTable(tableName);
    const binds: BindMap = {};
    const whereClause = def.primaryKey
      .map((pkCol, idx) => `${pkCol} = ${bindValueExpr(def.columns[pkCol], key[pkCol], `d_${opIndex}_${idx}`, binds)}`)
      .join(" AND ");

    await connection.execute(`DELETE FROM ${tableName} WHERE ${whereClause}`, binds, { autoCommit: false });
  }
}
