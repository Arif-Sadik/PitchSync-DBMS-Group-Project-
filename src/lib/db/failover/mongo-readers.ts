import type { Db } from "mongodb";

import type {
  BattingSummary,
  BowlingSummary,
  CareerRecord,
  FieldingSummary,
  PlayerListItem,
  PlayerRecord,
  SelectOption,
  TeamAssociation,
} from "@/data/contracts";
import type { PlayerListFilters } from "@/lib/db/queries/players";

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

interface PlayerDoc {
  person_id: number;
  player_role: string;
  gender: "MALE" | "FEMALE";
  family_background?: string | null;
  is_deleted: number;
}

interface PhoneDoc {
  person_id: number;
  phone: string;
  is_deleted: number;
}

interface PlaysForDoc {
  person_id: number;
  team_id: number;
  is_deleted: number;
}

interface TeamDoc {
  team_id: number;
  team_name: string;
  category: string;
  franchise_owner?: string | null;
  is_deleted: number;
}

interface EducationDoc {
  person_id: number;
  education_no: number;
  education_info?: {
    degree_class?: string | null;
    institute_or_board?: string | null;
    result?: string | null;
    subject?: string | null;
  } | null;
  is_deleted: number;
}

interface AchievementDoc {
  person_id: number;
  achievement: string;
  is_deleted: number;
}

interface CareerDoc {
  record_id: number;
  person_id: number;
  tier_level: string;
  location_type: string;
  matches_played: number;
  start_date: string;
  end_date?: string | null;
  is_deleted: number;
}

interface BattingSummaryDoc {
  bat_summary_id: number;
  record_id: number;
  format: string;
  total_runs: number;
  batting_avg: number;
  strike_rate: number;
  highest_score: number;
  is_deleted: number;
}

interface BowlingSummaryDoc {
  bowl_summary_id: number;
  record_id: number;
  format: string;
  total_wickets: number;
  bowling_avg: number;
  best_bowling_figures: string;
  is_deleted: number;
}

interface FieldingSummaryDoc {
  field_summary_id: number;
  record_id: number;
  format: string;
  total_catches: number;
  total_stumpings: number;
  total_runouts: number;
  most_dismissals_in_match: number;
  is_deleted: number;
}

function formatAddress(parts: readonly (string | null | undefined)[]): string | undefined {
  const value = parts.filter((p): p is string => Boolean(p?.trim())).join(", ");
  return value || undefined;
}

function formatEducation(doc: EducationDoc): string {
  const info = doc.education_info;
  return [info?.degree_class, info?.subject, info?.institute_or_board, info?.result].filter(Boolean).join(" · ");
}

export async function mongoListPlayers(db: Db, filters: PlayerListFilters) {
  const playerMatch: Record<string, unknown> = { is_deleted: 0 };
  if (filters.role) playerMatch.player_role = filters.role;
  if (filters.gender) playerMatch.gender = filters.gender;

  let allowedTeamPersonIds: Set<number> | null = null;
  if (filters.team) {
    const pfRows = await db
      .collection<PlaysForDoc>("plays_for")
      .find({ team_id: Number(filters.team), is_deleted: 0 }, { projection: { person_id: 1 } })
      .toArray();
    allowedTeamPersonIds = new Set(pfRows.map((r) => r.person_id));
    if (allowedTeamPersonIds.size === 0) {
      return { data: [] as readonly PlayerListItem[], totalItems: 0 };
    }
    playerMatch.person_id = { $in: [...allowedTeamPersonIds] };
  }

  const players = await db.collection<PlayerDoc>("player").find(playerMatch).toArray();
  if (players.length === 0) {
    return { data: [] as readonly PlayerListItem[], totalItems: 0 };
  }

  const playerMap = new Map(players.map((pl) => [pl.person_id, pl]));
  const personIds = [...playerMap.keys()];

  const people = await db
    .collection<PersonDoc>("person")
    .find({ person_id: { $in: personIds }, is_deleted: 0 })
    .toArray();

  const search = filters.q?.trim().toUpperCase();
  const joined = people
    .map((p) => {
      const pl = playerMap.get(p.person_id);
      return pl ? { person: p, player: pl } : null;
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .filter(({ person }) => {
      if (!search) return true;
      const fullName = `${person.first_name} ${person.last_name}`.toUpperCase();
      return fullName.includes(search) || String(person.person_id).includes(search);
    });

  const sortMode = filters.sort ?? "name";
  joined.sort((a, b) => {
    if (sortMode === "id") return a.person.person_id - b.person.person_id;
    if (sortMode === "role") {
      const roleCmp = a.player.player_role.localeCompare(b.player.player_role);
      if (roleCmp !== 0) return roleCmp;
    }
    const fnCmp = a.person.first_name.localeCompare(b.person.first_name);
    if (fnCmp !== 0) return fnCmp;
    const lnCmp = a.person.last_name.localeCompare(b.person.last_name);
    if (lnCmp !== 0) return lnCmp;
    return a.person.person_id - b.person.person_id;
  });

  const totalItems = joined.length;
  const offset = (filters.page - 1) * filters.pageSize;
  const pageItems = joined.slice(offset, offset + filters.pageSize);
  const pagePersonIds = pageItems.map((item) => item.person.person_id);

  if (pagePersonIds.length === 0) {
    return { data: [] as readonly PlayerListItem[], totalItems };
  }

  const [phones, teamLinks] = await Promise.all([
    db
      .collection<PhoneDoc>("person_phone")
      .find({ person_id: { $in: pagePersonIds }, is_deleted: 0 })
      .toArray(),
    db
      .collection<PlaysForDoc>("plays_for")
      .find({ person_id: { $in: pagePersonIds }, is_deleted: 0 })
      .toArray(),
  ]);

  const minPhoneByPerson = new Map<number, string>();
  for (const row of phones) {
    const existing = minPhoneByPerson.get(row.person_id);
    if (!existing || row.phone < existing) {
      minPhoneByPerson.set(row.person_id, row.phone);
    }
  }

  const distinctTeamsByPerson = new Map<number, Set<number>>();
  for (const link of teamLinks) {
    let set = distinctTeamsByPerson.get(link.person_id);
    if (!set) {
      set = new Set();
      distinctTeamsByPerson.set(link.person_id, set);
    }
    set.add(link.team_id);
  }

  const data: readonly PlayerListItem[] = pageItems.map(({ person, player }) => ({
    personId: String(person.person_id),
    fullName: `${person.first_name} ${person.last_name}`,
    playerRole: player.player_role,
    gender: player.gender,
    phone: minPhoneByPerson.get(person.person_id),
    teamAssociationCount: distinctTeamsByPerson.get(person.person_id)?.size ?? 0,
  }));

  return { data, totalItems };
}

export async function mongoListPlayerTeamOptions(db: Db): Promise<readonly SelectOption[]> {
  const teams = await db
    .collection<TeamDoc>("team")
    .find({ is_deleted: 0 })
    .sort({ team_name: 1, team_id: 1 })
    .toArray();
  return teams.map((t) => ({ value: String(t.team_id), label: t.team_name }));
}

export async function mongoFindPlayerById(db: Db, playerId: number): Promise<PlayerRecord | null> {
  const [person, player] = await Promise.all([
    db.collection<PersonDoc>("person").findOne({ person_id: playerId, is_deleted: 0 }),
    db.collection<PlayerDoc>("player").findOne({ person_id: playerId, is_deleted: 0 }),
  ]);

  if (!person || !player) return null;

  const [phones, achievements, educations, playsFor, careers] = await Promise.all([
    db.collection<PhoneDoc>("person_phone").find({ person_id: playerId, is_deleted: 0 }).sort({ phone: 1 }).toArray(),
    db
      .collection<AchievementDoc>("player_achievement")
      .find({ person_id: playerId, is_deleted: 0 })
      .sort({ achievement: 1 })
      .toArray(),
    db
      .collection<EducationDoc>("player_education")
      .find({ person_id: playerId, is_deleted: 0 })
      .sort({ education_no: 1 })
      .toArray(),
    db.collection<PlaysForDoc>("plays_for").find({ person_id: playerId, is_deleted: 0 }).toArray(),
    db
      .collection<CareerDoc>("career_record")
      .find({ person_id: playerId, is_deleted: 0 })
      .sort({ start_date: -1, record_id: -1 })
      .toArray(),
  ]);

  const teamIds = [...new Set(playsFor.map((pf) => pf.team_id))];
  const teamDocs =
    teamIds.length > 0
      ? await db
          .collection<TeamDoc>("team")
          .find({ team_id: { $in: teamIds }, is_deleted: 0 })
          .sort({ team_name: 1, team_id: 1 })
          .toArray()
      : [];

  const recordIds = careers.map((c) => c.record_id);
  const [battingDocs, bowlingDocs, fieldingDocs] =
    recordIds.length > 0
      ? await Promise.all([
          db
            .collection<BattingSummaryDoc>("batting_summary")
            .find({ record_id: { $in: recordIds }, is_deleted: 0 })
            .sort({ record_id: 1, format: 1 })
            .toArray(),
          db
            .collection<BowlingSummaryDoc>("bowling_summary")
            .find({ record_id: { $in: recordIds }, is_deleted: 0 })
            .sort({ record_id: 1, format: 1 })
            .toArray(),
          db
            .collection<FieldingSummaryDoc>("fielding_summary")
            .find({ record_id: { $in: recordIds }, is_deleted: 0 })
            .sort({ record_id: 1, format: 1 })
            .toArray(),
        ])
      : [[], [], []];

  const battingByRecord = new Map<string, BattingSummary[]>();
  for (const row of battingDocs) {
    const key = String(row.record_id);
    const list = battingByRecord.get(key) ?? [];
    list.push({
      summaryId: String(row.bat_summary_id),
      format: row.format,
      totalRuns: Number(row.total_runs),
      battingAverage: Number(row.batting_avg),
      strikeRate: Number(row.strike_rate),
      highestScore: Number(row.highest_score),
    });
    battingByRecord.set(key, list);
  }

  const bowlingByRecord = new Map<string, BowlingSummary[]>();
  for (const row of bowlingDocs) {
    const key = String(row.record_id);
    const list = bowlingByRecord.get(key) ?? [];
    list.push({
      summaryId: String(row.bowl_summary_id),
      format: row.format,
      totalWickets: Number(row.total_wickets),
      bowlingAverage: Number(row.bowling_avg),
      bestBowlingFigures: row.best_bowling_figures,
    });
    bowlingByRecord.set(key, list);
  }

  const fieldingByRecord = new Map<string, FieldingSummary[]>();
  for (const row of fieldingDocs) {
    const key = String(row.record_id);
    const list = fieldingByRecord.get(key) ?? [];
    list.push({
      summaryId: String(row.field_summary_id),
      format: row.format,
      totalCatches: Number(row.total_catches),
      totalStumpings: Number(row.total_stumpings),
      totalRunouts: Number(row.total_runouts),
      mostDismissalsInMatch: String(row.most_dismissals_in_match),
    });
    fieldingByRecord.set(key, list);
  }

  const teams: readonly TeamAssociation[] = teamDocs.map((row) => ({
    team: {
      teamId: String(row.team_id),
      teamName: row.team_name,
      category: row.category,
      franchiseOwner: row.franchise_owner ?? undefined,
    },
  }));

  const careerRecords: readonly CareerRecord[] = careers.map((row) => ({
    recordId: String(row.record_id),
    tierLevel: row.tier_level,
    locationType: row.location_type,
    matchesPlayed: Number(row.matches_played),
    startDate: row.start_date,
    endDate: row.end_date ?? undefined,
    batting: battingByRecord.get(String(row.record_id)) ?? [],
    bowling: bowlingByRecord.get(String(row.record_id)) ?? [],
    fielding: fieldingByRecord.get(String(row.record_id)) ?? [],
  }));

  const pres = person.present_address;
  const perm = person.permanent_address;

  return {
    personId: String(person.person_id),
    fullName: `${person.first_name} ${person.last_name}`,
    playerRole: player.player_role,
    gender: player.gender,
    person: {
      personId: String(person.person_id),
      firstName: person.first_name,
      lastName: person.last_name,
      dateOfBirth: person.dob,
      presentAddress: formatAddress([pres?.address_line, pres?.upazila_or_thana, pres?.district, pres?.division]),
      permanentAddress: formatAddress([perm?.address_line, perm?.upazila_or_thana, perm?.district, perm?.division]),
      presentAddressDetails: {
        addressLine: pres?.address_line ?? undefined,
        upazilaOrThana: pres?.upazila_or_thana ?? undefined,
        district: pres?.district ?? undefined,
        division: pres?.division ?? undefined,
      },
      permanentAddressDetails: {
        addressLine: perm?.address_line ?? undefined,
        upazilaOrThana: perm?.upazila_or_thana ?? undefined,
        district: perm?.district ?? undefined,
        division: perm?.division ?? undefined,
      },
      phones: phones.map((p) => p.phone),
    },
    education: educations.length > 0 ? educations.map(formatEducation).filter(Boolean).join("; ") : undefined,
    familyBackground: player.family_background ?? undefined,
    achievements: achievements.map((a) => a.achievement),
    teams,
    careerRecords,
  };
}
