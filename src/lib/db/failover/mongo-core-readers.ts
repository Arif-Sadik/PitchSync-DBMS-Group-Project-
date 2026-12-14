import type { Db } from "mongodb";

import type {
  BattingPerformance,
  BowlingPerformance,
  DashboardMetricValues,
  DashboardOverviewData,
  DashboardTableRow,
  FieldingPerformance,
  MatchListItem,
  MatchObservation,
  MatchRecord,
  MatchSummary,
  PlayerBattingMatchPerformance,
  PlayerBowlingMatchPerformance,
  PlayerFieldingMatchPerformance,
  PlayerPerformanceListItem,
  PlayerPerformanceRecord,
  PlayerSummary,
  TeamListItem,
  TeamRecord,
  TeamSummary,
  TournamentListItem,
  TournamentRecord,
} from "@/data/contracts";
import type { RoleId } from "@/features/auth/types";
import type { MatchListFilters } from "@/lib/db/queries/matches";
import type { PerformanceListFilters } from "@/lib/db/queries/performance";
import type { TeamListFilters } from "@/lib/db/queries/teams";
import type { TournamentListFilters } from "@/lib/db/queries/tournaments";
import { formatDate } from "@/lib/format-date";

import { mongoFindPlayerById, mongoListPlayers } from "./mongo-readers";

interface PersonDoc {
  person_id: number;
  first_name: string;
  last_name: string;
  is_deleted: number;
}

interface PlayerDoc {
  person_id: number;
  player_role: string;
  gender: "MALE" | "FEMALE";
  is_deleted: number;
}

interface TeamDoc {
  team_id: number;
  team_name: string;
  category: string;
  franchise_owner?: string | null;
  is_deleted: number;
}

interface PlaysForDoc {
  person_id: number;
  team_id: number;
  end_date?: string | null;
  is_deleted: number;
}

interface TournamentDoc {
  tournament_id: number;
  tournament_name: string;
  tournament_tier_level: string;
  season_year?: number | null;
  is_deleted: number;
}

interface TournamentSponsorDoc {
  tournament_id: number;
  sponsor: string;
  is_deleted: number;
}

interface MatchDoc {
  match_id: number;
  tournament_id: number;
  match_date: string;
  venue: string;
  match_format: string;
  match_status: string;
  result?: string | null;
  winner_team_id?: number | null;
  is_deleted: number;
}

interface IncludesDoc {
  match_id: number;
  team_id: number;
  is_deleted: number;
}

interface CareerDoc {
  record_id: number;
  person_id: number;
  tier_level: string;
  matches_played: number;
  is_deleted: number;
}

interface BattingSummaryDoc {
  bat_summary_id: number;
  record_id: number;
  format: string;
  is_deleted: number;
}

interface BowlingSummaryDoc {
  bowl_summary_id: number;
  record_id: number;
  format: string;
  is_deleted: number;
}

interface FieldingSummaryDoc {
  field_summary_id: number;
  record_id: number;
  format: string;
  is_deleted: number;
}

interface BattingPerfDoc {
  bat_stat_id: number;
  bat_summary_id: number;
  match_id: number;
  runs_scored: number;
  balls_faced: number;
  strike_rate: number;
  dismissal_type?: string | null;
  is_deleted: number;
}

interface BowlingPerfDoc {
  bowl_stat_id: number;
  bowl_summary_id: number;
  match_id: number;
  wickets_taken: number;
  balls_bowled: number;
  runs_conceded: number;
  economy_rate: number;
  is_deleted: number;
}

interface FieldingPerfDoc {
  field_stat_id: number;
  field_summary_id: number;
  match_id: number;
  catches: number;
  stumpings: number;
  runs_out_direct: number;
  byes_conceded: number;
  is_deleted: number;
}

interface ObservesDoc {
  match_id: number;
  admin_id: number;
  player_id: number;
  observation_date?: string | null;
  remarks?: string | null;
  is_deleted: number;
}

interface ComplaintDoc {
  complaint_id: number;
  source_type: string;
  date_received: string;
  is_deleted: number;
}

interface CaseDoc {
  case_id: number;
  status: string;
  date_opened: string;
  is_deleted: number;
}

interface SourceOfDoc {
  case_id: number;
  complaint_id: number;
  is_deleted: number;
}

interface InvolvesInDoc {
  case_id: number;
  person_id: number;
  is_deleted: number;
}

interface InvestigatesDoc {
  case_id: number;
  person_id: number;
  admin_id: number;
  is_deleted: number;
}

interface EvidenceDoc {
  case_id: number;
  is_deleted: number;
}

interface IntegrityAccessDoc {
  admin_id: number;
  access_scope: string;
  is_deleted: number;
}

function toOvers(balls: number): number {
  return Number(`${Math.floor(balls / 6)}.${balls % 6}`);
}

export async function mongoListTeams(db: Db, filters: TeamListFilters) {
  const [teams, playsFor, includes, matches] = await Promise.all([
    db.collection<TeamDoc>("team").find({ is_deleted: 0 }).toArray(),
    db.collection<PlaysForDoc>("plays_for").find({ end_date: null, is_deleted: 0 }).toArray(),
    db.collection<IncludesDoc>("includes").find({ is_deleted: 0 }).toArray(),
    db.collection<MatchDoc>("match").find({ is_deleted: 0 }).toArray(),
  ]);

  const activeMatchIds = new Set(matches.map((m) => m.match_id));
  const search = filters.q?.trim().toUpperCase();

  const filtered = teams.filter((t) => {
    if (filters.ownership === "franchise" && !t.franchise_owner) return false;
    if (filters.ownership === "board" && t.franchise_owner) return false;
    if (search) {
      const hit =
        t.team_name.toUpperCase().includes(search) ||
        String(t.team_id).includes(search) ||
        t.category.toUpperCase().includes(search);
      if (!hit) return false;
    }
    return true;
  });

  const sort = filters.sort ?? "name";
  filtered.sort((a, b) => {
    if (sort === "id") return a.team_id - b.team_id;
    if (sort === "category") {
      const c = a.category.localeCompare(b.category);
      if (c !== 0) return c;
    }
    const n = a.team_name.localeCompare(b.team_name);
    return n !== 0 ? n : a.team_id - b.team_id;
  });

  const rosterByTeam = new Map<number, Set<number>>();
  for (const pf of playsFor) {
    const set = rosterByTeam.get(pf.team_id) ?? new Set<number>();
    set.add(pf.person_id);
    rosterByTeam.set(pf.team_id, set);
  }

  const matchesByTeam = new Map<number, Set<number>>();
  for (const inc of includes) {
    if (!activeMatchIds.has(inc.match_id)) continue;
    const set = matchesByTeam.get(inc.team_id) ?? new Set<number>();
    set.add(inc.match_id);
    matchesByTeam.set(inc.team_id, set);
  }

  const totalItems = filtered.length;
  const offset = (filters.page - 1) * filters.pageSize;
  const data: readonly TeamListItem[] = filtered.slice(offset, offset + filters.pageSize).map((t) => ({
    teamId: String(t.team_id),
    teamName: t.team_name,
    category: t.category,
    franchiseOwner: t.franchise_owner ?? undefined,
    rosterCount: rosterByTeam.get(t.team_id)?.size ?? 0,
    matchCount: matchesByTeam.get(t.team_id)?.size ?? 0,
  }));

  return { data, totalItems };
}

export async function mongoFindTeamById(db: Db, teamId: number): Promise<TeamRecord | null> {
  const team = await db.collection<TeamDoc>("team").findOne({ team_id: teamId, is_deleted: 0 });
  if (!team) return null;

  const [playsFor, includes] = await Promise.all([
    db.collection<PlaysForDoc>("plays_for").find({ team_id: teamId, end_date: null, is_deleted: 0 }).toArray(),
    db.collection<IncludesDoc>("includes").find({ team_id: teamId, is_deleted: 0 }).toArray(),
  ]);

  const rosterPersonIds = [...new Set(playsFor.map((pf) => pf.person_id))];
  const [rosterPlayers, rosterPeople] =
    rosterPersonIds.length > 0
      ? await Promise.all([
          db.collection<PlayerDoc>("player").find({ person_id: { $in: rosterPersonIds }, is_deleted: 0 }).toArray(),
          db.collection<PersonDoc>("person").find({ person_id: { $in: rosterPersonIds }, is_deleted: 0 }).toArray(),
        ])
      : [[], []];

  const peopleMap = new Map(rosterPeople.map((p) => [p.person_id, p]));
  const roster: PlayerSummary[] = rosterPlayers
    .map((pl) => {
      const p = peopleMap.get(pl.person_id);
      return p
        ? {
            personId: String(p.person_id),
            fullName: `${p.first_name} ${p.last_name}`,
            playerRole: pl.player_role,
            gender: pl.gender,
            _sort: { role: pl.player_role, last: p.last_name, first: p.first_name, id: p.person_id },
          }
        : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort(
      (a, b) =>
        a._sort.role.localeCompare(b._sort.role) ||
        a._sort.last.localeCompare(b._sort.last) ||
        a._sort.first.localeCompare(b._sort.first) ||
        a._sort.id - b._sort.id,
    )
    .map((item) => ({
      personId: item.personId,
      fullName: item.fullName,
      playerRole: item.playerRole,
      gender: item.gender,
    }));

  const matchIds = [...new Set(includes.map((i) => i.match_id))];
  const matchDocs =
    matchIds.length > 0
      ? await db
          .collection<MatchDoc>("match")
          .find({ match_id: { $in: matchIds }, is_deleted: 0 })
          .sort({ match_date: -1, match_id: -1 })
          .toArray()
      : [];

  const tournamentIds = [...new Set(matchDocs.map((m) => m.tournament_id))];
  const [tournamentDocs, allMatchIncludes] = await Promise.all([
    tournamentIds.length > 0
      ? db.collection<TournamentDoc>("tournament").find({ tournament_id: { $in: tournamentIds }, is_deleted: 0 }).toArray()
      : [],
    matchIds.length > 0
      ? db.collection<IncludesDoc>("includes").find({ match_id: { $in: matchIds }, is_deleted: 0 }).toArray()
      : [],
  ]);

  const tournamentMap = new Map(tournamentDocs.map((tr) => [tr.tournament_id, tr]));
  const allTeamIds = [...new Set(allMatchIncludes.map((i) => i.team_id))];
  const teamDocs =
    allTeamIds.length > 0
      ? await db.collection<TeamDoc>("team").find({ team_id: { $in: allTeamIds }, is_deleted: 0 }).toArray()
      : [];
  const teamMap = new Map(teamDocs.map((t) => [t.team_id, t]));

  const teamsByMatch = new Map<number, TeamSummary[]>();
  for (const inc of allMatchIncludes) {
    const t = teamMap.get(inc.team_id);
    if (!t) continue;
    const arr = teamsByMatch.get(inc.match_id) ?? [];
    arr.push({
      teamId: String(t.team_id),
      teamName: t.team_name,
      category: t.category,
      franchiseOwner: t.franchise_owner ?? undefined,
    });
    teamsByMatch.set(inc.match_id, arr);
  }
  for (const arr of teamsByMatch.values()) {
    arr.sort((a, b) => a.teamName.localeCompare(b.teamName) || Number(a.teamId) - Number(b.teamId));
  }

  const matches: readonly MatchSummary[] = matchDocs
    .filter((m) => tournamentMap.has(m.tournament_id))
    .map((m) => ({
      matchId: String(m.match_id),
      tournamentId: String(m.tournament_id),
      tournamentName: tournamentMap.get(m.tournament_id)!.tournament_name,
      matchDate: m.match_date,
      venue: m.venue,
      teams: teamsByMatch.get(m.match_id) ?? [],
    }));

  return {
    teamId: String(team.team_id),
    teamName: team.team_name,
    category: team.category,
    franchiseOwner: team.franchise_owner ?? undefined,
    roster,
    matches,
  };
}

export async function mongoListTournaments(db: Db, filters: TournamentListFilters) {
  const [tournaments, sponsors, matches, includes] = await Promise.all([
    db.collection<TournamentDoc>("tournament").find({ is_deleted: 0 }).toArray(),
    db.collection<TournamentSponsorDoc>("tournament_sponsor").find({ is_deleted: 0 }).toArray(),
    db.collection<MatchDoc>("match").find({ is_deleted: 0 }).toArray(),
    db.collection<IncludesDoc>("includes").find({ is_deleted: 0 }).toArray(),
  ]);

  const search = filters.q?.trim().toUpperCase();
  const tier = filters.tier?.trim().toUpperCase();

  const filtered = tournaments.filter((tr) => {
    if (search) {
      const hit =
        tr.tournament_name.toUpperCase().includes(search) ||
        String(tr.tournament_id).includes(search) ||
        String(tr.season_year ?? "").includes(search);
      if (!hit) return false;
    }
    if (tier && !tr.tournament_tier_level.toUpperCase().includes(tier)) return false;
    return true;
  });

  const sort = filters.sort ?? "season";
  filtered.sort((a, b) => {
    if (sort === "id") return a.tournament_id - b.tournament_id;
    if (sort === "name") {
      const n = a.tournament_name.localeCompare(b.tournament_name);
      if (n !== 0) return n;
    }
    const ay = a.season_year ?? -Infinity;
    const by = b.season_year ?? -Infinity;
    if (ay !== by) return by - ay;
    const n = a.tournament_name.localeCompare(b.tournament_name);
    return n !== 0 ? n : a.tournament_id - b.tournament_id;
  });

  const sponsorCounts = new Map<number, number>();
  for (const s of sponsors) {
    sponsorCounts.set(s.tournament_id, (sponsorCounts.get(s.tournament_id) ?? 0) + 1);
  }

  const matchIdsByTournament = new Map<number, number[]>();
  const tournamentByMatch = new Map<number, number>();
  for (const m of matches) {
    const arr = matchIdsByTournament.get(m.tournament_id) ?? [];
    arr.push(m.match_id);
    matchIdsByTournament.set(m.tournament_id, arr);
    tournamentByMatch.set(m.match_id, m.tournament_id);
  }

  const teamsByTournament = new Map<number, Set<number>>();
  for (const inc of includes) {
    const tid = tournamentByMatch.get(inc.match_id);
    if (tid === undefined) continue;
    const set = teamsByTournament.get(tid) ?? new Set<number>();
    set.add(inc.team_id);
    teamsByTournament.set(tid, set);
  }

  const totalItems = filtered.length;
  const offset = (filters.page - 1) * filters.pageSize;
  const data: readonly TournamentListItem[] = filtered.slice(offset, offset + filters.pageSize).map((tr) => ({
    tournamentId: String(tr.tournament_id),
    tournamentName: tr.tournament_name,
    tierLevel: tr.tournament_tier_level,
    seasonYear: tr.season_year ?? undefined,
    sponsorCount: sponsorCounts.get(tr.tournament_id) ?? 0,
    teamCount: teamsByTournament.get(tr.tournament_id)?.size ?? 0,
    matchCount: matchIdsByTournament.get(tr.tournament_id)?.length ?? 0,
  }));

  return { data, totalItems };
}

export async function mongoFindTournamentById(db: Db, tournamentId: number): Promise<TournamentRecord | null> {
  const base = await db.collection<TournamentDoc>("tournament").findOne({ tournament_id: tournamentId, is_deleted: 0 });
  if (!base) return null;

  const [sponsors, matchDocs] = await Promise.all([
    db
      .collection<TournamentSponsorDoc>("tournament_sponsor")
      .find({ tournament_id: tournamentId, is_deleted: 0 })
      .sort({ sponsor: 1 })
      .toArray(),
    db
      .collection<MatchDoc>("match")
      .find({ tournament_id: tournamentId, is_deleted: 0 })
      .sort({ match_date: 1, match_id: 1 })
      .toArray(),
  ]);

  const matchIds = matchDocs.map((m) => m.match_id);
  const includes =
    matchIds.length > 0
      ? await db.collection<IncludesDoc>("includes").find({ match_id: { $in: matchIds }, is_deleted: 0 }).toArray()
      : [];
  const teamIds = [...new Set(includes.map((i) => i.team_id))];
  const teamDocs =
    teamIds.length > 0
      ? await db
          .collection<TeamDoc>("team")
          .find({ team_id: { $in: teamIds }, is_deleted: 0 })
          .sort({ team_name: 1, team_id: 1 })
          .toArray()
      : [];
  const teamMap = new Map(teamDocs.map((t) => [t.team_id, t]));

  const teamsByMatch = new Map<number, TeamSummary[]>();
  for (const inc of includes.sort((a, b) => a.team_id - b.team_id)) {
    const t = teamMap.get(inc.team_id);
    if (!t) continue;
    const arr = teamsByMatch.get(inc.match_id) ?? [];
    arr.push({
      teamId: String(t.team_id),
      teamName: t.team_name,
      category: t.category,
      franchiseOwner: t.franchise_owner ?? undefined,
    });
    teamsByMatch.set(inc.match_id, arr);
  }

  const teams: readonly TeamSummary[] = teamDocs.map((t) => ({
    teamId: String(t.team_id),
    teamName: t.team_name,
    category: t.category,
    franchiseOwner: t.franchise_owner ?? undefined,
  }));

  const matches: readonly MatchSummary[] = matchDocs.map((m) => ({
    matchId: String(m.match_id),
    tournamentId: String(base.tournament_id),
    tournamentName: base.tournament_name,
    matchDate: m.match_date,
    venue: m.venue,
    teams: teamsByMatch.get(m.match_id) ?? [],
    format: m.match_format,
    status: m.match_status,
    result: m.result ?? undefined,
    winnerTeamId: m.winner_team_id == null ? undefined : String(m.winner_team_id),
  }));

  return {
    tournamentId: String(base.tournament_id),
    tournamentName: base.tournament_name,
    tierLevel: base.tournament_tier_level,
    seasonYear: base.season_year ?? undefined,
    sponsors: sponsors.map((s) => s.sponsor),
    teams,
    matches,
  };
}

export async function mongoListMatches(db: Db, filters: MatchListFilters) {
  const [matches, tournaments, includes, teams] = await Promise.all([
    db.collection<MatchDoc>("match").find({ is_deleted: 0 }).toArray(),
    db.collection<TournamentDoc>("tournament").find({ is_deleted: 0 }).toArray(),
    db.collection<IncludesDoc>("includes").find({ is_deleted: 0 }).toArray(),
    db.collection<TeamDoc>("team").find({ is_deleted: 0 }).toArray(),
  ]);

  const tournamentMap = new Map(tournaments.map((t) => [t.tournament_id, t]));
  const teamMap = new Map(teams.map((t) => [t.team_id, t]));

  const teamsByMatch = new Map<number, TeamDoc[]>();
  for (const inc of includes) {
    const t = teamMap.get(inc.team_id);
    if (!t) continue;
    const arr = teamsByMatch.get(inc.match_id) ?? [];
    arr.push(t);
    teamsByMatch.set(inc.match_id, arr);
  }
  for (const arr of teamsByMatch.values()) arr.sort((a, b) => a.team_id - b.team_id);

  const search = filters.q?.trim().toUpperCase();
  const tournamentFilter = filters.tournament?.trim();

  const joined = matches
    .map((m) => {
      const tr = tournamentMap.get(m.tournament_id);
      return tr ? { m, tr, teams: teamsByMatch.get(m.match_id) ?? [] } : null;
    })
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .filter(({ m, tr, teams: matchTeams }) => {
      if (search) {
        const hit =
          String(m.match_id).includes(search) ||
          m.venue.toUpperCase().includes(search) ||
          tr.tournament_name.toUpperCase().includes(search) ||
          matchTeams.some((t) => t.team_name.toUpperCase().includes(search));
        if (!hit) return false;
      }
      if (tournamentFilter) {
        const hit =
          tr.tournament_name.toUpperCase().includes(tournamentFilter.toUpperCase()) ||
          String(tr.tournament_id) === tournamentFilter;
        if (!hit) return false;
      }
      if (filters.date && m.match_date.slice(0, 10) !== filters.date) {
        return false;
      }
      return true;
    });

  const sort = filters.sort ?? "date";
  joined.sort((a, b) => {
    if (sort === "id") return a.m.match_id - b.m.match_id;
    if (sort === "tournament") {
      const tn = a.tr.tournament_name.localeCompare(b.tr.tournament_name);
      if (tn !== 0) return tn;
      const d = b.m.match_date.localeCompare(a.m.match_date);
      return d !== 0 ? d : a.m.match_id - b.m.match_id;
    }
    const d = b.m.match_date.localeCompare(a.m.match_date);
    return d !== 0 ? d : b.m.match_id - a.m.match_id;
  });

  const totalItems = joined.length;
  const offset = (filters.page - 1) * filters.pageSize;
  const data: readonly MatchListItem[] = joined.slice(offset, offset + filters.pageSize).map(({ m, tr, teams: matchTeams }) => ({
    matchId: String(m.match_id),
    tournamentId: String(tr.tournament_id),
    tournamentName: tr.tournament_name,
    participatingTeams: matchTeams.map((t) => t.team_name).join(" vs "),
    matchDate: m.match_date,
    venue: m.venue,
    format: m.match_format,
    status: m.match_status,
  }));

  return { data, totalItems };
}

export async function mongoFindMatchById(db: Db, matchId: number): Promise<MatchRecord | null> {
  const match = await db.collection<MatchDoc>("match").findOne({ match_id: matchId, is_deleted: 0 });
  if (!match) return null;
  const tournament = await db
    .collection<TournamentDoc>("tournament")
    .findOne({ tournament_id: match.tournament_id, is_deleted: 0 });
  if (!tournament) return null;

  const [includes, batPerfs, bowlPerfs, fieldPerfs, observes] = await Promise.all([
    db.collection<IncludesDoc>("includes").find({ match_id: matchId, is_deleted: 0 }).sort({ team_id: 1 }).toArray(),
    db.collection<BattingPerfDoc>("batting_performance").find({ match_id: matchId, is_deleted: 0 }).toArray(),
    db.collection<BowlingPerfDoc>("bowling_performance").find({ match_id: matchId, is_deleted: 0 }).toArray(),
    db.collection<FieldingPerfDoc>("fielding_performance").find({ match_id: matchId, is_deleted: 0 }).toArray(),
    db
      .collection<ObservesDoc>("observes")
      .find({ match_id: matchId, is_deleted: 0 })
      .sort({ observation_date: -1, admin_id: 1, player_id: 1 })
      .toArray(),
  ]);

  const teamIds = includes.map((i) => i.team_id);
  const [teamDocs, batSums, bowlSums, fieldSums, careers, players, people] = await Promise.all([
    teamIds.length > 0 ? db.collection<TeamDoc>("team").find({ team_id: { $in: teamIds }, is_deleted: 0 }).toArray() : [],
    db.collection<BattingSummaryDoc>("batting_summary").find({ is_deleted: 0 }).toArray(),
    db.collection<BowlingSummaryDoc>("bowling_summary").find({ is_deleted: 0 }).toArray(),
    db.collection<FieldingSummaryDoc>("fielding_summary").find({ is_deleted: 0 }).toArray(),
    db.collection<CareerDoc>("career_record").find({ is_deleted: 0 }).toArray(),
    db.collection<PlayerDoc>("player").find({ is_deleted: 0 }).toArray(),
    db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
  ]);

  const teamMap = new Map(teamDocs.map((t) => [t.team_id, t]));
  const teams: readonly TeamSummary[] = teamIds
    .map((id) => teamMap.get(id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t))
    .map((t) => ({
      teamId: String(t.team_id),
      teamName: t.team_name,
      category: t.category,
      franchiseOwner: t.franchise_owner ?? undefined,
    }));

  const careerMap = new Map(careers.map((c) => [c.record_id, c]));
  const playerMap = new Map(players.map((p) => [p.person_id, p]));
  const personMap = new Map(people.map((p) => [p.person_id, p]));
  const batSumMap = new Map(batSums.map((s) => [s.bat_summary_id, s]));
  const bowlSumMap = new Map(bowlSums.map((s) => [s.bowl_summary_id, s]));
  const fieldSumMap = new Map(fieldSums.map((s) => [s.field_summary_id, s]));

  const resolvePlayer = (personId: number | undefined) => {
    if (personId === undefined) return null;
    const p = personMap.get(personId);
    const pl = playerMap.get(personId);
    if (!p || !pl) return null;
    return {
      personId: String(p.person_id),
      fullName: `${p.first_name} ${p.last_name}`,
      playerRole: pl.player_role,
      gender: pl.gender,
    };
  };

  const batting: readonly BattingPerformance[] = batPerfs
    .map((bp) => {
      const cr = careerMap.get(batSumMap.get(bp.bat_summary_id)?.record_id ?? -1);
      const pl = resolvePlayer(cr?.person_id);
      if (!pl) return null;
      return {
        performanceId: String(bp.bat_stat_id),
        player: pl,
        runsScored: Number(bp.runs_scored),
        ballsFaced: Number(bp.balls_faced),
        strikeRate: Number(bp.strike_rate),
        dismissalType: bp.dismissal_type ?? undefined,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.runsScored - a.runsScored || Number(a.player.personId) - Number(b.player.personId));

  const bowling: readonly BowlingPerformance[] = bowlPerfs
    .map((bp) => {
      const cr = careerMap.get(bowlSumMap.get(bp.bowl_summary_id)?.record_id ?? -1);
      const pl = resolvePlayer(cr?.person_id);
      if (!pl) return null;
      return {
        performanceId: String(bp.bowl_stat_id),
        player: pl,
        wicketsTaken: Number(bp.wickets_taken),
        oversBowled: toOvers(Number(bp.balls_bowled)),
        runsConceded: Number(bp.runs_conceded),
        economyRate: Number(bp.economy_rate),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.wicketsTaken - a.wicketsTaken || Number(a.player.personId) - Number(b.player.personId));

  const fielding: readonly FieldingPerformance[] = fieldPerfs
    .map((fp) => {
      const cr = careerMap.get(fieldSumMap.get(fp.field_summary_id)?.record_id ?? -1);
      const pl = resolvePlayer(cr?.person_id);
      if (!pl) return null;
      return {
        performanceId: String(fp.field_stat_id),
        player: pl,
        catches: Number(fp.catches),
        stumpings: Number(fp.stumpings),
        directRunouts: Number(fp.runs_out_direct),
        byesConceded: Number(fp.byes_conceded),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.catches - a.catches || Number(a.player.personId) - Number(b.player.personId));

  const observations: readonly MatchObservation[] = observes
    .map((o) => {
      const admin = personMap.get(o.admin_id);
      const pl = personMap.get(o.player_id);
      if (!admin || !pl) return null;
      return {
        administratorId: String(o.admin_id),
        administratorName: `${admin.first_name} ${admin.last_name}`,
        playerId: String(o.player_id),
        playerName: `${pl.first_name} ${pl.last_name}`,
        observationDate: o.observation_date ?? "",
        remarks: o.remarks ?? undefined,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return {
    matchId: String(match.match_id),
    tournamentId: String(tournament.tournament_id),
    tournamentName: tournament.tournament_name,
    matchDate: match.match_date,
    venue: match.venue,
    teams,
    format: match.match_format,
    status: match.match_status,
    result: match.result ?? undefined,
    winnerTeamId: match.winner_team_id == null ? undefined : String(match.winner_team_id),
    batting,
    bowling,
    fielding,
    observations,
  };
}

export async function mongoListPlayerPerformance(db: Db, filters: PerformanceListFilters) {
  const [people, players, careers, batSums, bowlSums, fieldSums] = await Promise.all([
    db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
    db.collection<PlayerDoc>("player").find({ is_deleted: 0 }).toArray(),
    db.collection<CareerDoc>("career_record").find({ is_deleted: 0 }).toArray(),
    db.collection<BattingSummaryDoc>("batting_summary").find({ is_deleted: 0 }).toArray(),
    db.collection<BowlingSummaryDoc>("bowling_summary").find({ is_deleted: 0 }).toArray(),
    db.collection<FieldingSummaryDoc>("fielding_summary").find({ is_deleted: 0 }).toArray(),
  ]);

  const playerMap = new Map(players.map((pl) => [pl.person_id, pl]));
  const careersByPerson = new Map<number, CareerDoc[]>();
  for (const cr of careers) {
    const arr = careersByPerson.get(cr.person_id) ?? [];
    arr.push(cr);
    careersByPerson.set(cr.person_id, arr);
  }

  const batByRecord = new Map<number, BattingSummaryDoc[]>();
  for (const s of batSums) {
    const arr = batByRecord.get(s.record_id) ?? [];
    arr.push(s);
    batByRecord.set(s.record_id, arr);
  }
  const bowlByRecord = new Map<number, BowlingSummaryDoc[]>();
  for (const s of bowlSums) {
    const arr = bowlByRecord.get(s.record_id) ?? [];
    arr.push(s);
    bowlByRecord.set(s.record_id, arr);
  }
  const fieldByRecord = new Map<number, FieldingSummaryDoc[]>();
  for (const s of fieldSums) {
    const arr = fieldByRecord.get(s.record_id) ?? [];
    arr.push(s);
    fieldByRecord.set(s.record_id, arr);
  }

  const search = filters.q?.trim().toUpperCase();
  const tierFilter = filters.tier?.trim().toUpperCase();
  const formatFilter = filters.format?.trim().toUpperCase();

  const items = people
    .map((p) => {
      const pl = playerMap.get(p.person_id);
      if (!pl) return null;
      const pCareers = careersByPerson.get(p.person_id) ?? [];

      if (search) {
        const hit = `${p.first_name} ${p.last_name}`.toUpperCase().includes(search) || String(p.person_id).includes(search);
        if (!hit) return null;
      }
      if (tierFilter && !pCareers.some((c) => c.tier_level.toUpperCase().includes(tierFilter))) return null;
      if (formatFilter) {
        const hasFormat = pCareers.some(
          (c) =>
            (batByRecord.get(c.record_id) ?? []).some((s) => s.format.toUpperCase() === formatFilter) ||
            (bowlByRecord.get(c.record_id) ?? []).some((s) => s.format.toUpperCase() === formatFilter) ||
            (fieldByRecord.get(c.record_id) ?? []).some((s) => s.format.toUpperCase() === formatFilter),
        );
        if (!hasFormat) return null;
      }

      const matchesPlayed = pCareers.reduce((acc, c) => acc + Number(c.matches_played ?? 0), 0);
      const batCount = pCareers.reduce((acc, c) => acc + (batByRecord.get(c.record_id)?.length ?? 0), 0);
      const bowlCount = pCareers.reduce((acc, c) => acc + (bowlByRecord.get(c.record_id)?.length ?? 0), 0);
      const fieldCount = pCareers.reduce((acc, c) => acc + (fieldByRecord.get(c.record_id)?.length ?? 0), 0);

      return {
        personId: String(p.person_id),
        fullName: `${p.first_name} ${p.last_name}`,
        playerRole: pl.player_role,
        gender: pl.gender,
        careerRecordCount: pCareers.length,
        matchesPlayed,
        battingSummaryCount: batCount,
        bowlingSummaryCount: bowlCount,
        fieldingSummaryCount: fieldCount,
        _first: p.first_name,
        _last: p.last_name,
        _id: p.person_id,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const sort = filters.sort ?? "name";
  items.sort((a, b) => {
    if (sort === "id") return a._id - b._id;
    if (sort === "matches") {
      const m = b.matchesPlayed - a.matchesPlayed;
      if (m !== 0) return m;
    }
    return a._first.localeCompare(b._first) || a._last.localeCompare(b._last) || a._id - b._id;
  });

  const totalItems = items.length;
  const offset = (filters.page - 1) * filters.pageSize;
  const data: readonly PlayerPerformanceListItem[] = items
    .slice(offset, offset + filters.pageSize)
    .map((item) => ({
      personId: item.personId,
      fullName: item.fullName,
      playerRole: item.playerRole,
      gender: item.gender,
      careerRecordCount: item.careerRecordCount,
      matchesPlayed: item.matchesPlayed,
      battingSummaryCount: item.battingSummaryCount,
      bowlingSummaryCount: item.bowlingSummaryCount,
      fieldingSummaryCount: item.fieldingSummaryCount,
    }));

  return { data, totalItems };
}

export async function mongoFindPlayerPerformance(db: Db, playerId: number): Promise<PlayerPerformanceRecord | null> {
  const base = await mongoFindPlayerById(db, playerId);
  if (!base) return null;

  const careers = await db.collection<CareerDoc>("career_record").find({ person_id: playerId, is_deleted: 0 }).toArray();
  const recordIds = careers.map((c) => c.record_id);

  const [batSums, bowlSums, fieldSums, batPerfs, bowlPerfs, fieldPerfs, matches] = await Promise.all([
    recordIds.length > 0 ? db.collection<BattingSummaryDoc>("batting_summary").find({ record_id: { $in: recordIds }, is_deleted: 0 }).toArray() : [],
    recordIds.length > 0 ? db.collection<BowlingSummaryDoc>("bowling_summary").find({ record_id: { $in: recordIds }, is_deleted: 0 }).toArray() : [],
    recordIds.length > 0 ? db.collection<FieldingSummaryDoc>("fielding_summary").find({ record_id: { $in: recordIds }, is_deleted: 0 }).toArray() : [],
    db.collection<BattingPerfDoc>("batting_performance").find({ is_deleted: 0 }).toArray(),
    db.collection<BowlingPerfDoc>("bowling_performance").find({ is_deleted: 0 }).toArray(),
    db.collection<FieldingPerfDoc>("fielding_performance").find({ is_deleted: 0 }).toArray(),
    db.collection<MatchDoc>("match").find({ is_deleted: 0 }).toArray(),
  ]);

  const matchMap = new Map(matches.map((m) => [m.match_id, m]));
  const batSumIds = new Set(batSums.map((s) => s.bat_summary_id));
  const bowlSumIds = new Set(bowlSums.map((s) => s.bowl_summary_id));
  const fieldSumIds = new Set(fieldSums.map((s) => s.field_summary_id));

  const battingPerformances: readonly PlayerBattingMatchPerformance[] = batPerfs
    .filter((bp) => batSumIds.has(bp.bat_summary_id) && matchMap.has(bp.match_id))
    .map((bp) => {
      const m = matchMap.get(bp.match_id)!;
      return {
        performanceId: String(bp.bat_stat_id),
        matchId: String(m.match_id),
        matchDate: m.match_date,
        venue: m.venue,
        runsScored: Number(bp.runs_scored),
        ballsFaced: Number(bp.balls_faced),
        strikeRate: Number(bp.strike_rate),
        dismissalType: bp.dismissal_type ?? undefined,
      };
    })
    .sort((a, b) => b.matchDate.localeCompare(a.matchDate) || Number(b.matchId) - Number(a.matchId));

  const bowlingPerformances: readonly PlayerBowlingMatchPerformance[] = bowlPerfs
    .filter((bp) => bowlSumIds.has(bp.bowl_summary_id) && matchMap.has(bp.match_id))
    .map((bp) => {
      const m = matchMap.get(bp.match_id)!;
      return {
        performanceId: String(bp.bowl_stat_id),
        matchId: String(m.match_id),
        matchDate: m.match_date,
        venue: m.venue,
        wicketsTaken: Number(bp.wickets_taken),
        oversBowled: toOvers(Number(bp.balls_bowled)),
        runsConceded: Number(bp.runs_conceded),
        economyRate: Number(bp.economy_rate),
      };
    })
    .sort((a, b) => b.matchDate.localeCompare(a.matchDate) || Number(b.matchId) - Number(a.matchId));

  const fieldingPerformances: readonly PlayerFieldingMatchPerformance[] = fieldPerfs
    .filter((fp) => fieldSumIds.has(fp.field_summary_id) && matchMap.has(fp.match_id))
    .map((fp) => {
      const m = matchMap.get(fp.match_id)!;
      return {
        performanceId: String(fp.field_stat_id),
        matchId: String(m.match_id),
        matchDate: m.match_date,
        venue: m.venue,
        catches: Number(fp.catches),
        stumpings: Number(fp.stumpings),
        directRunouts: Number(fp.runs_out_direct),
        byesConceded: Number(fp.byes_conceded),
      };
    })
    .sort((a, b) => b.matchDate.localeCompare(a.matchDate) || Number(b.matchId) - Number(a.matchId));

  return { ...base, battingPerformances, bowlingPerformances, fieldingPerformances };
}

function metrics(first: number, second: number, third: number, fourth: number): DashboardMetricValues {
  return [first, second, third, fourth];
}

function row(key: string, cells: readonly (string | number)[], href?: string): DashboardTableRow {
  return { key, cells: cells.map(String), href };
}

export async function mongoGetDashboardOverview(db: Db, role: RoleId, personId: number): Promise<DashboardOverviewData> {
  if (role === "super-admin" || role === "guest" || role === "board-admin") {
    const superAdministrator = role === "super-admin" || role === "guest";
    const [players, teams, tournaments] = await Promise.all([
      mongoListPlayers(db, { page: 1, pageSize: 5, sort: "id" }),
      mongoListTeams(db, { page: 1, pageSize: 1, sort: "id" }),
      mongoListTournaments(db, { page: 1, pageSize: superAdministrator ? 5 : 1, sort: "season" }),
    ]);

    if (!superAdministrator) {
      const matches = await mongoListMatches(db, { page: 1, pageSize: 5, sort: "date" });
      return {
        metricValues: metrics(players.totalItems, teams.totalItems, tournaments.totalItems, matches.totalItems),
        primaryRows: matches.data.map((match) =>
          row(
            match.matchId,
            [match.matchId, match.tournamentName, match.participatingTeams || "—", formatDate(match.matchDate), match.venue],
            `/matches/${match.matchId}`,
          ),
        ),
        secondaryRows: players.data.map((player) =>
          row(
            player.personId,
            [player.fullName, player.personId, player.playerRole, player.teamAssociationCount],
            `/players/${player.personId}`,
          ),
        ),
        tertiaryRows: [],
      };
    }

    const [cases, sources] = await Promise.all([
      db.collection<CaseDoc>("case_record").find({ is_deleted: 0 }).sort({ date_opened: -1, case_id: -1 }).toArray(),
      db.collection<SourceOfDoc>("source_of").find({ is_deleted: 0 }).toArray(),
    ]);
    const complaintsByCase = new Map<number, number>();
    for (const s of sources) complaintsByCase.set(s.case_id, (complaintsByCase.get(s.case_id) ?? 0) + 1);

    return {
      metricValues: metrics(players.totalItems, teams.totalItems, tournaments.totalItems, cases.length),
      primaryRows: tournaments.data.map((tr) =>
        row(
          tr.tournamentId,
          [tr.seasonYear ? `${tr.tournamentName} ${tr.seasonYear}` : tr.tournamentName, tr.tierLevel, tr.teamCount, tr.matchCount],
          `/tournaments/${tr.tournamentId}`,
        ),
      ),
      secondaryRows: cases.slice(0, 5).map((c) =>
        row(
          String(c.case_id),
          [c.case_id, c.status, formatDate(c.date_opened), complaintsByCase.get(c.case_id) ?? 0],
          `/integrity/cases/${c.case_id}`,
        ),
      ),
      tertiaryRows: [],
    };
  }

  if (role === "performance-manager") {
    const [careers, batSums, bowlSums, fieldSums, playersList, batPerfs, bowlPerfs, fieldPerfs, matches, people, players] =
      await Promise.all([
        db.collection<CareerDoc>("career_record").find({ is_deleted: 0 }).toArray(),
        db.collection<BattingSummaryDoc>("batting_summary").find({ is_deleted: 0 }).toArray(),
        db.collection<BowlingSummaryDoc>("bowling_summary").find({ is_deleted: 0 }).toArray(),
        db.collection<FieldingSummaryDoc>("fielding_summary").find({ is_deleted: 0 }).toArray(),
        mongoListPlayerPerformance(db, { page: 1, pageSize: 5, sort: "matches" }),
        db.collection<BattingPerfDoc>("batting_performance").find({ is_deleted: 0 }).toArray(),
        db.collection<BowlingPerfDoc>("bowling_performance").find({ is_deleted: 0 }).toArray(),
        db.collection<FieldingPerfDoc>("fielding_performance").find({ is_deleted: 0 }).toArray(),
        db.collection<MatchDoc>("match").find({ is_deleted: 0 }).toArray(),
        db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
        db.collection<PlayerDoc>("player").find({ is_deleted: 0 }).toArray(),
      ]);

    const careerMap = new Map(careers.map((c) => [c.record_id, c]));
    const batSumMap = new Map(batSums.map((s) => [s.bat_summary_id, s]));
    const bowlSumMap = new Map(bowlSums.map((s) => [s.bowl_summary_id, s]));
    const fieldSumMap = new Map(fieldSums.map((s) => [s.field_summary_id, s]));
    const matchMap = new Map(matches.map((m) => [m.match_id, m]));
    const personMap = new Map(people.map((p) => [p.person_id, p]));
    const playerSet = new Set(players.map((p) => p.person_id));

    const coverageMap = new Map<string, { matchId: number; matchDate: string; personId: number; name: string; bat: number; bowl: number; field: number }>();
    const addCov = (matchId: number, recId: number | undefined, kind: "bat" | "bowl" | "field") => {
      if (recId === undefined) return;
      const cr = careerMap.get(recId);
      const m = matchMap.get(matchId);
      const p = cr ? personMap.get(cr.person_id) : undefined;
      if (!cr || !m || !p || !playerSet.has(p.person_id)) return;
      const key = `${matchId}-${p.person_id}`;
      const existing = coverageMap.get(key) ?? {
        matchId,
        matchDate: m.match_date,
        personId: p.person_id,
        name: `${p.first_name} ${p.last_name}`,
        bat: 0,
        bowl: 0,
        field: 0,
      };
      existing[kind] += 1;
      coverageMap.set(key, existing);
    };

    for (const bp of batPerfs) addCov(bp.match_id, batSumMap.get(bp.bat_summary_id)?.record_id, "bat");
    for (const bp of bowlPerfs) addCov(bp.match_id, bowlSumMap.get(bp.bowl_summary_id)?.record_id, "bowl");
    for (const fp of fieldPerfs) addCov(fp.match_id, fieldSumMap.get(fp.field_summary_id)?.record_id, "field");

    const coverage = [...coverageMap.values()]
      .sort((a, b) => b.matchDate.localeCompare(a.matchDate) || b.matchId - a.matchId || a.personId - b.personId)
      .slice(0, 5);

    return {
      metricValues: metrics(careers.length, batSums.length, bowlSums.length, fieldSums.length),
      primaryRows: playersList.data.map((player) =>
        row(
          player.personId,
          [player.fullName, player.careerRecordCount, player.matchesPlayed, player.battingSummaryCount, player.bowlingSummaryCount, player.fieldingSummaryCount],
          `/performance/players/${player.personId}`,
        ),
      ),
      secondaryRows: coverage.map((e) => row(`${e.matchId}-${e.personId}`, [e.matchId, e.name, e.bat, e.bowl, e.field], `/matches/${e.matchId}`)),
      tertiaryRows: [],
    };
  }

  if (role === "match-official") {
    const [matches, tournaments, batPerfs, bowlPerfs, fieldPerfs, observes, people, matchList] = await Promise.all([
      db.collection<MatchDoc>("match").find({ is_deleted: 0 }).sort({ match_date: -1, match_id: -1 }).toArray(),
      db.collection<TournamentDoc>("tournament").countDocuments({ is_deleted: 0 }),
      db.collection<BattingPerfDoc>("batting_performance").find({ is_deleted: 0 }).toArray(),
      db.collection<BowlingPerfDoc>("bowling_performance").find({ is_deleted: 0 }).toArray(),
      db.collection<FieldingPerfDoc>("fielding_performance").find({ is_deleted: 0 }).toArray(),
      db.collection<ObservesDoc>("observes").find({ is_deleted: 0 }).sort({ observation_date: -1, match_id: -1 }).toArray(),
      db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
      mongoListMatches(db, { page: 1, pageSize: 5, sort: "date" }),
    ]);

    const personMap = new Map(people.map((p) => [p.person_id, p]));
    const activeMatchIds = new Set(matches.map((m) => m.match_id));

    return {
      metricValues: metrics(matches.length, tournaments, batPerfs.length + bowlPerfs.length + fieldPerfs.length, observes.length),
      primaryRows: matchList.data.map((m) =>
        row(m.matchId, [m.matchId, m.tournamentName, m.participatingTeams || "—", formatDate(m.matchDate), m.venue, "View"], `/matches/${m.matchId}`),
      ),
      secondaryRows: matches.slice(0, 5).map((m) =>
        row(
          `coverage-${m.match_id}`,
          [
            m.match_id,
            batPerfs.filter((p) => p.match_id === m.match_id).length,
            bowlPerfs.filter((p) => p.match_id === m.match_id).length,
            fieldPerfs.filter((p) => p.match_id === m.match_id).length,
          ],
          `/matches/${m.match_id}`,
        ),
      ),
      tertiaryRows: observes
        .filter((o) => activeMatchIds.has(o.match_id) && personMap.has(o.player_id))
        .slice(0, 5)
        .map((o, i) => {
          const p = personMap.get(o.player_id)!;
          return row(
            `observation-${o.match_id}-${i}`,
            [o.match_id, `${p.first_name} ${p.last_name}`, formatDate(o.observation_date ?? null), o.remarks ?? "—"],
            `/matches/${o.match_id}`,
          );
        }),
    };
  }

  if (role === "integrity-officer") {
    const [complaints, cases, sources, involves, investigates, investigatorsCount, evidenceCount] = await Promise.all([
      db.collection<ComplaintDoc>("complaint").find({ is_deleted: 0 }).sort({ date_received: -1, complaint_id: -1 }).toArray(),
      db.collection<CaseDoc>("case_record").find({ is_deleted: 0 }).sort({ date_opened: -1, case_id: -1 }).toArray(),
      db.collection<SourceOfDoc>("source_of").find({ is_deleted: 0 }).toArray(),
      db.collection<InvolvesInDoc>("involves_in").find({ is_deleted: 0 }).toArray(),
      db.collection<InvestigatesDoc>("investigates").find({ is_deleted: 0 }).toArray(),
      db.collection<IntegrityAccessDoc>("integrity_officer_access").countDocuments({ access_scope: "INVESTIGATOR", is_deleted: 0 }),
      db.collection<EvidenceDoc>("evidence").countDocuments({ is_deleted: 0 }),
    ]);

    const linkedCasesByComplaint = new Map<number, number>();
    for (const s of sources) linkedCasesByComplaint.set(s.complaint_id, (linkedCasesByComplaint.get(s.complaint_id) ?? 0) + 1);
    const playersByCase = new Map<number, Set<number>>();
    for (const inv of involves) {
      const s = playersByCase.get(inv.case_id) ?? new Set();
      s.add(inv.person_id);
      playersByCase.set(inv.case_id, s);
    }
    const adminsByCase = new Map<number, Set<number>>();
    for (const inv of investigates) {
      const s = adminsByCase.get(inv.case_id) ?? new Set();
      s.add(inv.admin_id);
      adminsByCase.set(inv.case_id, s);
    }

    return {
      metricValues: metrics(complaints.length, cases.length, investigatorsCount, evidenceCount),
      primaryRows: cases.slice(0, 5).map((c) =>
        row(
          String(c.case_id),
          [c.case_id, c.status, formatDate(c.date_opened), playersByCase.get(c.case_id)?.size ?? 0, adminsByCase.get(c.case_id)?.size ?? 0],
          `/integrity/cases/${c.case_id}`,
        ),
      ),
      secondaryRows: complaints.slice(0, 5).map((cp) =>
        row(
          String(cp.complaint_id),
          [cp.complaint_id, formatDate(cp.date_received), cp.source_type, linkedCasesByComplaint.get(cp.complaint_id) ?? 0],
          `/integrity/complaints/${cp.complaint_id}`,
        ),
      ),
      tertiaryRows: [],
    };
  }

  // Player dashboard
  const record = await mongoFindPlayerPerformance(db, personId);
  if (!record) return { metricValues: metrics(0, 0, 0, 0), primaryRows: [], secondaryRows: [], tertiaryRows: [] };

  const perfByMatch = new Map<string, { date: string; batting: number; bowling: number; fielding: number }>();
  for (const p of record.battingPerformances) perfByMatch.set(p.matchId, { ...(perfByMatch.get(p.matchId) ?? { date: p.matchDate, batting: 0, bowling: 0, fielding: 0 }), batting: 1 });
  for (const p of record.bowlingPerformances) perfByMatch.set(p.matchId, { ...(perfByMatch.get(p.matchId) ?? { date: p.matchDate, batting: 0, bowling: 0, fielding: 0 }), bowling: 1 });
  for (const p of record.fieldingPerformances) perfByMatch.set(p.matchId, { ...(perfByMatch.get(p.matchId) ?? { date: p.matchDate, batting: 0, bowling: 0, fielding: 0 }), fielding: 1 });
  const performanceCount = record.battingPerformances.length + record.bowlingPerformances.length + record.fieldingPerformances.length;

  return {
    metricValues: metrics(record.teams.length, record.careerRecords.length, perfByMatch.size, performanceCount),
    primaryRows: record.careerRecords.slice(0, 5).map((career) =>
      row(
        career.recordId,
        [career.tierLevel, career.locationType, career.matchesPlayed, career.batting.length, career.bowling.length, career.fielding.length],
        `/performance/players/${record.personId}`,
      ),
    ),
    secondaryRows: [...perfByMatch.entries()]
      .sort((a, b) => b[1].date.localeCompare(a[1].date))
      .slice(0, 5)
      .map(([matchId, e]) =>
        row(
          matchId,
          [matchId, formatDate(e.date), e.batting ? "Recorded" : "—", e.bowling ? "Recorded" : "—", e.fielding ? "Recorded" : "—"],
          `/matches/${matchId}`,
        ),
      ),
    tertiaryRows: [],
  };
}
