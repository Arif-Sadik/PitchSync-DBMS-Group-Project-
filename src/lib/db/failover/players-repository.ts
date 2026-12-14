import type { PlayerRecord, SelectOption } from "@/data/contracts";
import type { PlayerWriteInput } from "@/lib/validation/player";
import type { PlayerListFilters } from "@/lib/db/queries/players";

import type { FailoverCoordinator } from "./failover-coordinator";
import { getFailoverCoordinator, getSharedMongoStore, getSharedOracleStore, isFailoverEnabled } from "./index";
import { mongoFindPlayerById, mongoListPlayers, mongoListPlayerTeamOptions } from "./mongo-readers";
import type { WriteOp } from "./types";

function buildAddressObject(
  addressLine?: string,
  upazilaOrThana?: string,
  district?: string,
  division?: string,
) {
  return {
    address_line: addressLine || null,
    upazila_or_thana: upazilaOrThana || null,
    district: district || null,
    division: division || null,
  };
}

function buildCollectionOps(playerId: number, input: PlayerWriteInput): WriteOp[] {
  const ops: WriteOp[] = [
    { kind: "patchWhere", table: "person_phone", where: { person_id: playerId }, data: { is_deleted: 1 } },
  ];

  if (input.phone) {
    ops.push({
      kind: "upsert",
      table: "person_phone",
      key: { person_id: playerId, phone: input.phone },
      data: { is_deleted: 0 },
    });
  }

  ops.push({
    kind: "patchWhere",
    table: "player_education",
    where: { person_id: playerId, education_no: 1 },
    data: { is_deleted: 1 },
  });

  if (input.education) {
    ops.push({
      kind: "upsert",
      table: "player_education",
      key: { person_id: playerId, education_no: 1 },
      data: {
        education_info: {
          degree_class: input.education,
          institute_or_board: null,
          result: null,
          subject: null,
        },
        is_deleted: 0,
      },
    });
  }

  ops.push({
    kind: "patchWhere",
    table: "player_achievement",
    where: { person_id: playerId },
    data: { is_deleted: 1 },
  });

  for (const achievement of input.achievements) {
    ops.push({
      kind: "upsert",
      table: "player_achievement",
      key: { person_id: playerId, achievement },
      data: { is_deleted: 0 },
    });
  }

  return ops;
}

/**
 * Dual-database repository for player reads & writes routed via FailoverCoordinator and the
 * Temp JSON Engine. Separated cleanly from Next.js routes so integration tests can instantiate
 * it with fake stores as well as production Oracle/Mongo stores.
 */
export class PlayersFailoverRepository {
  constructor(
    private readonly coordinator: FailoverCoordinator,
    private readonly readers: {
      listPlayers: (filters: PlayerListFilters) => ReturnType<typeof mongoListPlayers>;
      listTeamOptions: () => Promise<readonly SelectOption[]>;
      findPlayerById: (playerId: number) => Promise<PlayerRecord | null>;
    },
    private readonly oracleReaders: {
      listPlayers: (filters: PlayerListFilters) => ReturnType<typeof mongoListPlayers>;
      listTeamOptions: () => Promise<readonly SelectOption[]>;
      findPlayerById: (playerId: number) => Promise<PlayerRecord | null>;
    },
  ) {}

  async listPlayers(filters: PlayerListFilters) {
    const result = await this.coordinator.read({
      label: "players.list",
      oracle: () => this.oracleReaders.listPlayers(filters),
      mongo: () => this.readers.listPlayers(filters),
    });
    return result.data;
  }

  async listTeamOptions(): Promise<readonly SelectOption[]> {
    const result = await this.coordinator.read({
      label: "players.teamOptions",
      oracle: () => this.oracleReaders.listTeamOptions(),
      mongo: () => this.readers.listTeamOptions(),
    });
    return result.data;
  }

  async findPlayerById(playerId: number): Promise<PlayerRecord | null> {
    const result = await this.coordinator.read({
      label: `players.find(${playerId})`,
      oracle: () => this.oracleReaders.findPlayerById(playerId),
      mongo: () => this.readers.findPlayerById(playerId),
    });
    return result.data;
  }

  async createPlayer(input: PlayerWriteInput, actorPersonId: number): Promise<number> {
    const playerId = await this.coordinator.ids.nextPlayerPersonId();
    const auditId = await this.coordinator.ids.nextTableId("audit_log");

    const ops: WriteOp[] = [
      {
        kind: "upsert",
        table: "person",
        key: { person_id: playerId },
        data: {
          first_name: input.firstName,
          last_name: input.lastName,
          dob: input.dateOfBirth,
          present_address: buildAddressObject(
            input.presentAddress,
            input.presentUpazila,
            input.presentDistrict,
            input.presentDivision,
          ),
          permanent_address: buildAddressObject(
            input.permanentAddress,
            input.permanentUpazila,
            input.permanentDistrict,
            input.permanentDivision,
          ),
          is_deleted: 0,
        },
      },
      {
        kind: "upsert",
        table: "player",
        key: { person_id: playerId },
        data: {
          player_role: input.playerRole,
          gender: input.gender,
          family_background: input.familyBackground || null,
          is_deleted: 0,
        },
      },
      ...buildCollectionOps(playerId, input),
      {
        kind: "upsert",
        table: "audit_log",
        key: { audit_id: auditId },
        data: {
          actor_person_id: actorPersonId,
          entity_name: "PLAYER",
          record_identifier: String(playerId),
          operation: "INSERT",
          new_values: JSON.stringify({
            firstName: input.firstName,
            lastName: input.lastName,
            playerRole: input.playerRole,
            gender: input.gender,
          }),
        },
      },
    ];

    await this.coordinator.write({ label: `createPlayer(${playerId})`, ops });
    return playerId;
  }

  async updatePlayer(playerId: number, input: PlayerWriteInput, actorPersonId: number): Promise<boolean> {
    const existing = await this.findPlayerById(playerId);
    if (!existing) return false;

    const auditId = await this.coordinator.ids.nextTableId("audit_log");
    const ops: WriteOp[] = [
      {
        kind: "patch",
        table: "person",
        key: { person_id: playerId },
        data: {
          first_name: input.firstName,
          last_name: input.lastName,
          dob: input.dateOfBirth,
          present_address: buildAddressObject(
            input.presentAddress,
            input.presentUpazila,
            input.presentDistrict,
            input.presentDivision,
          ),
          permanent_address: buildAddressObject(
            input.permanentAddress,
            input.permanentUpazila,
            input.permanentDistrict,
            input.permanentDivision,
          ),
        },
      },
      {
        kind: "patch",
        table: "player",
        key: { person_id: playerId },
        data: {
          player_role: input.playerRole,
          gender: input.gender,
          family_background: input.familyBackground || null,
        },
      },
      ...buildCollectionOps(playerId, input),
      {
        kind: "upsert",
        table: "audit_log",
        key: { audit_id: auditId },
        data: {
          actor_person_id: actorPersonId,
          entity_name: "PLAYER",
          record_identifier: String(playerId),
          operation: "UPDATE",
          new_values: JSON.stringify({
            firstName: input.firstName,
            lastName: input.lastName,
            playerRole: input.playerRole,
            gender: input.gender,
          }),
        },
      },
    ];

    await this.coordinator.write({ label: `updatePlayer(${playerId})`, ops });
    return true;
  }

  async softDeletePlayer(playerId: number, actorPersonId: number): Promise<boolean> {
    const existing = await this.findPlayerById(playerId);
    if (!existing) return false;

    const auditId = await this.coordinator.ids.nextTableId("audit_log");
    const ops: WriteOp[] = [
      { kind: "patch", table: "player", key: { person_id: playerId }, data: { is_deleted: 1 } },
      { kind: "patch", table: "person", key: { person_id: playerId }, data: { is_deleted: 1 } },
      { kind: "patchWhere", table: "person_phone", where: { person_id: playerId }, data: { is_deleted: 1 } },
      { kind: "patchWhere", table: "player_education", where: { person_id: playerId }, data: { is_deleted: 1 } },
      { kind: "patchWhere", table: "player_achievement", where: { person_id: playerId }, data: { is_deleted: 1 } },
      {
        kind: "patchWhere",
        table: "user_account",
        where: { person_id: playerId },
        data: { account_status: "DISABLED", is_deleted: 1 },
      },
      {
        kind: "upsert",
        table: "audit_log",
        key: { audit_id: auditId },
        data: {
          actor_person_id: actorPersonId,
          entity_name: "PLAYER",
          record_identifier: String(playerId),
          operation: "DELETE",
          new_values: JSON.stringify({ softDeleted: true }),
        },
      },
    ];

    await this.coordinator.write({ label: `softDeletePlayer(${playerId})`, ops });
    return true;
  }
}

export async function listPlayersWithFailover(filters: PlayerListFilters) {
  if (!isFailoverEnabled()) {
    const { withOracleConnection } = await import("@/lib/db/oracle");
    const { listPlayers } = await import("@/lib/db/queries/players");
    return withOracleConnection((c) => listPlayers(c, filters));
  }
  const repo = await getDefaultPlayersFailoverRepository();
  return repo.listPlayers(filters);
}

export async function listPlayerTeamOptionsWithFailover(): Promise<readonly SelectOption[]> {
  if (!isFailoverEnabled()) {
    const { withOracleConnection } = await import("@/lib/db/oracle");
    const { listPlayerTeamOptions } = await import("@/lib/db/queries/players");
    return withOracleConnection(listPlayerTeamOptions);
  }
  const repo = await getDefaultPlayersFailoverRepository();
  return repo.listTeamOptions();
}

export async function findPlayerByIdWithFailover(playerId: number): Promise<PlayerRecord | null> {
  if (!isFailoverEnabled()) {
    const { withOracleConnection } = await import("@/lib/db/oracle");
    const { findPlayerById } = await import("@/lib/db/queries/players");
    return withOracleConnection((c) => findPlayerById(c, playerId));
  }
  const repo = await getDefaultPlayersFailoverRepository();
  return repo.findPlayerById(playerId);
}

export async function createPlayerWithFailover(input: PlayerWriteInput, actorPersonId: number): Promise<number> {
  if (!isFailoverEnabled()) {
    const { withOracleTransaction } = await import("@/lib/db/oracle");
    const { createPlayer } = await import("@/lib/db/queries/player-writes");
    return withOracleTransaction((c) => createPlayer(c, input, actorPersonId));
  }
  const repo = await getDefaultPlayersFailoverRepository();
  return repo.createPlayer(input, actorPersonId);
}

export async function updatePlayerWithFailover(
  playerId: number,
  input: PlayerWriteInput,
  actorPersonId: number,
): Promise<boolean> {
  if (!isFailoverEnabled()) {
    const { withOracleTransaction } = await import("@/lib/db/oracle");
    const { updatePlayer } = await import("@/lib/db/queries/player-writes");
    return withOracleTransaction((c) => updatePlayer(c, playerId, input, actorPersonId));
  }
  const repo = await getDefaultPlayersFailoverRepository();
  return repo.updatePlayer(playerId, input, actorPersonId);
}

export async function softDeletePlayerWithFailover(playerId: number, actorPersonId: number): Promise<boolean> {
  if (!isFailoverEnabled()) {
    const { withOracleTransaction } = await import("@/lib/db/oracle");
    const { softDeletePlayer } = await import("@/lib/db/queries/player-writes");
    return withOracleTransaction((c) => softDeletePlayer(c, playerId, actorPersonId));
  }
  const repo = await getDefaultPlayersFailoverRepository();
  return repo.softDeletePlayer(playerId, actorPersonId);
}

async function getDefaultPlayersFailoverRepository(): Promise<PlayersFailoverRepository> {
  const coordinator = await getFailoverCoordinator();
  const mongoStore = getSharedMongoStore(coordinator.config);
  const oracleStore = getSharedOracleStore();
  const { listPlayers, listPlayerTeamOptions, findPlayerById } = await import("@/lib/db/queries/players");

  return new PlayersFailoverRepository(
    coordinator,
    {
      listPlayers: async (f) => mongoListPlayers(await mongoStore.getDb(), f),
      listTeamOptions: async () => mongoListPlayerTeamOptions(await mongoStore.getDb()),
      findPlayerById: async (id) => mongoFindPlayerById(await mongoStore.getDb(), id),
    },
    {
      listPlayers: (f) => oracleStore.withConnection((c) => listPlayers(c, f), coordinator.config.health.timeoutMs),
      listTeamOptions: () => oracleStore.withConnection(listPlayerTeamOptions, coordinator.config.health.timeoutMs),
      findPlayerById: (id) =>
        oracleStore.withConnection((c) => findPlayerById(c, id), coordinator.config.health.timeoutMs),
    },
  );
}
