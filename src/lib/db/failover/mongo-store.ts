import { existsSync } from "node:fs";
import { type ClientSession, type Db, MongoClient } from "mongodb";

import { resolveMongoUri, type FailoverConfig } from "./config";
import { MissingRowError } from "./errors";
import { documentId, getTable, tableNames } from "./registry";
import type { DataStore, NumericRange, WriteOp } from "./types";
import { withTimeout } from "./util";

export interface MongoConnectionOptions {
  uri: string | undefined;
  password: string | undefined;
  dbName: string;
  serverSelectionTimeoutMs: number;
  useTransactions: boolean;
}

export type MongoDoc = Record<string, unknown> & { _id: string };

/**
 * Ensures MongoDB collections exist and adds primary/foreign-key & unique indexes matching the
 * Oracle schema. Unique constraints use partial filters on non-null values so nullable Oracle
 * columns (e.g., `person.email`, `person.nid_number`) behave identically.
 */
export async function ensureMongoIndexes(db: Db): Promise<void> {
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));

  for (const name of tableNames()) {
    if (!existing.has(name)) {
      await db.createCollection(name).catch(() => undefined);
    }
    const def = getTable(name);
    const col = db.collection<MongoDoc>(name);

    // Composite PK field index + single-field PK lookup index
    const pkSpec: Record<string, 1> = {};
    for (const pk of def.primaryKey) pkSpec[pk] = 1;
    await col.createIndex(pkSpec, { unique: true, name: `pk_${name}` });

    // Foreign key lookup indexes
    for (let i = 0; i < def.foreignKeys.length; i += 1) {
      const fk = def.foreignKeys[i];
      const fkSpec: Record<string, 1> = {};
      for (const fkCol of fk.columns) fkSpec[fkCol] = 1;
      await col.createIndex(fkSpec, { name: `fk_${name}_${i}` });
    }

    // Unique constraints (allow multiple nulls like Oracle)
    for (let i = 0; i < def.uniques.length; i += 1) {
      const cols = def.uniques[i];
      const uSpec: Record<string, 1> = {};
      const partialFilter: Record<string, unknown> = {};
      for (const uCol of cols) {
        uSpec[uCol] = 1;
        partialFilter[uCol] = { $exists: true, $type: ["string", "number", "double", "int", "long"] };
      }
      await col.createIndex(uSpec, {
        unique: true,
        partialFilterExpression: partialFilter,
        name: `uq_${name}_${i}`,
      });
    }
  }
}

export class MongoDataStore implements DataStore {
  readonly name = "mongo" as const;
  private clientPromise: Promise<MongoClient> | undefined;

  constructor(private readonly options: MongoConnectionOptions) {}

  static fromConfig(config: FailoverConfig): MongoDataStore {
    return new MongoDataStore({
      uri: config.mongo.uri,
      password: config.mongo.password,
      dbName: config.mongo.dbName,
      serverSelectionTimeoutMs: config.mongo.serverSelectionTimeoutMs,
      useTransactions: config.mongo.useTransactions,
    });
  }

  async getClient(): Promise<MongoClient> {
    if (!this.clientPromise) {
      const uri = resolveMongoUri(this.options.uri, this.options.password);
      const macCaFile =
        process.platform === "darwin" && existsSync("/etc/ssl/cert.pem")
          ? "/etc/ssl/cert.pem"
          : undefined;
      const tlsCAFile = process.env.MONGODB_TLS_CA_FILE || macCaFile;

      const client = new MongoClient(uri, {
        serverSelectionTimeoutMS: this.options.serverSelectionTimeoutMs,
        connectTimeoutMS: this.options.serverSelectionTimeoutMs,
        maxPoolSize: 10,
        ...(tlsCAFile ? { tlsCAFile } : {}),
      });
      this.clientPromise = client.connect().catch((error) => {
        this.clientPromise = undefined;
        throw error;
      });
    }
    return this.clientPromise;
  }

  async getDb(): Promise<Db> {
    const client = await this.getClient();
    return client.db(this.options.dbName);
  }

  async ping(timeoutMs: number): Promise<void> {
    await withTimeout(
      (async () => {
        const db = await this.getDb();
        await db.command({ ping: 1 });
      })(),
      timeoutMs,
      "MongoDB ping",
    );
  }

  async maxNumeric(tableName: string, columnName: string, range?: NumericRange): Promise<number | null> {
    const def = getTable(tableName);
    const column = def.columns[columnName];
    if (!column || column.kind !== "number") {
      throw new Error(`Column ${tableName}.${columnName} is not a numeric column.`);
    }

    const db = await this.getDb();
    const filter: Record<string, unknown> = range
      ? { [columnName]: { $gte: range.min, $lte: range.max } }
      : { [columnName]: { $type: "number" } };

    const doc = await db
      .collection<MongoDoc>(tableName)
      .find(filter, { projection: { [columnName]: 1 } })
      .sort({ [columnName]: -1 })
      .limit(1)
      .next();

    const value = doc?.[columnName];
    return typeof value === "number" ? value : null;
  }

  async applyBatch(ops: readonly WriteOp[]): Promise<void> {
    const client = await this.getClient();
    const db = client.db(this.options.dbName);

    if (this.options.useTransactions && ops.length > 1) {
      const session = client.startSession();
      try {
        await session.withTransaction(async () => {
          for (const op of ops) {
            await this.executeOp(db, op, session);
          }
        });
      } finally {
        await session.endSession();
      }
      return;
    }

    for (const op of ops) {
      await this.executeOp(db, op, undefined);
    }
  }

  async close(): Promise<void> {
    const promise = this.clientPromise;
    this.clientPromise = undefined;
    if (!promise) return;
    const client = await promise.catch(() => null);
    if (client) await client.close().catch(() => undefined);
  }

  private async executeOp(db: Db, op: WriteOp, session: ClientSession | undefined): Promise<void> {
    const sessionOpt = session ? { session } : {};

    switch (op.kind) {
      case "upsert": {
        const id = documentId(op.table, op.key);
        const col = db.collection<MongoDoc>(op.table);
        const setFields: Record<string, unknown> = { ...op.key, ...op.data };
        const defaultsOnly: Record<string, unknown> = {};
        if (op.insertDefaults) {
          for (const [k, v] of Object.entries(op.insertDefaults)) {
            if (!(k in setFields)) defaultsOnly[k] = v;
          }
        }
        const updateDoc: Record<string, unknown> = { $set: setFields };
        if (Object.keys(defaultsOnly).length > 0) {
          updateDoc.$setOnInsert = defaultsOnly;
        }
        await col.updateOne({ _id: id }, updateDoc, { upsert: true, ...sessionOpt });
        return;
      }
      case "patch": {
        const id = documentId(op.table, op.key);
        const col = db.collection<MongoDoc>(op.table);
        const res = await col.updateOne({ _id: id }, { $set: { ...op.data } }, sessionOpt);
        if (res.matchedCount === 0) {
          throw new MissingRowError(op.table, id);
        }
        return;
      }
      case "patchWhere": {
        const col = db.collection<MongoDoc>(op.table);
        await col.updateMany({ ...op.where }, { $set: { ...op.data } }, sessionOpt);
        return;
      }
      case "delete": {
        const id = documentId(op.table, op.key);
        const col = db.collection<MongoDoc>(op.table);
        await col.deleteOne({ _id: id }, sessionOpt);
        return;
      }
    }
  }
}
