import type { Db } from "mongodb";

import type {
  AssignableInvestigator,
  AssignedCaseItem,
  CaseWithoutEvidenceItem,
  ComplaintCaseSummary,
  ComplaintListItem,
  ComplaintRecord,
  EvidenceRecord,
  FindingConclusion,
  FindingRecommendation,
  FindingReviewStatus,
  FrequentlyViolatedRuleItem,
  IntegrityCaseListItem,
  IntegrityCaseRecord,
  IntegrityInvestigator,
  IntegrityOfficerListItem,
  InvestigationAssignment,
  InvestigationFinding,
  InvestigatorCaseDetail,
  InvestigatorDashboardMetrics,
  InvestigatorWorkloadItem,
  NeedsRevisionFindingItem,
  PendingFindingReviewItem,
  PlayerSummary,
  RulebookListItem,
  RulebookRecord,
  RuleCaseSummary,
  UnassignedInvolvementItem,
} from "@/data/contracts";
import type { IntegrityScope } from "@/features/auth/types";
import type { IntegrityDashboardMetrics } from "@/lib/db/queries/integrity/01-dashboard/metrics";
import type { ComplaintListFilters } from "@/lib/db/queries/integrity/02-complaints/complaints";
import type { PendingComplaintItem } from "@/lib/db/queries/integrity/02-complaints/pending-complaints";
import type { CaseListFilters } from "@/lib/db/queries/integrity/03-cases/case-registry";
import type { RulebookListFilters } from "@/lib/db/queries/integrity/05-rulebook/rulebook";

interface PersonDoc {
  person_id: number;
  first_name: string;
  last_name: string;
  is_deleted: number;
}

interface AdminDoc {
  person_id: number;
  designation: string;
  department: string;
  email: string;
  is_deleted: number;
}

interface PlayerDoc {
  person_id: number;
  player_role: string;
  gender: "MALE" | "FEMALE";
  is_deleted: number;
}

interface UserAccountDoc {
  person_id: number;
  account_status: string;
  is_deleted: number;
}

interface IntegrityAccessDoc {
  admin_id: number;
  access_scope: IntegrityScope;
  is_deleted: number;
}

interface ComplaintDoc {
  complaint_id: number;
  source_type: string;
  date_received: string;
  description: string;
  misconduct_type?: string | null;
  is_deleted: number;
}

interface CaseDoc {
  case_id: number;
  status: string;
  date_opened: string;
  involvement_type?: string | null;
  referral_status?: string | null;
  referred_to_authority?: string | null;
  is_deleted: number;
}

interface SourceOfDoc {
  case_id: number;
  complaint_id: number;
  is_deleted: number;
}

interface InvolvesInDoc {
  person_id: number;
  case_id: number;
  is_deleted: number;
}

interface InvestigatesDoc {
  person_id: number;
  case_id: number;
  admin_id: number;
  is_deleted: number;
}

interface RulebookDoc {
  rule_id: number;
  clause_no: string;
  category: string;
  is_deleted: number;
}

interface ViolatesDoc {
  case_id: number;
  rule_id: number;
  is_deleted: number;
}

interface EvidenceDoc {
  case_id: number;
  evidence_no: number;
  description: string;
  collected_date: string;
  is_deleted: number;
}

interface FindingDoc {
  person_id: number;
  case_id: number;
  submitted_by_admin_id: number;
  conclusion: FindingConclusion;
  finding_description: string;
  recommendation: FindingRecommendation;
  submitted_at: string;
  review_status: FindingReviewStatus;
  reviewed_by_admin_id?: number | null;
  reviewed_at?: string | null;
  manager_comment?: string | null;
  is_deleted: number;
}

const UNRESOLVED_STATUSES = new Set(["OPEN", "UNDER_INVESTIGATION", "REFERRED"]);

export async function mongoGetManagerDashboardMetrics(db: Db): Promise<IntegrityDashboardMetrics> {
  const [totalComplaints, cases, accesses, admins, people, evidences] = await Promise.all([
    db.collection<ComplaintDoc>("complaint").countDocuments({ is_deleted: 0 }),
    db.collection<CaseDoc>("case_record").find({ is_deleted: 0 }).toArray(),
    db.collection<IntegrityAccessDoc>("integrity_officer_access").find({ access_scope: "INVESTIGATOR", is_deleted: 0 }).toArray(),
    db.collection<AdminDoc>("admin").find({ is_deleted: 0 }).toArray(),
    db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
    db.collection<EvidenceDoc>("evidence").find({ is_deleted: 0 }).toArray(),
  ]);

  const activeCaseIds = new Set(cases.map((c) => c.case_id));
  const unresolvedCases = cases.filter((c) => UNRESOLVED_STATUSES.has(c.status)).length;
  const adminSet = new Set(admins.map((a) => a.person_id));
  const personSet = new Set(people.map((p) => p.person_id));
  const investigatorOfficers = accesses.filter((a) => adminSet.has(a.admin_id) && personSet.has(a.admin_id)).length;
  const evidenceItems = evidences.filter((e) => activeCaseIds.has(e.case_id)).length;

  return { totalComplaints, unresolvedCases, investigatorOfficers, evidenceItems };
}

export async function mongoGetInvestigatorDashboardMetrics(
  db: Db,
  adminId: number,
): Promise<InvestigatorDashboardMetrics> {
  const [investigates, cases, findings] = await Promise.all([
    db.collection<InvestigatesDoc>("investigates").find({ admin_id: adminId, is_deleted: 0 }).toArray(),
    db.collection<CaseDoc>("case_record").find({ is_deleted: 0 }).toArray(),
    db.collection<FindingDoc>("investigation_finding").find({ submitted_by_admin_id: adminId, is_deleted: 0 }).toArray(),
  ]);

  const caseMap = new Map(cases.map((c) => [c.case_id, c]));
  const activeCaseSet = new Set<number>();
  const closedCaseSet = new Set<number>();
  let activeAssignments = 0;

  for (const inv of investigates) {
    const c = caseMap.get(inv.case_id);
    if (!c) continue;
    if (c.status === "CLOSED") {
      closedCaseSet.add(c.case_id);
    } else {
      activeCaseSet.add(c.case_id);
      activeAssignments += 1;
    }
  }

  const pendingReviewCount = findings.filter((f) => f.review_status === "PENDING").length;
  const revisionRequestedCount = findings.filter((f) => f.review_status === "REVISION_REQUESTED").length;

  return {
    activeCases: activeCaseSet.size,
    activeAssignments,
    closedAssignedCases: closedCaseSet.size,
    pendingReviewCount,
    revisionRequestedCount,
  };
}

export async function mongoListFindingsNeedingRevision(
  db: Db,
  adminId: number,
): Promise<readonly NeedsRevisionFindingItem[]> {
  const [findings, people] = await Promise.all([
    db
      .collection<FindingDoc>("investigation_finding")
      .find({ submitted_by_admin_id: adminId, review_status: "REVISION_REQUESTED", is_deleted: 0 })
      .sort({ submitted_at: -1, case_id: 1 })
      .toArray(),
    db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
  ]);

  const personMap = new Map(people.map((p) => [p.person_id, p]));
  return findings
    .filter((f) => personMap.has(f.person_id))
    .map((f) => {
      const p = personMap.get(f.person_id)!;
      return {
        caseId: String(f.case_id),
        playerId: String(f.person_id),
        playerName: `${p.first_name} ${p.last_name}`,
        recommendation: f.recommendation,
        submittedAt: f.submitted_at,
        reviewStatus: f.review_status,
        managerComment: f.manager_comment ?? null,
      };
    });
}

export async function mongoListComplaints(db: Db, filters: ComplaintListFilters) {
  const [complaints, sources, cases] = await Promise.all([
    db.collection<ComplaintDoc>("complaint").find({ is_deleted: 0 }).toArray(),
    db.collection<SourceOfDoc>("source_of").find({ is_deleted: 0 }).toArray(),
    db.collection<CaseDoc>("case_record").find({ is_deleted: 0 }).toArray(),
  ]);

  const activeCaseIds = new Set(cases.map((c) => c.case_id));
  const linkedCounts = new Map<number, number>();
  for (const s of sources) {
    if (!activeCaseIds.has(s.case_id)) continue;
    linkedCounts.set(s.complaint_id, (linkedCounts.get(s.complaint_id) ?? 0) + 1);
  }

  const totalItems = complaints.length;
  const search = filters.q?.trim().toUpperCase();
  const sourceFilter = filters.source?.trim().toUpperCase();

  const filtered = complaints
    .filter((c) => {
      if (search) {
        const hit =
          String(c.complaint_id).includes(search) ||
          c.source_type.toUpperCase().includes(search) ||
          c.description.toUpperCase().includes(search) ||
          (c.misconduct_type ?? "").toUpperCase().includes(search);
        if (!hit) return false;
      }
      if (sourceFilter && !c.source_type.toUpperCase().includes(sourceFilter)) return false;
      const day = c.date_received.slice(0, 10);
      if (filters.from && day < filters.from) return false;
      if (filters.to && day > filters.to) return false;
      return true;
    })
    .sort((a, b) => b.date_received.localeCompare(a.date_received) || b.complaint_id - a.complaint_id);

  const offset = (filters.page - 1) * filters.pageSize;
  const data: readonly ComplaintListItem[] = filtered.slice(offset, offset + filters.pageSize).map((c) => ({
    complaintId: String(c.complaint_id),
    sourceType: c.source_type,
    dateReceived: c.date_received,
    description: c.description,
    misconductType: c.misconduct_type ?? undefined,
    linkedCaseCount: linkedCounts.get(c.complaint_id) ?? 0,
  }));

  return { data, totalItems };
}

export async function mongoFindComplaintById(db: Db, complaintId: number): Promise<ComplaintRecord | null> {
  const complaint = await db.collection<ComplaintDoc>("complaint").findOne({ complaint_id: complaintId, is_deleted: 0 });
  if (!complaint) return null;

  const sources = await db.collection<SourceOfDoc>("source_of").find({ complaint_id: complaintId, is_deleted: 0 }).toArray();
  const caseIds = sources.map((s) => s.case_id);
  const cases =
    caseIds.length > 0
      ? await db
          .collection<CaseDoc>("case_record")
          .find({ case_id: { $in: caseIds }, is_deleted: 0 })
          .sort({ date_opened: -1, case_id: -1 })
          .toArray()
      : [];

  const linkedCases: readonly ComplaintCaseSummary[] = cases.map((c) => ({
    caseId: String(c.case_id),
    status: c.status,
    dateOpened: c.date_opened,
  }));

  return {
    complaintId: String(complaint.complaint_id),
    sourceType: complaint.source_type,
    dateReceived: complaint.date_received,
    description: complaint.description,
    misconductType: complaint.misconduct_type ?? undefined,
    caseIds: linkedCases.map((c) => c.caseId),
    linkedCases,
  };
}

export async function mongoGetPendingComplaints(db: Db): Promise<readonly PendingComplaintItem[]> {
  const [complaints, sources, cases] = await Promise.all([
    db
      .collection<ComplaintDoc>("complaint")
      .find({ is_deleted: 0 })
      .sort({ date_received: -1, complaint_id: -1 })
      .toArray(),
    db.collection<SourceOfDoc>("source_of").find({ is_deleted: 0 }).toArray(),
    db.collection<CaseDoc>("case_record").find({ is_deleted: 0 }).toArray(),
  ]);

  const activeCaseIds = new Set(cases.map((c) => c.case_id));
  const linkedComplaints = new Set(sources.filter((s) => activeCaseIds.has(s.case_id)).map((s) => s.complaint_id));

  return complaints
    .filter((c) => !linkedComplaints.has(c.complaint_id))
    .map((c) => ({
      complaintId: String(c.complaint_id),
      dateReceived: c.date_received,
      sourceType: c.source_type,
      misconductType: c.misconduct_type ?? null,
      description: c.description,
    }));
}

export async function mongoListCases(db: Db, filters: CaseListFilters) {
  const [cases, involves, investigates, players, admins, people] = await Promise.all([
    db.collection<CaseDoc>("case_record").find({ is_deleted: 0 }).toArray(),
    db.collection<InvolvesInDoc>("involves_in").find({ is_deleted: 0 }).toArray(),
    db.collection<InvestigatesDoc>("investigates").find({ is_deleted: 0 }).toArray(),
    db.collection<PlayerDoc>("player").find({ is_deleted: 0 }).toArray(),
    db.collection<AdminDoc>("admin").find({ is_deleted: 0 }).toArray(),
    db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
  ]);

  const personSet = new Set(people.map((p) => p.person_id));
  const playerSet = new Set(players.filter((pl) => personSet.has(pl.person_id)).map((pl) => pl.person_id));
  const adminSet = new Set(admins.filter((a) => personSet.has(a.person_id)).map((a) => a.person_id));

  const playersByCase = new Map<number, Set<number>>();
  for (const inv of involves) {
    if (!playerSet.has(inv.person_id)) continue;
    const set = playersByCase.get(inv.case_id) ?? new Set();
    set.add(inv.person_id);
    playersByCase.set(inv.case_id, set);
  }

  const investigatorsByCase = new Map<number, Set<number>>();
  for (const inv of investigates) {
    if (!adminSet.has(inv.admin_id)) continue;
    if (!playersByCase.get(inv.case_id)?.has(inv.person_id)) continue;
    const set = investigatorsByCase.get(inv.case_id) ?? new Set();
    set.add(inv.admin_id);
    investigatorsByCase.set(inv.case_id, set);
  }

  const totalItems = cases.length;
  const search = filters.q?.trim().toUpperCase();
  const statusFilter = filters.status?.trim().toUpperCase();

  const filtered = cases
    .filter((c) => {
      if (search) {
        const hit =
          String(c.case_id).includes(search) ||
          c.status.toUpperCase().includes(search) ||
          (c.involvement_type ?? "").toUpperCase().includes(search) ||
          (c.referred_to_authority ?? "").toUpperCase().includes(search);
        if (!hit) return false;
      }
      if (statusFilter && !c.status.toUpperCase().includes(statusFilter)) return false;
      if (filters.opened && c.date_opened.slice(0, 10) !== filters.opened) return false;
      return true;
    })
    .sort((a, b) => b.date_opened.localeCompare(a.date_opened) || b.case_id - a.case_id);

  const offset = (filters.page - 1) * filters.pageSize;
  const data: readonly IntegrityCaseListItem[] = filtered.slice(offset, offset + filters.pageSize).map((c) => ({
    caseId: String(c.case_id),
    status: c.status,
    dateOpened: c.date_opened,
    referralStatus: c.referral_status ?? "NOT_REFERRED",
    involvedPlayerCount: playersByCase.get(c.case_id)?.size ?? 0,
    investigatorCount: investigatorsByCase.get(c.case_id)?.size ?? 0,
    complaintCount: 0,
  }));

  return { data, totalItems };
}

export async function mongoFindCaseById(db: Db, caseId: number): Promise<IntegrityCaseRecord | null> {
  const c = await db.collection<CaseDoc>("case_record").findOne({ case_id: caseId, is_deleted: 0 });
  if (!c) return null;

  const [involves, investigates, sources, violates, evidences, players, admins, people, accesses] = await Promise.all([
    db.collection<InvolvesInDoc>("involves_in").find({ case_id: caseId, is_deleted: 0 }).toArray(),
    db.collection<InvestigatesDoc>("investigates").find({ case_id: caseId, is_deleted: 0 }).toArray(),
    db.collection<SourceOfDoc>("source_of").find({ case_id: caseId, is_deleted: 0 }).toArray(),
    db.collection<ViolatesDoc>("violates").find({ case_id: caseId, is_deleted: 0 }).toArray(),
    db
      .collection<EvidenceDoc>("evidence")
      .find({ case_id: caseId, is_deleted: 0 })
      .sort({ evidence_no: 1 })
      .toArray(),
    db.collection<PlayerDoc>("player").find({ is_deleted: 0 }).toArray(),
    db.collection<AdminDoc>("admin").find({ is_deleted: 0 }).toArray(),
    db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
    db.collection<IntegrityAccessDoc>("integrity_officer_access").find({ is_deleted: 0 }).toArray(),
  ]);

  const complaintIds = sources.map((s) => s.complaint_id);
  const ruleIds = violates.map((v) => v.rule_id);
  const [complaintDocs, ruleDocs] = await Promise.all([
    complaintIds.length > 0
      ? db
          .collection<ComplaintDoc>("complaint")
          .find({ complaint_id: { $in: complaintIds }, is_deleted: 0 })
          .sort({ date_received: -1, complaint_id: -1 })
          .toArray()
      : [],
    ruleIds.length > 0
      ? db
          .collection<RulebookDoc>("rulebook")
          .find({ rule_id: { $in: ruleIds }, is_deleted: 0 })
          .sort({ category: 1, clause_no: 1, rule_id: 1 })
          .toArray()
      : [],
  ]);

  const personMap = new Map(people.map((p) => [p.person_id, p]));
  const playerMap = new Map(players.map((pl) => [pl.person_id, pl]));
  const adminMap = new Map(admins.map((a) => [a.person_id, a]));
  const accessMap = new Map(accesses.map((a) => [a.admin_id, a.access_scope]));

  const invByPlayer = new Map<number, Set<number>>();
  const teamPlayersByAdmin = new Map<number, Set<number>>();
  for (const inv of investigates) {
    const admin = adminMap.get(inv.admin_id);
    const adminPerson = personMap.get(inv.admin_id);
    if (!admin || !adminPerson) continue;
    const pSet = invByPlayer.get(inv.person_id) ?? new Set();
    pSet.add(inv.admin_id);
    invByPlayer.set(inv.person_id, pSet);

    const aSet = teamPlayersByAdmin.get(inv.admin_id) ?? new Set();
    aSet.add(inv.person_id);
    teamPlayersByAdmin.set(inv.admin_id, aSet);
  }

  const involvedPlayers: InvestigationAssignment[] = involves
    .map((inv) => {
      const pl = playerMap.get(inv.person_id);
      const p = personMap.get(inv.person_id);
      if (!pl || !p) return null;
      return {
        player: {
          personId: String(p.person_id),
          fullName: `${p.first_name} ${p.last_name}`,
          playerRole: pl.player_role,
          gender: "MALE" as const,
        },
        involvementType: c.involvement_type ?? "Not recorded",
        investigatorIds: [...(invByPlayer.get(p.person_id) ?? [])].map(String),
        _first: p.first_name,
        _last: p.last_name,
        _id: p.person_id,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a._first.localeCompare(b._first) || a._last.localeCompare(b._last) || a._id - b._id)
    .map((item) => ({
      player: item.player,
      involvementType: item.involvementType,
      investigatorIds: item.investigatorIds,
    }));

  const activePlayerIds = new Set(involvedPlayers.map((ip) => Number(ip.player.personId)));
  const investigators: IntegrityInvestigator[] = [...teamPlayersByAdmin.entries()]
    .map(([adminId, pSet]) => {
      const a = adminMap.get(adminId);
      const p = personMap.get(adminId);
      if (!a || !p) return null;
      const validPlayers = [...pSet].filter((pid) => activePlayerIds.has(pid));
      if (validPlayers.length === 0) return null;
      const scope = accessMap.get(adminId);
      return {
        administratorId: String(adminId),
        fullName: `${p.first_name} ${p.last_name}`,
        designation: scope === "MANAGER" ? "Integrity Manager" : scope === "INVESTIGATOR" ? "Integrity Investigator" : a.designation,
        department: a.department,
        assignedPlayerIds: validPlayers.map(String),
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.fullName.localeCompare(b.fullName) || Number(a.administratorId) - Number(b.administratorId));

  const complaints: readonly ComplaintRecord[] = complaintDocs.map((comp) => ({
    complaintId: String(comp.complaint_id),
    sourceType: comp.source_type,
    dateReceived: comp.date_received,
    description: comp.description,
    misconductType: comp.misconduct_type ?? undefined,
    caseIds: [String(caseId)],
  }));

  const rules: readonly RulebookRecord[] = ruleDocs.map((r) => ({
    ruleId: String(r.rule_id),
    clauseNumber: r.clause_no,
    category: r.category,
    caseIds: [String(caseId)],
  }));

  const evidence: readonly EvidenceRecord[] = evidences.map((e) => ({
    evidenceNumber: String(e.evidence_no),
    description: e.description,
    collectedDate: e.collected_date,
  }));

  return {
    caseId: String(c.case_id),
    status: c.status,
    dateOpened: c.date_opened,
    referralStatus: c.referral_status ?? "NOT_REFERRED",
    referredToAuthority: c.referred_to_authority ?? undefined,
    complaints,
    involvedPlayers,
    rules,
    evidence,
    investigators,
  };
}

export async function mongoGetMyAssignedCases(db: Db, adminId: number): Promise<readonly AssignedCaseItem[]> {
  const [investigates, cases, involves, players, people] = await Promise.all([
    db.collection<InvestigatesDoc>("investigates").find({ admin_id: adminId, is_deleted: 0 }).toArray(),
    db.collection<CaseDoc>("case_record").find({ is_deleted: 0 }).toArray(),
    db.collection<InvolvesInDoc>("involves_in").find({ is_deleted: 0 }).toArray(),
    db.collection<PlayerDoc>("player").find({ is_deleted: 0 }).toArray(),
    db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
  ]);

  const caseMap = new Map(cases.map((c) => [c.case_id, c]));
  const involvesSet = new Set(involves.map((i) => `${i.case_id}:${i.person_id}`));
  const playerMap = new Map(players.map((p) => [p.person_id, p]));
  const personMap = new Map(people.map((p) => [p.person_id, p]));

  return investigates
    .map((inv) => {
      const c = caseMap.get(inv.case_id);
      const pl = playerMap.get(inv.person_id);
      const p = personMap.get(inv.person_id);
      if (!c || !pl || !p || !involvesSet.has(`${inv.case_id}:${inv.person_id}`)) return null;
      return {
        caseId: String(c.case_id),
        status: c.status,
        dateOpened: c.date_opened,
        involvementType: c.involvement_type ?? null,
        referralStatus: c.referral_status ?? null,
        assignedPlayerId: String(p.person_id),
        assignedPlayerName: `${p.first_name} ${p.last_name}`,
        playerRole: pl.player_role ?? null,
        _first: p.first_name,
        _last: p.last_name,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort(
      (a, b) =>
        b.dateOpened.localeCompare(a.dateOpened) ||
        Number(b.caseId) - Number(a.caseId) ||
        a._first.localeCompare(b._first) ||
        a._last.localeCompare(b._last),
    )
    .map((item) => ({
      caseId: item.caseId,
      status: item.status,
      dateOpened: item.dateOpened,
      involvementType: item.involvementType,
      referralStatus: item.referralStatus,
      assignedPlayerId: item.assignedPlayerId,
      assignedPlayerName: item.assignedPlayerName,
      playerRole: item.playerRole,
    }));
}

export async function mongoGetAssignedCaseForInvestigator(
  db: Db,
  adminId: number,
  caseId: number,
): Promise<InvestigatorCaseDetail | null> {
  const detail = await mongoFindCaseById(db, caseId);
  if (!detail) return null;

  return {
    caseId: detail.caseId,
    status: detail.status,
    dateOpened: detail.dateOpened,
    referralStatus: detail.referralStatus,
    referredToAuthority: detail.referredToAuthority,
    complaints: detail.complaints,
    rules: detail.rules,
    evidence: detail.evidence,
    myAssignments: detail.involvedPlayers.filter((a) => a.investigatorIds.includes(String(adminId))),
  };
}

export async function mongoListPlayerOptions(db: Db): Promise<readonly PlayerSummary[]> {
  const [players, people] = await Promise.all([
    db.collection<PlayerDoc>("player").find({ is_deleted: 0 }).toArray(),
    db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
  ]);

  const personMap = new Map(people.map((p) => [p.person_id, p]));
  return players
    .map((pl) => {
      const p = personMap.get(pl.person_id);
      return p
        ? {
            personId: String(p.person_id),
            fullName: `${p.first_name} ${p.last_name}`,
            playerRole: pl.player_role,
            gender: pl.gender,
            _first: p.first_name,
            _last: p.last_name,
          }
        : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a._first.localeCompare(b._first) || a._last.localeCompare(b._last))
    .map((item) => ({
      personId: item.personId,
      fullName: item.fullName,
      playerRole: item.playerRole,
      gender: item.gender,
    }));
}

export async function mongoListCaseFindings(db: Db, caseId: number): Promise<readonly InvestigationFinding[]> {
  const [findings, people, admins] = await Promise.all([
    db.collection<FindingDoc>("investigation_finding").find({ case_id: caseId, is_deleted: 0 }).toArray(),
    db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
    db.collection<AdminDoc>("admin").find({ is_deleted: 0 }).toArray(),
  ]);

  const personMap = new Map(people.map((p) => [p.person_id, p]));
  const adminSet = new Set(admins.map((a) => a.person_id));

  return findings
    .map((f) => {
      const pp = personMap.get(f.person_id);
      const sap = personMap.get(f.submitted_by_admin_id);
      if (!pp || !sap || !adminSet.has(f.submitted_by_admin_id)) return null;
      const rap = f.reviewed_by_admin_id && adminSet.has(f.reviewed_by_admin_id) ? personMap.get(f.reviewed_by_admin_id) : undefined;
      return {
        playerId: String(f.person_id),
        playerName: `${pp.first_name} ${pp.last_name}`,
        submittedByAdminId: String(f.submitted_by_admin_id),
        investigatorName: `${sap.first_name} ${sap.last_name}`,
        conclusion: f.conclusion,
        description: f.finding_description,
        recommendation: f.recommendation,
        submittedAt: f.submitted_at,
        reviewStatus: f.review_status,
        reviewedByAdminId: f.reviewed_by_admin_id == null ? null : String(f.reviewed_by_admin_id),
        reviewerName: rap ? `${rap.first_name} ${rap.last_name}` : null,
        reviewedAt: f.reviewed_at ?? null,
        managerComment: f.manager_comment ?? null,
        _first: pp.first_name,
        _last: pp.last_name,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a._first.localeCompare(b._first) || a._last.localeCompare(b._last) || Number(a.playerId) - Number(b.playerId))
    .map((item) => ({
      playerId: item.playerId,
      playerName: item.playerName,
      submittedByAdminId: item.submittedByAdminId,
      investigatorName: item.investigatorName,
      conclusion: item.conclusion,
      description: item.description,
      recommendation: item.recommendation,
      submittedAt: item.submittedAt,
      reviewStatus: item.reviewStatus,
      reviewedByAdminId: item.reviewedByAdminId,
      reviewerName: item.reviewerName,
      reviewedAt: item.reviewedAt,
      managerComment: item.managerComment,
    }));
}

export async function mongoListInvestigatorFindings(
  db: Db,
  adminId: number,
  caseId: number,
): Promise<readonly InvestigationFinding[]> {
  const detail = await mongoFindCaseById(db, caseId);
  if (!detail) return [];
  const allowed = new Set(
    detail.involvedPlayers.filter((a) => a.investigatorIds.includes(String(adminId))).map((a) => a.player.personId),
  );
  const all = await mongoListCaseFindings(db, caseId);
  return all.filter((f) => allowed.has(f.playerId));
}

export async function mongoListPendingFindingReviews(db: Db): Promise<readonly PendingFindingReviewItem[]> {
  const [findings, people, admins] = await Promise.all([
    db
      .collection<FindingDoc>("investigation_finding")
      .find({ is_deleted: 0, review_status: "PENDING" })
      .sort({ submitted_at: -1, case_id: 1, person_id: 1 })
      .toArray(),
    db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
    db.collection<AdminDoc>("admin").find({ is_deleted: 0 }).toArray(),
  ]);

  const personMap = new Map(people.map((p) => [p.person_id, p]));
  const adminSet = new Set(admins.map((a) => a.person_id));

  return findings
    .map((f) => {
      const pp = personMap.get(f.person_id);
      const ap = personMap.get(f.submitted_by_admin_id);
      if (!pp || !ap || !adminSet.has(f.submitted_by_admin_id)) return null;
      return {
        caseId: String(f.case_id),
        playerId: String(f.person_id),
        playerName: `${pp.first_name} ${pp.last_name}`,
        submittedByAdminId: String(f.submitted_by_admin_id),
        investigatorName: `${ap.first_name} ${ap.last_name}`,
        recommendation: f.recommendation,
        submittedAt: f.submitted_at,
        reviewStatus: f.review_status,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);
}

export async function mongoListRules(db: Db, filters: RulebookListFilters) {
  const [rules, violates, cases] = await Promise.all([
    db.collection<RulebookDoc>("rulebook").find({ is_deleted: 0 }).toArray(),
    db.collection<ViolatesDoc>("violates").find({ is_deleted: 0 }).toArray(),
    db.collection<CaseDoc>("case_record").find({ is_deleted: 0 }).toArray(),
  ]);

  const activeCaseIds = new Set(cases.map((c) => c.case_id));
  const countsByRule = new Map<number, number>();
  for (const v of violates) {
    if (!activeCaseIds.has(v.case_id)) continue;
    countsByRule.set(v.rule_id, (countsByRule.get(v.rule_id) ?? 0) + 1);
  }

  const totalItems = rules.length;
  const search = filters.q?.trim().toUpperCase();
  const categoryFilter = filters.category?.trim().toUpperCase();

  const filtered = rules
    .filter((r) => {
      if (search) {
        const hit =
          String(r.rule_id).includes(search) ||
          r.clause_no.toUpperCase().includes(search) ||
          r.category.toUpperCase().includes(search);
        if (!hit) return false;
      }
      if (categoryFilter && !r.category.toUpperCase().includes(categoryFilter)) return false;
      return true;
    })
    .sort((a, b) => a.category.localeCompare(b.category) || a.clause_no.localeCompare(b.clause_no) || a.rule_id - b.rule_id);

  const offset = (filters.page - 1) * filters.pageSize;
  const data: readonly RulebookListItem[] = filtered.slice(offset, offset + filters.pageSize).map((r) => ({
    ruleId: String(r.rule_id),
    clauseNumber: r.clause_no,
    category: r.category,
    linkedCaseCount: countsByRule.get(r.rule_id) ?? 0,
  }));

  return { data, totalItems };
}

export async function mongoFindRuleById(db: Db, ruleId: number): Promise<RulebookRecord | null> {
  const rule = await db.collection<RulebookDoc>("rulebook").findOne({ rule_id: ruleId, is_deleted: 0 });
  if (!rule) return null;

  const violates = await db.collection<ViolatesDoc>("violates").find({ rule_id: ruleId, is_deleted: 0 }).toArray();
  const caseIds = violates.map((v) => v.case_id);
  const cases =
    caseIds.length > 0
      ? await db
          .collection<CaseDoc>("case_record")
          .find({ case_id: { $in: caseIds }, is_deleted: 0 })
          .sort({ date_opened: -1, case_id: -1 })
          .toArray()
      : [];

  const linkedCases: readonly RuleCaseSummary[] = cases.map((c) => ({
    caseId: String(c.case_id),
    status: c.status,
    dateOpened: c.date_opened,
    involvedPlayerCount: 0,
  }));

  return {
    ruleId: String(rule.rule_id),
    clauseNumber: rule.clause_no,
    category: rule.category,
    caseIds: linkedCases.map((c) => c.caseId),
    linkedCases,
  };
}

export async function mongoGetCasesWithoutEvidence(db: Db): Promise<readonly CaseWithoutEvidenceItem[]> {
  const [cases, evidences] = await Promise.all([
    db.collection<CaseDoc>("case_record").find({ is_deleted: 0 }).sort({ date_opened: 1, case_id: 1 }).toArray(),
    db.collection<EvidenceDoc>("evidence").find({ is_deleted: 0 }).toArray(),
  ]);
  const withEvidence = new Set(evidences.map((e) => e.case_id));

  return cases
    .filter((c) => UNRESOLVED_STATUSES.has(c.status) && !withEvidence.has(c.case_id))
    .map((c) => ({
      caseId: String(c.case_id),
      status: c.status,
      dateOpened: c.date_opened,
      involvementType: c.involvement_type ?? null,
      referralStatus: c.referral_status ?? null,
    }));
}

export async function mongoGetUnassignedInvolvements(db: Db): Promise<readonly UnassignedInvolvementItem[]> {
  const [cases, involves, investigates, players, people] = await Promise.all([
    db.collection<CaseDoc>("case_record").find({ is_deleted: 0 }).toArray(),
    db.collection<InvolvesInDoc>("involves_in").find({ is_deleted: 0 }).toArray(),
    db.collection<InvestigatesDoc>("investigates").find({ is_deleted: 0 }).toArray(),
    db.collection<PlayerDoc>("player").find({ is_deleted: 0 }).toArray(),
    db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
  ]);

  const caseMap = new Map(cases.filter((c) => UNRESOLVED_STATUSES.has(c.status)).map((c) => [c.case_id, c]));
  const assignedPairs = new Set(investigates.map((i) => `${i.case_id}:${i.person_id}`));
  const playerMap = new Map(players.map((pl) => [pl.person_id, pl]));
  const personMap = new Map(people.map((p) => [p.person_id, p]));

  return involves
    .map((inv) => {
      const c = caseMap.get(inv.case_id);
      const pl = playerMap.get(inv.person_id);
      const p = personMap.get(inv.person_id);
      if (!c || !pl || !p || assignedPairs.has(`${inv.case_id}:${inv.person_id}`)) return null;
      return {
        caseId: String(c.case_id),
        status: c.status,
        dateOpened: c.date_opened,
        playerId: String(p.person_id),
        player: `${p.first_name} ${p.last_name}`,
        playerRole: pl.player_role ?? null,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a.dateOpened.localeCompare(b.dateOpened) || Number(a.caseId) - Number(b.caseId) || a.player.localeCompare(b.player));
}

export async function mongoGetFrequentlyViolatedRules(
  db: Db,
  filters?: { minimumCases?: number; fromDate?: string; toDate?: string },
): Promise<readonly FrequentlyViolatedRuleItem[]> {
  const minCases = filters?.minimumCases ?? 2;
  const [rules, violates, cases] = await Promise.all([
    db.collection<RulebookDoc>("rulebook").find({ is_deleted: 0 }).toArray(),
    db.collection<ViolatesDoc>("violates").find({ is_deleted: 0 }).toArray(),
    db.collection<CaseDoc>("case_record").find({ is_deleted: 0 }).toArray(),
  ]);

  const validCaseIds = new Set(
    cases
      .filter((c) => {
        const day = c.date_opened.slice(0, 10);
        if (filters?.fromDate && day < filters.fromDate) return false;
        if (filters?.toDate && day > filters.toDate) return false;
        return true;
      })
      .map((c) => c.case_id),
  );

  const countByRule = new Map<number, number>();
  for (const v of violates) {
    if (!validCaseIds.has(v.case_id)) continue;
    countByRule.set(v.rule_id, (countByRule.get(v.rule_id) ?? 0) + 1);
  }

  return rules
    .map((r) => ({
      ruleId: String(r.rule_id),
      clauseNumber: r.clause_no,
      category: r.category,
      caseCount: countByRule.get(r.rule_id) ?? 0,
    }))
    .filter((r) => r.caseCount >= minCases)
    .sort((a, b) => b.caseCount - a.caseCount || a.category.localeCompare(b.category) || a.clauseNumber.localeCompare(b.clauseNumber));
}

export async function mongoGetInvestigatorWorkload(db: Db): Promise<readonly InvestigatorWorkloadItem[]> {
  const [accesses, admins, people, investigates, involves, players, cases] = await Promise.all([
    db.collection<IntegrityAccessDoc>("integrity_officer_access").find({ access_scope: "INVESTIGATOR", is_deleted: 0 }).toArray(),
    db.collection<AdminDoc>("admin").find({ is_deleted: 0 }).toArray(),
    db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
    db.collection<InvestigatesDoc>("investigates").find({ is_deleted: 0 }).toArray(),
    db.collection<InvolvesInDoc>("involves_in").find({ is_deleted: 0 }).toArray(),
    db.collection<PlayerDoc>("player").find({ is_deleted: 0 }).toArray(),
    db.collection<CaseDoc>("case_record").find({ is_deleted: 0 }).toArray(),
  ]);

  const adminMap = new Map(admins.map((a) => [a.person_id, a]));
  const personMap = new Map(people.map((p) => [p.person_id, p]));
  const playerSet = new Set(players.filter((pl) => personMap.has(pl.person_id)).map((pl) => pl.person_id));
  const involvesSet = new Set(involves.map((i) => `${i.case_id}:${i.person_id}`));
  const unresolvedCases = new Set(cases.filter((c) => UNRESOLVED_STATUSES.has(c.status)).map((c) => c.case_id));

  return accesses
    .map((acc) => {
      const a = adminMap.get(acc.admin_id);
      const p = personMap.get(acc.admin_id);
      if (!a || !p) return null;

      let activeAssignments = 0;
      const activeCases = new Set<number>();
      for (const inv of investigates) {
        if (
          inv.admin_id === acc.admin_id &&
          unresolvedCases.has(inv.case_id) &&
          playerSet.has(inv.person_id) &&
          involvesSet.has(`${inv.case_id}:${inv.person_id}`)
        ) {
          activeAssignments += 1;
          activeCases.add(inv.case_id);
        }
      }

      return {
        investigatorId: String(acc.admin_id),
        investigator: `${p.first_name} ${p.last_name}`,
        designation: a.designation ?? null,
        department: a.department ?? null,
        activeAssignments,
        activeCases: activeCases.size,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.activeAssignments - a.activeAssignments || a.investigator.localeCompare(b.investigator) || Number(a.investigatorId) - Number(b.investigatorId));
}

export async function mongoListAssignableInvestigators(db: Db): Promise<readonly AssignableInvestigator[]> {
  const workload = await mongoGetInvestigatorWorkload(db);
  return workload
    .map((w) => ({
      investigatorId: Number(w.investigatorId),
      investigatorName: w.investigator,
      designation: w.designation ?? "Integrity & Compliance Officer",
      department: w.department ?? "",
      activeAssignmentCount: w.activeAssignments,
    }))
    .sort((a, b) => a.investigatorName.localeCompare(b.investigatorName));
}

export async function mongoListIntegrityOfficers(db: Db): Promise<readonly IntegrityOfficerListItem[]> {
  const [admins, people, accounts, accesses, investigates, cases] = await Promise.all([
    db.collection<AdminDoc>("admin").find({ designation: "Integrity & Compliance Officer", is_deleted: 0 }).toArray(),
    db.collection<PersonDoc>("person").find({ is_deleted: 0 }).toArray(),
    db.collection<UserAccountDoc>("user_account").find({ is_deleted: 0 }).toArray(),
    db.collection<IntegrityAccessDoc>("integrity_officer_access").find({ is_deleted: 0 }).toArray(),
    db.collection<InvestigatesDoc>("investigates").find({ is_deleted: 0 }).toArray(),
    db.collection<CaseDoc>("case_record").find({ is_deleted: 0 }).toArray(),
  ]);

  const personMap = new Map(people.map((p) => [p.person_id, p]));
  const accountMap = new Map(accounts.map((u) => [u.person_id, u]));
  const accessMap = new Map(accesses.map((a) => [a.admin_id, a.access_scope]));
  const unresolvedCaseIds = new Set(cases.filter((c) => UNRESOLVED_STATUSES.has(c.status)).map((c) => c.case_id));

  return admins
    .map((a) => {
      const p = personMap.get(a.person_id);
      if (!p) return null;
      const activeAssignmentCount = investigates.filter(
        (i) => i.admin_id === a.person_id && unresolvedCaseIds.has(i.case_id),
      ).length;
      return {
        adminId: String(a.person_id),
        fullName: `${p.first_name} ${p.last_name}`,
        email: a.email,
        department: a.department,
        accessScope: accessMap.get(a.person_id) ?? null,
        accountStatus: accountMap.get(a.person_id)?.account_status ?? null,
        activeAssignmentCount,
        _first: p.first_name,
        _last: p.last_name,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => a._first.localeCompare(b._first) || a._last.localeCompare(b._last))
    .map((item) => ({
      adminId: item.adminId,
      fullName: item.fullName,
      email: item.email,
      department: item.department,
      accessScope: item.accessScope,
      accountStatus: item.accountStatus,
      activeAssignmentCount: item.activeAssignmentCount,
    }));
}

export async function mongoGetActiveIntegrityScope(db: Db, adminId: number): Promise<IntegrityScope | null> {
  const [access, admin] = await Promise.all([
    db.collection<IntegrityAccessDoc>("integrity_officer_access").findOne({ admin_id: adminId, is_deleted: 0 }),
    db.collection<AdminDoc>("admin").findOne({
      person_id: adminId,
      designation: "Integrity & Compliance Officer",
      is_deleted: 0,
    }),
  ]);
  if (!access || !admin) return null;
  return access.access_scope === "MANAGER" || access.access_scope === "INVESTIGATOR" ? access.access_scope : null;
}

export async function mongoHasActiveInvestigationAssignment(db: Db, adminId: number, caseId: number): Promise<boolean> {
  const [inv, involves, caseDoc] = await Promise.all([
    db.collection<InvestigatesDoc>("investigates").find({ admin_id: adminId, case_id: caseId, is_deleted: 0 }).toArray(),
    db.collection<InvolvesInDoc>("involves_in").find({ case_id: caseId, is_deleted: 0 }).toArray(),
    db.collection<CaseDoc>("case_record").findOne({ case_id: caseId, is_deleted: 0 }),
  ]);
  if (!caseDoc || inv.length === 0) return false;
  const invPlayers = new Set(involves.map((i) => i.person_id));
  return inv.some((i) => invPlayers.has(i.person_id));
}

export async function mongoHasActiveInvestigationAssignmentForPlayer(
  db: Db,
  adminId: number,
  caseId: number,
  playerId: number,
): Promise<boolean> {
  const [inv, involves, caseDoc] = await Promise.all([
    db.collection<InvestigatesDoc>("investigates").findOne({ admin_id: adminId, case_id: caseId, person_id: playerId, is_deleted: 0 }),
    db.collection<InvolvesInDoc>("involves_in").findOne({ case_id: caseId, person_id: playerId, is_deleted: 0 }),
    db.collection<CaseDoc>("case_record").findOne({ case_id: caseId, is_deleted: 0 }),
  ]);
  return Boolean(inv && involves && caseDoc);
}
