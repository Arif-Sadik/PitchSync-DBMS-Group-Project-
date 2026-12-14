import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import bcrypt from "bcryptjs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AuthFailoverRepository } from "@/lib/db/failover/auth-repository";
import { loadFailoverConfig, type FailoverConfig } from "@/lib/db/failover/config";
import {
  MissingRowError,
  NoDatabaseAvailableError,
  OperationTimeoutError,
  WriteRejectedError,
} from "@/lib/db/failover/errors";
import { FailoverCoordinator } from "@/lib/db/failover/failover-coordinator";
import { PlayersFailoverRepository } from "@/lib/db/failover/players-repository";
import { documentId } from "@/lib/db/failover/registry";
import { TempJsonEngine } from "@/lib/db/failover/temp-json-engine";
import type { DataStore, Logger, NumericRange, TargetName, WriteOp } from "@/lib/db/failover/types";

class InMemoryDataStore implements DataStore {
  down = false;
  latencyMs = 0;
  connectErrorFactory: () => Error = () => new Error("ORA-12541: TNS:no listener");
  onApplyHook?: (ops: readonly WriteOp[]) => void;

  readonly tables = new Map<string, Map<string, Record<string, unknown>>>();

  constructor(readonly name: TargetName) {}

  private tableMap(table: string): Map<string, Record<string, unknown>> {
    let map = this.tables.get(table);
    if (!map) {
      map = new Map();
      this.tables.set(table, map);
    }
    return map;
  }

  async ping(timeoutMs: number): Promise<void> {
    if (this.latencyMs > timeoutMs) {
      await new Promise((r) => setTimeout(r, timeoutMs + 20));
    }
    if (this.down) throw this.connectErrorFactory();
  }

  async maxNumeric(table: string, column: string, range?: NumericRange): Promise<number | null> {
    if (this.down) throw this.connectErrorFactory();
    let max: number | null = null;
    for (const row of this.tableMap(table).values()) {
      const val = row[column];
      if (typeof val !== "number") continue;
      if (range && (val < range.min || val > range.max)) continue;
      if (max === null || val > max) max = val;
    }
    return max;
  }

  async applyBatch(ops: readonly WriteOp[]): Promise<void> {
    if (this.down) throw this.connectErrorFactory();
    this.onApplyHook?.(ops);

    // Clone tables for transactional rollback in fake store
    const snapshot = new Map<string, Map<string, Record<string, unknown>>>();
    for (const [t, rows] of this.tables.entries()) {
      const clonedRows = new Map<string, Record<string, unknown>>();
      for (const [id, r] of rows.entries()) clonedRows.set(id, { ...r });
      snapshot.set(t, clonedRows);
    }

    try {
      for (const op of ops) {
        const rows = this.tableMap(op.table);
        if (op.kind === "upsert") {
          const id = documentId(op.table, op.key);
          const existing = rows.get(id);
          rows.set(id, {
            ...(existing ? existing : (op.insertDefaults ?? {})),
            ...op.key,
            ...op.data,
          });
        } else if (op.kind === "patch") {
          const id = documentId(op.table, op.key);
          const existing = rows.get(id);
          if (!existing) throw new MissingRowError(op.table, id);
          rows.set(id, { ...existing, ...op.data });
        } else if (op.kind === "patchWhere") {
          for (const [id, row] of rows.entries()) {
            const matches = Object.entries(op.where).every(([k, v]) => row[k] === v);
            if (matches) rows.set(id, { ...row, ...op.data });
          }
        } else if (op.kind === "delete") {
          rows.delete(documentId(op.table, op.key));
        }
      }
    } catch (error) {
      this.tables.clear();
      for (const [t, rows] of snapshot.entries()) this.tables.set(t, rows);
      throw error;
    }
  }

  getRow(table: string, key: Record<string, string | number>): Record<string, unknown> | undefined {
    return this.tables.get(table)?.get(documentId(table, key));
  }
}

interface LogRecord {
  level: string;
  message: string;
}

function createMemoryLogger() {
  const entries: LogRecord[] = [];
  const logger: Logger = {
    info: (message) => entries.push({ level: "info", message }),
    warn: (message) => entries.push({ level: "warn", message }),
    error: (message) => entries.push({ level: "error", message }),
  };
  return { entries, logger };
}

function makeConfig(tempDir: string, overrides: Partial<FailoverConfig> = {}): FailoverConfig {
  const base = loadFailoverConfig({
    FAILOVER_ENABLED: "true",
    FAILOVER_TEMP_DIR: tempDir,
    FAILOVER_HEALTH_TIMEOUT_MS: "100",
    FAILOVER_HEALTH_INTERVAL_MS: "0",
    FAILOVER_SYNC_INTERVAL_MS: "5000",
    FAILOVER_SYNC_MAX_ATTEMPTS: "4",
    FAILOVER_SYNC_BACKOFF_BASE_MS: "100",
    FAILOVER_SYNC_BACKOFF_MAX_MS: "1000",
    FAILOVER_READ_AFTER_SYNC: "true",
    FAILOVER_RECOVERY_DRAIN_WAIT_MS: "2000",
  });
  return { ...base, ...overrides };
}

describe("Dual-database failover & Temp JSON Engine", () => {
  let tempDir: string;
  let clockMs: number;
  let oracle: InMemoryDataStore;
  let mongo: InMemoryDataStore;

  beforeEach(async () => {
    tempDir = await mkdtemp(join(tmpdir(), "pitchsync-failover-test-"));
    clockMs = Date.parse("2026-10-01T10:00:00.000Z");
    oracle = new InMemoryDataStore("oracle");
    mongo = new InMemoryDataStore("mongo");
    mongo.connectErrorFactory = () => {
      const err = new Error("MongoNetworkError: socket closed");
      err.name = "MongoNetworkError";
      return err;
    };
  });

  afterEach(async () => {
    await rm(tempDir, { recursive: true, force: true });
  });

  it("1. Routes reads to Oracle 19c and writes through Temp JSON Engine -> Oracle (+ standby sync) when active", async () => {
    const { logger, entries } = createMemoryLogger();
    const coordinator = await FailoverCoordinator.create({
      config: makeConfig(tempDir),
      stores: { oracle, mongo },
      logger,
      now: () => clockMs,
    });

    await oracle.applyBatch([
      {
        kind: "upsert",
        table: "person",
        key: { person_id: 100001 },
        data: { first_name: "Tamim", last_name: "Iqbal", dob: "1989-03-20" },
      },
    ]);
    await mongo.applyBatch([
      {
        kind: "upsert",
        table: "person",
        key: { person_id: 100001 },
        data: { first_name: "StaleCopy", last_name: "Iqbal", dob: "1989-03-20" },
      },
    ]);

    const readRes = await coordinator.read({
      label: "fetch-person",
      oracle: async () => oracle.getRow("person", { person_id: 100001 }),
      mongo: async () => mongo.getRow("person", { person_id: 100001 }),
    });
    expect(readRes.source).toBe("oracle");
    expect(readRes.data?.first_name).toBe("Tamim");

    const writeRes = await coordinator.write({
      label: "register-player",
      ops: [
        {
          kind: "upsert",
          table: "person",
          key: { person_id: 100002 },
          data: { first_name: "Shakib", last_name: "Hasan", dob: "1987-03-24" },
        },
        {
          kind: "upsert",
          table: "player",
          key: { person_id: 100002 },
          data: { player_role: "All-rounder", gender: "MALE" },
        },
      ],
    });

    expect(writeRes.appliedTo).toBe("oracle");
    expect(oracle.getRow("person", { person_id: 100002 })?.first_name).toBe("Shakib");
    expect(oracle.getRow("player", { person_id: 100002 })?.player_role).toBe("All-rounder");

    // Ensure background standby sync converges to MongoDB cleanly
    await coordinator.syncNow("mongo");
    expect(mongo.getRow("person", { person_id: 100002 })?.first_name).toBe("Shakib");
    expect(coordinator.journal.pendingCount("oracle")).toBe(0);
    expect(coordinator.journal.pendingCount("mongo")).toBe(0);
    expect(entries.some((e) => e.message.includes("Oracle 19c is ACTIVE"))).toBe(true);
  });

  it("2. Falls back to MongoDB for reads and writes through Temp JSON Engine when Oracle 19c is inactive", async () => {
    const { logger, entries } = createMemoryLogger();
    oracle.down = true;

    await mongo.applyBatch([
      {
        kind: "upsert",
        table: "person",
        key: { person_id: 100010 },
        data: { first_name: "Litton", last_name: "Das", dob: "1994-10-13" },
      },
    ]);

    const coordinator = await FailoverCoordinator.create({
      config: makeConfig(tempDir),
      stores: { oracle, mongo },
      logger,
      now: () => clockMs,
    });

    const readRes = await coordinator.read({
      label: "fallback-read",
      oracle: async () => oracle.getRow("person", { person_id: 100010 }),
      mongo: async () => mongo.getRow("person", { person_id: 100010 }),
    });

    expect(readRes.source).toBe("mongo");
    expect(readRes.data?.first_name).toBe("Litton");

    const writeRes = await coordinator.write({
      label: "offline-oracle-write",
      ops: [
        {
          kind: "upsert",
          table: "person",
          key: { person_id: 100011 },
          data: { first_name: "Mehidy", last_name: "Miraz", dob: "1997-10-25" },
        },
        {
          kind: "upsert",
          table: "player",
          key: { person_id: 100011 },
          data: { player_role: "All-rounder", gender: "MALE" },
        },
      ],
    });

    expect(writeRes.appliedTo).toBe("mongo");
    expect(writeRes.pendingSyncTo).toEqual(["oracle"]);
    expect(mongo.getRow("person", { person_id: 100011 })?.first_name).toBe("Mehidy");
    expect(oracle.getRow("person", { person_id: 100011 })).toBeUndefined();
    expect(coordinator.journal.pendingCount("oracle")).toBe(1);
    expect(coordinator.journal.pendingCount("mongo")).toBe(0);
    expect(entries.some((e) => e.message.includes("Oracle 19c is UNREACHABLE"))).toBe(true);
  });

  it("3. Queues writes durably across restarts and replays ordered idempotent sync when Oracle recovers", async () => {
    const { logger } = createMemoryLogger();
    oracle.down = true;

    const firstCoordinator = await FailoverCoordinator.create({
      config: makeConfig(tempDir),
      stores: { oracle, mongo },
      logger,
      now: () => clockMs,
    });

    // Write #1: create person + player while Oracle is offline
    await firstCoordinator.write({
      label: "create-100020",
      ops: [
        {
          kind: "upsert",
          table: "person",
          key: { person_id: 100020 },
          data: { first_name: "Taskin", last_name: "Ahmed", dob: "1995-04-03" },
        },
        {
          kind: "upsert",
          table: "player",
          key: { person_id: 100020 },
          data: { player_role: "Bowler", gender: "MALE" },
        },
      ],
    });

    clockMs += 1000;
    // Write #2: patch same person on MongoDB while Oracle is still offline
    await firstCoordinator.write({
      label: "patch-100020",
      ops: [
        {
          kind: "patch",
          table: "person",
          key: { person_id: 100020 },
          data: { last_name: "Ahmed-Updated" },
        },
      ],
    });
    await firstCoordinator.close();

    // Simulate process restart by opening a fresh coordinator on the same Temp JSON Engine directory
    oracle.down = false;
    const recoveredCoordinator = await FailoverCoordinator.create({
      config: makeConfig(tempDir),
      stores: { oracle, mongo },
      logger,
      now: () => clockMs,
    });

    expect(recoveredCoordinator.journal.pendingCount("oracle")).toBe(2);

    const appliedBatches: string[] = [];
    oracle.onApplyHook = (ops) => {
      appliedBatches.push(ops.map((o) => `${o.kind}:${o.table}`).join(","));
    };

    // Calling read() triggers read-after-sync drain of Oracle queue before serving read!
    const readBack = await recoveredCoordinator.read({
      label: "post-recovery-read",
      oracle: async () => oracle.getRow("person", { person_id: 100020 }),
      mongo: async () => mongo.getRow("person", { person_id: 100020 }),
    });

    expect(readBack.source).toBe("oracle");
    expect(readBack.data?.last_name).toBe("Ahmed-Updated");
    expect(oracle.getRow("player", { person_id: 100020 })?.player_role).toBe("Bowler");
    expect(appliedBatches).toEqual(["upsert:person,upsert:player", "patch:person"]);
    expect(recoveredCoordinator.journal.pendingCount("oracle")).toBe(0);

    // Replaying already-applied entry ops directly is idempotent (no duplicates, final state preserved)
    const entryOps = recoveredCoordinator.journal.list()[0].ops;
    await oracle.applyBatch(entryOps);
    expect(oracle.tables.get("person")?.size).toBe(1);
    expect(oracle.getRow("person", { person_id: 100020 })?.first_name).toBe("Taskin");
  });

  it("4. Handles mid-write Oracle drops, timeouts, rejected data errors, and partial sync retries with backoff", async () => {
    const { logger } = createMemoryLogger();
    const coordinator = await FailoverCoordinator.create({
      config: makeConfig(tempDir, {
        health: { timeoutMs: 30, intervalMs: 0 },
      }),
      stores: { oracle, mongo },
      logger,
      now: () => clockMs,
    });

    // Mid-write Oracle connectivity drop fails over cleanly to MongoDB
    oracle.onApplyHook = () => {
      throw new OperationTimeoutError("Oracle apply", 30);
    };
    const failoverWrite = await coordinator.write({
      label: "mid-write-timeout",
      ops: [
        {
          kind: "upsert",
          table: "team",
          key: { team_id: 99 },
          data: { team_name: "Failover XI", category: "Domestic T20", is_deleted: 0 },
        },
      ],
    });
    expect(failoverWrite.appliedTo).toBe("mongo");
    expect(failoverWrite.pendingSyncTo).toEqual(["oracle"]);

    // Data validation/constraint error on active DB is NOT queued as pending
    oracle.onApplyHook = undefined;
    oracle.down = false;
    await expect(
      coordinator.write({
        label: "missing-row-patch",
        ops: [{ kind: "patch", table: "team", key: { team_id: 777 }, data: { team_name: "Ghost" } }],
      }),
    ).rejects.toBeInstanceOf(WriteRejectedError);

    const rejectedEntry = coordinator.journal.list().find((e) => e.label === "missing-row-patch");
    expect(rejectedEntry?.targets.oracle.state).toBe("rejected");
    expect(rejectedEntry?.targets.mongo.state).toBe("rejected");

    // Partial sync batch failure + per-record blocking + exponential backoff
    const cleanDir = await mkdtemp(join(tmpdir(), "pitchsync-retry-"));
    try {
      const o2 = new InMemoryDataStore("oracle");
      const m2 = new InMemoryDataStore("mongo");
      await m2.applyBatch([
        { kind: "upsert", table: "team", key: { team_id: 98 }, data: { team_name: "Team 98", category: "T20", is_deleted: 0 } },
      ]);
      o2.down = true;
      const c2 = await FailoverCoordinator.create({
        config: makeConfig(cleanDir),
        stores: { oracle: o2, mongo: m2 },
        logger,
        now: () => clockMs,
      });
      // Entry A (blocked later by temporary MissingRow on o2): patch team 98
      await c2.write({
        label: "patch-98",
        ops: [{ kind: "patch", table: "team", key: { team_id: 98 }, data: { team_name: "Team 98 Ready" } }],
      });
      // Entry B (conflicting key 98): upsert/patch same row must wait while Entry A is pending
      await c2.write({
        label: "patch-98-second",
        ops: [{ kind: "patch", table: "team", key: { team_id: 98 }, data: { team_name: "Team 98 Final" } }],
      });
      // Entry C (independent key 97): must NOT be blocked by Entry A failure
      await c2.write({
        label: "upsert-97",
        ops: [{ kind: "upsert", table: "team", key: { team_id: 97 }, data: { team_name: "Team 97", category: "T20", is_deleted: 0 } }],
      });

      o2.down = false;
      const report1 = await c2.syncWorker.syncTarget("oracle");
      expect(report1.retried).toBe(1); // patch-98 fails because o2 lacks 98 initially
      expect(report1.applied).toBe(1); // upsert-97 succeeds independently!
      expect(o2.getRow("team", { team_id: 97 })?.team_name).toBe("Team 97");
      expect(o2.getRow("team", { team_id: 98 })).toBeUndefined(); // patch-98-second stayed blocked behind patch-98!

      // Seed row 98 in Oracle & advance past 100ms backoff -> both patches apply in strict order!
      await o2.applyBatch([
        { kind: "upsert", table: "team", key: { team_id: 98 }, data: { team_name: "Team 98", category: "T20", is_deleted: 0 } },
      ]);
      clockMs += 200;
      const report2 = await c2.syncWorker.syncTarget("oracle");
      expect(report2.applied).toBe(2);
      expect(o2.getRow("team", { team_id: 98 })?.team_name).toBe("Team 98 Final");
      expect(c2.journal.pendingCount("oracle")).toBe(0);
    } finally {
      await rm(cleanDir, { recursive: true, force: true });
    }
  });

  it("5. Throws NoDatabaseAvailableError when both Oracle and MongoDB are unreachable", async () => {
    const { logger } = createMemoryLogger();
    oracle.down = true;
    mongo.down = true;

    const coordinator = await FailoverCoordinator.create({
      config: makeConfig(tempDir),
      stores: { oracle, mongo },
      logger,
      now: () => clockMs,
    });

    await expect(
      coordinator.read({
        oracle: async () => oracle.getRow("person", { person_id: 100001 }),
        mongo: async () => mongo.getRow("person", { person_id: 100001 }),
      }),
    ).rejects.toBeInstanceOf(NoDatabaseAvailableError);

    await expect(
      coordinator.write({
        ops: [{ kind: "upsert", table: "team", key: { team_id: 1 }, data: { team_name: "X", category: "T20", is_deleted: 0 } }],
      }),
    ).rejects.toBeInstanceOf(NoDatabaseAvailableError);

    // Reload clean TempJsonEngine to verify no stray pending writes exist for rejected requests
    const reopened = await TempJsonEngine.open(tempDir, logger);
    expect(reopened.pendingCount("oracle")).toBe(0);
    expect(reopened.pendingCount("mongo")).toBe(0);
  });

  it("6. End-to-end PlayersFailoverRepository creates non-colliding IDs offline on Mongo and syncs to Oracle", async () => {
    const { logger } = createMemoryLogger();
    await oracle.applyBatch([
      { kind: "upsert", table: "person", key: { person_id: 100008 }, data: { first_name: "Seed", last_name: "Player", dob: "1995-01-01" } },
      { kind: "upsert", table: "player", key: { person_id: 100008 }, data: { player_role: "Batter", gender: "MALE" } },
    ]);
    await mongo.applyBatch([
      { kind: "upsert", table: "person", key: { person_id: 100008 }, data: { first_name: "Seed", last_name: "Player", dob: "1995-01-01" } },
      { kind: "upsert", table: "player", key: { person_id: 100008 }, data: { player_role: "Batter", gender: "MALE" } },
    ]);

    oracle.down = true;
    const coordinator = await FailoverCoordinator.create({
      config: makeConfig(tempDir),
      stores: { oracle, mongo },
      logger,
      now: () => clockMs,
    });

    const readPlayerFromStore = (store: InMemoryDataStore) => async (id: number) => {
      const person = store.getRow("person", { person_id: id });
      const player = store.getRow("player", { person_id: id });
      if (!person || !player || person.is_deleted === 1 || player.is_deleted === 1) return null;
      return {
        personId: String(id),
        fullName: `${person.first_name} ${person.last_name}`,
        playerRole: String(player.player_role),
        gender: String(player.gender) as "MALE" | "FEMALE",
        person: {
          personId: String(id),
          firstName: String(person.first_name),
          lastName: String(person.last_name),
          dateOfBirth: String(person.dob),
          phones: [],
        },
        achievements: [],
        teams: [],
        careerRecords: [],
      };
    };

    const repo = new PlayersFailoverRepository(
      coordinator,
      {
        listPlayers: async () => ({ data: [], totalItems: 0 }),
        listTeamOptions: async () => [],
        findPlayerById: readPlayerFromStore(mongo),
      },
      {
        listPlayers: async () => ({ data: [], totalItems: 0 }),
        listTeamOptions: async () => [],
        findPlayerById: readPlayerFromStore(oracle),
      },
    );

    const newId = await repo.createPlayer(
      {
        firstName: "Naim",
        lastName: "Sheikh",
        dateOfBirth: "1999-08-22",
        playerRole: "Batter",
        gender: "MALE",
        phone: "01711000099",
        presentAddress: "Mirpur 10",
        presentUpazila: "Mirpur",
        presentDistrict: "Dhaka",
        presentDivision: "Dhaka",
        permanentAddress: "Faridpur Sadar",
        permanentUpazila: "Faridpur Sadar",
        permanentDistrict: "Faridpur",
        permanentDivision: "Dhaka",
        education: "HSC",
        familyBackground: "Sports family",
        achievements: ["Emerging Player 2026"],
      },
      200001,
    );

    expect(newId).toBe(100009);
    expect(mongo.getRow("person", { person_id: 100009 })?.first_name).toBe("Naim");
    expect(oracle.getRow("person", { person_id: 100009 })).toBeUndefined();

    // Recover Oracle & verify read-after-sync brings player 100009 into Oracle automatically
    oracle.down = false;
    const loaded = await repo.findPlayerById(newId);
    expect(loaded?.fullName).toBe("Naim Sheikh");
    expect(oracle.getRow("player", { person_id: 100009 })?.player_role).toBe("Batter");

    // Soft-delete through failover repository
    const deleted = await repo.softDeletePlayer(newId, 200001);
    expect(deleted).toBe(true);
    await coordinator.syncNow("mongo");
    expect(oracle.getRow("player", { person_id: 100009 })?.is_deleted).toBe(1);
    expect(mongo.getRow("player", { person_id: 100009 })?.is_deleted).toBe(1);
  });

  it("7. AuthFailoverRepository authenticates via MongoDB when Oracle is down and syncs last_login on recovery", async () => {
    const { logger } = createMemoryLogger();
    const passwordHash = await bcrypt.hash("psuperadmin", 4);
    const seedAccountOp: WriteOp = {
      kind: "upsert",
      table: "user_account",
      key: { account_id: 1 },
      data: { person_id: 200001, username: "superadmin", password_hash: passwordHash, account_status: "ACTIVE", is_deleted: 0 },
    };
    await oracle.applyBatch([seedAccountOp]);
    await mongo.applyBatch([seedAccountOp]);

    oracle.down = true;
    const coordinator = await FailoverCoordinator.create({
      config: makeConfig(tempDir),
      stores: { oracle, mongo },
      logger,
      now: () => clockMs,
    });

    const authRepo = new AuthFailoverRepository(
      coordinator,
      {
        findLoginAccount: async (identifier) => {
          const row = mongo.getRow("user_account", { account_id: 1 });
          if (!row || row.username !== identifier) return null;
          return {
            accountId: "1",
            personId: "200001",
            username: "superadmin",
            fullName: "Farhan Kabir",
            role: "super-admin",
            passwordHash: String(row.password_hash),
          };
        },
        getCurrentUserDetails: async () => ({ admin: null, account: null, mobileNumbers: [] }),
      },
      {
        findLoginAccount: async () => {
          throw new Error("Oracle should not be called while down");
        },
        getCurrentUserDetails: async () => ({ admin: null, account: null, mobileNumbers: [] }),
      },
    );

    expect(await authRepo.authenticate("superadmin", "wrong-password")).toBeNull();
    const loggedIn = await authRepo.authenticate("superadmin", "psuperadmin");
    expect(loggedIn?.role).toBe("super-admin");
    expect(mongo.getRow("user_account", { account_id: 1 })?.last_login).toBeTruthy();
    expect(oracle.getRow("user_account", { account_id: 1 })?.last_login).toBeUndefined();

    oracle.down = false;
    await coordinator.syncNow("oracle");
    expect(oracle.getRow("user_account", { account_id: 1 })?.last_login).toBe(
      mongo.getRow("user_account", { account_id: 1 })?.last_login,
    );
  });
});
