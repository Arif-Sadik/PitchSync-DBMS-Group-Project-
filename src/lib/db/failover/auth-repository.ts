import { compare } from "bcryptjs";
import type { Db } from "mongodb";

import { isIntegrityScope, type AuthSession, type RoleId } from "@/features/auth/types";

import type { FailoverCoordinator } from "./failover-coordinator";
import { getFailoverCoordinator, getSharedMongoStore, getSharedOracleStore, isFailoverEnabled } from "./index";

export type LoginAccount = AuthSession & { passwordHash: string };

const designationRoles: Readonly<Record<string, RoleId>> = {
  "Super Administrator": "super-admin",
  "Cricket Board Administrator": "board-admin",
  "Team Performance Manager": "performance-manager",
  "Match Official": "match-official",
  "Integrity & Compliance Officer": "integrity-officer",
};

interface UserAccountDoc {
  account_id: number;
  person_id: number;
  username: string;
  password_hash: string;
  account_status: string;
  created_date?: string | null;
  last_login?: string | null;
  is_deleted: number;
}

interface PersonDoc {
  person_id: number;
  first_name: string;
  last_name: string;
  dob: string;
  present_address?: {
    address_line?: string | null;
    upazila_or_thana?: string | null;
    district?: string | null;
    division?: string | null;
  } | null;
  permanent_address?: {
    address_line?: string | null;
    upazila_or_thana?: string | null;
    district?: string | null;
    division?: string | null;
  } | null;
  is_deleted: number;
}

interface AdminDoc {
  person_id: number;
  designation?: string | null;
  department?: string | null;
  email: string;
  joining_date?: string | null;
  is_deleted: number;
}

interface PlayerDoc {
  person_id: number;
  is_deleted: number;
}

interface IntegrityAccessDoc {
  admin_id: number;
  access_scope: string;
  is_deleted: number;
}

interface PhoneDoc {
  person_id: number;
  phone: string;
  is_deleted: number;
}

export interface CurrentUserDetails {
  admin: {
    email: string;
    designation: string | null;
    department: string | null;
    joiningDate: string | null;
    dateOfBirth: string | null;
    presentAddress?: string;
    permanentAddress?: string;
  } | null;
  account: {
    accountStatus: string | null;
    accountCreated: string | null;
    lastLogin: string | null;
  } | null;
  mobileNumbers: readonly string[];
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function formatAddress(parts: readonly (string | null | undefined)[]): string | undefined {
  const address = parts.filter((part): part is string => Boolean(part?.trim())).join(", ");
  return address || undefined;
}

export async function mongoFindLoginAccount(db: Db, identifier: string): Promise<LoginAccount | null> {
  const ciPattern = new RegExp(`^${escapeRegex(identifier.trim())}$`, "i");

  let ua = await db.collection<UserAccountDoc>("user_account").findOne({
    username: ciPattern,
    account_status: "ACTIVE",
    is_deleted: 0,
  });

  if (!ua) {
    const adminByEmail = await db.collection<AdminDoc>("admin").findOne({
      email: ciPattern,
      is_deleted: 0,
    });
    if (adminByEmail) {
      ua = await db.collection<UserAccountDoc>("user_account").findOne({
        person_id: adminByEmail.person_id,
        account_status: "ACTIVE",
        is_deleted: 0,
      });
    }
  }

  if (!ua) return null;

  const [person, admin, player, ioa] = await Promise.all([
    db.collection<PersonDoc>("person").findOne({ person_id: ua.person_id, is_deleted: 0 }),
    db.collection<AdminDoc>("admin").findOne({ person_id: ua.person_id, is_deleted: 0 }),
    db.collection<PlayerDoc>("player").findOne({ person_id: ua.person_id, is_deleted: 0 }),
    db.collection<IntegrityAccessDoc>("integrity_officer_access").findOne({
      admin_id: ua.person_id,
      is_deleted: 0,
    }),
  ]);

  if (!person) return null;

  const role =
    player !== null
      ? "player"
      : admin?.designation
        ? designationRoles[admin.designation]
        : undefined;

  if (!role) return null;

  const fullName = `${person.first_name} ${person.last_name}`;

  if (role === "integrity-officer") {
    const scope = ioa?.access_scope ?? null;
    if (!isIntegrityScope(scope)) return null;
    return {
      accountId: String(ua.account_id),
      personId: String(ua.person_id),
      username: ua.username,
      fullName,
      role,
      integrityScope: scope,
      passwordHash: ua.password_hash,
    };
  }

  return {
    accountId: String(ua.account_id),
    personId: String(ua.person_id),
    username: ua.username,
    fullName,
    role,
    passwordHash: ua.password_hash,
  };
}

export async function mongoGetCurrentUserDetails(db: Db, personId: number): Promise<CurrentUserDetails> {
  const [person, adminDoc, uaDoc, phones] = await Promise.all([
    db.collection<PersonDoc>("person").findOne({ person_id: personId, is_deleted: 0 }),
    db.collection<AdminDoc>("admin").findOne({ person_id: personId, is_deleted: 0 }),
    db.collection<UserAccountDoc>("user_account").findOne({ person_id: personId, is_deleted: 0 }),
    db
      .collection<PhoneDoc>("person_phone")
      .find({ person_id: personId, is_deleted: 0 })
      .sort({ phone: 1 })
      .toArray(),
  ]);

  const admin =
    person && adminDoc
      ? {
          email: adminDoc.email,
          designation: adminDoc.designation ?? null,
          department: adminDoc.department ?? null,
          joiningDate: adminDoc.joining_date ?? null,
          dateOfBirth: person.dob ?? null,
          presentAddress: formatAddress([
            person.present_address?.address_line,
            person.present_address?.upazila_or_thana,
            person.present_address?.district,
            person.present_address?.division,
          ]),
          permanentAddress: formatAddress([
            person.permanent_address?.address_line,
            person.permanent_address?.upazila_or_thana,
            person.permanent_address?.district,
            person.permanent_address?.division,
          ]),
        }
      : null;

  const account = uaDoc
    ? {
        accountStatus: uaDoc.account_status ?? null,
        accountCreated: uaDoc.created_date ? uaDoc.created_date.slice(0, 10) : null,
        lastLogin: uaDoc.last_login ? uaDoc.last_login.slice(0, 19) : null,
      }
    : null;

  return {
    admin,
    account,
    mobileNumbers: phones.map((p) => p.phone),
  };
}

export class AuthFailoverRepository {
  constructor(
    private readonly coordinator: FailoverCoordinator,
    private readonly mongoReaders: {
      findLoginAccount: (identifier: string) => Promise<LoginAccount | null>;
      getCurrentUserDetails: (personId: number) => Promise<CurrentUserDetails>;
    },
    private readonly oracleReaders: {
      findLoginAccount: (identifier: string) => Promise<LoginAccount | null>;
      getCurrentUserDetails: (personId: number) => Promise<CurrentUserDetails>;
    },
  ) {}

  async authenticate(identifier: string, password: string): Promise<LoginAccount | null> {
    const readRes = await this.coordinator.read({
      label: `auth.login(${identifier})`,
      oracle: () => this.oracleReaders.findLoginAccount(identifier),
      mongo: () => this.mongoReaders.findLoginAccount(identifier),
    });

    const candidate = readRes.data;
    if (!candidate || !(await compare(password, candidate.passwordHash))) {
      return null;
    }

    await this.coordinator.write({
      label: `auth.recordLogin(${candidate.accountId})`,
      ops: [
        {
          kind: "patch",
          table: "user_account",
          key: { account_id: Number(candidate.accountId) },
          data: { last_login: new Date().toISOString() },
        },
      ],
    });

    return candidate;
  }

  async getCurrentUserDetails(personId: number): Promise<CurrentUserDetails> {
    const readRes = await this.coordinator.read({
      label: `auth.me(${personId})`,
      oracle: () => this.oracleReaders.getCurrentUserDetails(personId),
      mongo: () => this.mongoReaders.getCurrentUserDetails(personId),
    });
    return readRes.data;
  }
}

export async function authenticateWithFailover(identifier: string, password: string): Promise<LoginAccount | null> {
  if (!isFailoverEnabled()) {
    const { withOracleTransaction } = await import("@/lib/db/oracle");
    const { findLoginAccount, recordSuccessfulLogin } = await import("@/lib/db/queries/auth");
    return withOracleTransaction(async (connection) => {
      const candidate = await findLoginAccount(connection, identifier);
      if (!candidate || !(await compare(password, candidate.passwordHash))) return null;
      await recordSuccessfulLogin(connection, Number(candidate.accountId));
      return candidate;
    });
  }

  const repo = await getDefaultAuthFailoverRepository();
  return repo.authenticate(identifier, password);
}

export async function getCurrentUserDetailsWithFailover(personId: number): Promise<CurrentUserDetails> {
  if (!isFailoverEnabled()) {
    const { withOracleConnection } = await import("@/lib/db/oracle");
    const { getAccountProfile, getAdminProfile, getMobileNumbers } = await import("@/lib/db/queries/current-user");
    return withOracleConnection(async (connection) => {
      const [admin, account, mobileNumbers] = await Promise.all([
        getAdminProfile(connection, personId),
        getAccountProfile(connection, personId),
        getMobileNumbers(connection, personId),
      ]);
      return { admin, account, mobileNumbers };
    });
  }

  const repo = await getDefaultAuthFailoverRepository();
  return repo.getCurrentUserDetails(personId);
}

async function getDefaultAuthFailoverRepository(): Promise<AuthFailoverRepository> {
  const coordinator = await getFailoverCoordinator();
  const mongoStore = getSharedMongoStore(coordinator.config);
  const oracleStore = getSharedOracleStore();
  const { findLoginAccount } = await import("@/lib/db/queries/auth");
  const { getAccountProfile, getAdminProfile, getMobileNumbers } = await import("@/lib/db/queries/current-user");

  return new AuthFailoverRepository(
    coordinator,
    {
      findLoginAccount: async (id) => mongoFindLoginAccount(await mongoStore.getDb(), id),
      getCurrentUserDetails: async (pid) => mongoGetCurrentUserDetails(await mongoStore.getDb(), pid),
    },
    {
      findLoginAccount: (id) =>
        oracleStore.withConnection((c) => findLoginAccount(c, id), coordinator.config.health.timeoutMs),
      getCurrentUserDetails: (pid) =>
        oracleStore.withConnection(async (c) => {
          const [admin, account, mobileNumbers] = await Promise.all([
            getAdminProfile(c, pid),
            getAccountProfile(c, pid),
            getMobileNumbers(c, pid),
          ]);
          return { admin, account, mobileNumbers };
        }, coordinator.config.health.timeoutMs),
    },
  );
}
