import type { AuthSession, IntegrityScope } from "@/features/auth/types";
import { requireIntegrityOfficer, type IntegrityOfficerSession } from "@/lib/auth/integrity-access";
import type { RegisterComplaintInput } from "@/lib/db/queries/integrity/02-complaints/register-complaint";
import type { EvidenceWriteInput } from "@/lib/db/queries/integrity/03-cases/case-evidence";
import type { AssignInvestigatorInput, OpenIntegrityCaseInput } from "@/lib/db/queries/integrity/03-cases/case-writes";
import type { ReviewFindingInput, UpsertFindingInput } from "@/lib/db/queries/integrity/04-findings/findings";

import {
  mongoFindComplaintById,
  mongoGetActiveIntegrityScope,
  mongoHasActiveInvestigationAssignment,
  mongoHasActiveInvestigationAssignmentForPlayer,
  mongoListAssignableInvestigators,
} from "./mongo-integrity-readers";
import { readWithFailover, writeWithFailover } from "./route-helper";
import type { WriteOp } from "./types";

class OracleProcedureError extends Error {
  constructor(
    message: string,
    readonly errorNum: number,
  ) {
    super(message);
    this.name = "OracleProcedureError";
  }
}

export async function requireAssignedInvestigatorWithFailover(
  session: AuthSession | null,
  caseId: number,
): Promise<IntegrityOfficerSession | null> {
  const officer = requireIntegrityOfficer(session);
  if (!officer) return null;
  const adminId = Number(officer.personId);
  if (!Number.isInteger(adminId) || !Number.isInteger(caseId)) return null;

  return readWithFailover({
    label: `auth.investigatorCase(${adminId},${caseId})`,
    oracle: async (c) => {
      const { getActiveIntegrityScope, hasActiveInvestigationAssignment } = await import(
        "@/lib/db/queries/integrity/07-access/integrity-access"
      );
      const scope = await getActiveIntegrityScope(c, adminId);
      if (scope !== "INVESTIGATOR") return null;
      const assigned = await hasActiveInvestigationAssignment(c, adminId, caseId);
      return assigned ? { ...officer, integrityScope: "INVESTIGATOR" as const } : null;
    },
    mongo: async (db) => {
      const scope = await mongoGetActiveIntegrityScope(db, adminId);
      if (scope !== "INVESTIGATOR") return null;
      const assigned = await mongoHasActiveInvestigationAssignment(db, adminId, caseId);
      return assigned ? { ...officer, integrityScope: "INVESTIGATOR" as const } : null;
    },
  });
}

export async function requireAssignedInvestigatorForPlayerWithFailover(
  session: AuthSession | null,
  caseId: number,
  playerId: number,
): Promise<IntegrityOfficerSession | null> {
  const officer = requireIntegrityOfficer(session);
  if (!officer) return null;
  const adminId = Number(officer.personId);
  if (!Number.isInteger(adminId) || !Number.isInteger(caseId) || !Number.isInteger(playerId)) return null;

  return readWithFailover({
    label: `auth.investigatorPlayer(${adminId},${caseId},${playerId})`,
    oracle: async (c) => {
      const { getActiveIntegrityScope, hasActiveInvestigationAssignmentForPlayer } = await import(
        "@/lib/db/queries/integrity/07-access/integrity-access"
      );
      const scope = await getActiveIntegrityScope(c, adminId);
      if (scope !== "INVESTIGATOR") return null;
      const assigned = await hasActiveInvestigationAssignmentForPlayer(c, adminId, caseId, playerId);
      return assigned ? { ...officer, integrityScope: "INVESTIGATOR" as const } : null;
    },
    mongo: async (db) => {
      const scope = await mongoGetActiveIntegrityScope(db, adminId);
      if (scope !== "INVESTIGATOR") return null;
      const assigned = await mongoHasActiveInvestigationAssignmentForPlayer(db, adminId, caseId, playerId);
      return assigned ? { ...officer, integrityScope: "INVESTIGATOR" as const } : null;
    },
  });
}

export async function registerComplaintWithFailover(input: RegisterComplaintInput): Promise<number> {
  return writeWithFailover({
    label: "integrity.registerComplaint",
    oracleDirect: async (c) => {
      const { registerComplaint } = await import("@/lib/db/queries/integrity/02-complaints/register-complaint");
      return registerComplaint(c, input);
    },
    buildOps: async ({ ids }) => {
      const complaintId = await ids.nextTableId("complaint");
      const ops: WriteOp[] = [
        {
          kind: "upsert",
          table: "complaint",
          key: { complaint_id: complaintId },
          data: {
            source_type: input.sourceType,
            date_received: input.dateReceived,
            description: input.description,
            misconduct_type: input.misconductType,
            is_deleted: 0,
          },
        },
      ];
      return { ops, result: complaintId };
    },
  });
}

export async function openIntegrityCaseWithFailover(input: OpenIntegrityCaseInput): Promise<number> {
  return writeWithFailover({
    label: "integrity.openCase",
    oracleDirect: async (c) => {
      const { openIntegrityCase } = await import("@/lib/db/queries/integrity/03-cases/case-writes");
      return openIntegrityCase(c, input);
    },
    buildOps: async ({ ids, readActive }) => {
      if (input.complaintId !== null) {
        const complaintExists = await readActive(
          `integrity.checkComplaint(${input.complaintId})`,
          async (c) => {
            const { findComplaintById } = await import("@/lib/db/queries/integrity/02-complaints/complaints");
            return Boolean(await findComplaintById(c, input.complaintId!));
          },
          async (db) => Boolean(await mongoFindComplaintById(db, input.complaintId!)),
        );
        if (!complaintExists) {
          throw new OracleProcedureError("ORA-20010: Selected complaint does not exist.", 20010);
        }
      }

      if (input.investigatorId !== null) {
        const assignable = await readActive(
          `integrity.checkInvestigator(${input.investigatorId})`,
          async (c) => {
            const { findAssignableInvestigator } = await import(
              "@/lib/db/queries/integrity/07-access/integrity-access"
            );
            return Boolean(await findAssignableInvestigator(c, input.investigatorId!));
          },
          async (db) => {
            const list = await mongoListAssignableInvestigators(db);
            return list.some((i) => i.investigatorId === input.investigatorId);
          },
        );
        if (!assignable) {
          throw new OracleProcedureError("ORA-20002: Officer is not an assignable investigator.", 20002);
        }
      }

      const caseId = await ids.nextTableId("case_record");
      const ops: WriteOp[] = [
        {
          kind: "upsert",
          table: "case_record",
          key: { case_id: caseId },
          data: {
            status: input.investigatorId !== null ? "UNDER_INVESTIGATION" : "OPEN",
            involvement_type: input.involvementType,
            referral_status: "NOT_REFERRED",
            referred_to_authority: null,
            is_deleted: 0,
          },
        },
        {
          kind: "upsert",
          table: "involves_in",
          key: { person_id: input.playerId, case_id: caseId },
          data: { is_deleted: 0 },
        },
      ];

      if (input.complaintId !== null) {
        ops.push({
          kind: "upsert",
          table: "source_of",
          key: { case_id: caseId, complaint_id: input.complaintId },
          data: { is_deleted: 0 },
        });
      }

      if (input.investigatorId !== null) {
        ops.push({
          kind: "upsert",
          table: "investigates",
          key: { person_id: input.playerId, case_id: caseId },
          data: { admin_id: input.investigatorId, is_deleted: 0 },
        });
      }

      return { ops, result: caseId };
    },
  });
}

export async function assignInvestigatorWithFailover(input: AssignInvestigatorInput): Promise<void> {
  await writeWithFailover({
    label: `integrity.assignInvestigator(${input.caseId},${input.playerId})`,
    oracleDirect: async (c) => {
      const { assignInvestigator } = await import("@/lib/db/queries/integrity/03-cases/case-writes");
      await assignInvestigator(c, input);
    },
    buildOps: async ({ readActive }) => {
      const check = await readActive(
        `integrity.checkAssign(${input.caseId},${input.playerId},${input.investigatorId})`,
        async (c) => {
          const { findCaseById } = await import("@/lib/db/queries/integrity/03-cases/case-details");
          const { findAssignableInvestigator } = await import(
            "@/lib/db/queries/integrity/07-access/integrity-access"
          );
          const [caseDetail, investigator] = await Promise.all([
            findCaseById(c, input.caseId),
            findAssignableInvestigator(c, input.investigatorId),
          ]);
          return { caseDetail, hasInvestigator: Boolean(investigator) };
        },
        async (db) => {
          const { mongoFindCaseById } = await import("./mongo-integrity-readers");
          const [caseDetail, investigators] = await Promise.all([
            mongoFindCaseById(db, input.caseId),
            mongoListAssignableInvestigators(db),
          ]);
          return {
            caseDetail,
            hasInvestigator: investigators.some((i) => i.investigatorId === input.investigatorId),
          };
        },
      );

      if (
        !check.caseDetail ||
        check.caseDetail.status === "CLOSED" ||
        !check.caseDetail.involvedPlayers.some((p) => Number(p.player.personId) === input.playerId)
      ) {
        throw new OracleProcedureError("ORA-20001: Involvement is unavailable for assignment.", 20001);
      }

      if (!check.hasInvestigator) {
        throw new OracleProcedureError("ORA-20002: Officer is not an assignable investigator.", 20002);
      }

      const ops: WriteOp[] = [
        {
          kind: "upsert",
          table: "investigates",
          key: { person_id: input.playerId, case_id: input.caseId },
          data: { admin_id: input.investigatorId, is_deleted: 0 },
        },
      ];

      if (check.caseDetail.status === "OPEN") {
        ops.push({
          kind: "patch",
          table: "case_record",
          key: { case_id: input.caseId },
          data: { status: "UNDER_INVESTIGATION" },
        });
      }

      return { ops, result: undefined };
    },
  });
}

export async function transitionCaseStatusWithFailover(caseId: number, action: "close" | "reopen"): Promise<void> {
  await writeWithFailover({
    label: `integrity.${action}Case(${caseId})`,
    oracleDirect: async (c) => {
      const { transitionCaseStatus } = await import("@/lib/db/queries/integrity/03-cases/case-lifecycle");
      await transitionCaseStatus(c, caseId, action);
    },
    buildOps: async () => ({
      ops: [
        {
          kind: "patchWhere",
          table: "case_record",
          where: { case_id: caseId },
          data: { status: action === "close" ? "CLOSED" : "UNDER_INVESTIGATION" },
        },
      ],
      result: undefined,
    }),
  });
}

export async function referCaseWithFailover(caseId: number, authority: string): Promise<void> {
  await writeWithFailover({
    label: `integrity.referCase(${caseId})`,
    oracleDirect: async (c) => {
      const { referCase } = await import("@/lib/db/queries/integrity/03-cases/case-lifecycle");
      await referCase(c, caseId, authority);
    },
    buildOps: async () => ({
      ops: [
        {
          kind: "patchWhere",
          table: "case_record",
          where: { case_id: caseId },
          data: { referral_status: "REFERRED", referred_to_authority: authority },
        },
      ],
      result: undefined,
    }),
  });
}

export async function addPlayerToCaseWithFailover(caseId: number, playerId: number): Promise<void> {
  await writeWithFailover({
    label: `integrity.addCasePlayer(${caseId},${playerId})`,
    oracleDirect: async (c) => {
      const { addPlayerToCase } = await import("@/lib/db/queries/integrity/03-cases/case-players");
      await addPlayerToCase(c, caseId, playerId);
    },
    buildOps: async () => ({
      ops: [
        {
          kind: "upsert",
          table: "involves_in",
          key: { person_id: playerId, case_id: caseId },
          data: { is_deleted: 0 },
        },
      ],
      result: undefined,
    }),
  });
}

export async function removePlayerFromCaseWithFailover(caseId: number, playerId: number): Promise<void> {
  await writeWithFailover({
    label: `integrity.removeCasePlayer(${caseId},${playerId})`,
    oracleDirect: async (c) => {
      const { removePlayerFromCase } = await import("@/lib/db/queries/integrity/03-cases/case-players");
      await removePlayerFromCase(c, caseId, playerId);
    },
    buildOps: async () => ({
      ops: [
        {
          kind: "patchWhere",
          table: "investigates",
          where: { case_id: caseId, person_id: playerId },
          data: { is_deleted: 1 },
        },
        {
          kind: "patchWhere",
          table: "involves_in",
          where: { case_id: caseId, person_id: playerId },
          data: { is_deleted: 1 },
        },
      ],
      result: undefined,
    }),
  });
}

export async function linkRuleToCaseWithFailover(caseId: number, ruleId: number): Promise<void> {
  await writeWithFailover({
    label: `integrity.linkRule(${caseId},${ruleId})`,
    oracleDirect: async (c) => {
      const { linkRuleToCase } = await import("@/lib/db/queries/integrity/03-cases/case-rules");
      await linkRuleToCase(c, caseId, ruleId);
    },
    buildOps: async () => ({
      ops: [
        {
          kind: "upsert",
          table: "violates",
          key: { case_id: caseId, rule_id: ruleId },
          data: { is_deleted: 0 },
        },
      ],
      result: undefined,
    }),
  });
}

export async function unlinkRuleFromCaseWithFailover(caseId: number, ruleId: number): Promise<void> {
  await writeWithFailover({
    label: `integrity.unlinkRule(${caseId},${ruleId})`,
    oracleDirect: async (c) => {
      const { unlinkRuleFromCase } = await import("@/lib/db/queries/integrity/03-cases/case-rules");
      await unlinkRuleFromCase(c, caseId, ruleId);
    },
    buildOps: async () => ({
      ops: [
        {
          kind: "patchWhere",
          table: "violates",
          where: { case_id: caseId, rule_id: ruleId },
          data: { is_deleted: 1 },
        },
      ],
      result: undefined,
    }),
  });
}

export async function addEvidenceWithFailover(caseId: number, input: EvidenceWriteInput): Promise<number> {
  return writeWithFailover({
    label: `integrity.addEvidence(${caseId})`,
    oracleDirect: async (c) => {
      const { addEvidence } = await import("@/lib/db/queries/integrity/03-cases/case-evidence");
      return addEvidence(c, caseId, input);
    },
    buildOps: async ({ readActive }) => {
      const maxEvidenceNo = await readActive(
        `integrity.maxEvidence(${caseId})`,
        async (c) => {
          const { queryRows } = await import("@/lib/db/oracle");
          const rows = await queryRows<{ MAX_NO: number | null }>(
            c,
            "SELECT MAX(evidence_no) AS MAX_NO FROM evidence WHERE case_id = :caseId",
            { caseId },
          );
          return Number(rows[0]?.MAX_NO ?? 0);
        },
        async (db) => {
          const doc = await db
            .collection<{ evidence_no: number }>("evidence")
            .find({ case_id: caseId }, { projection: { evidence_no: 1 } })
            .sort({ evidence_no: -1 })
            .limit(1)
            .next();
          return doc?.evidence_no ?? 0;
        },
      );

      const nextNo = maxEvidenceNo + 1;
      const ops: WriteOp[] = [
        {
          kind: "upsert",
          table: "evidence",
          key: { case_id: caseId, evidence_no: nextNo },
          data: {
            description: input.description,
            collected_date: input.collectedDate,
            is_deleted: 0,
          },
        },
      ];
      return { ops, result: nextNo };
    },
  });
}

export async function updateEvidenceWithFailover(
  caseId: number,
  evidenceNo: number,
  input: EvidenceWriteInput,
): Promise<void> {
  await writeWithFailover({
    label: `integrity.updateEvidence(${caseId},${evidenceNo})`,
    oracleDirect: async (c) => {
      const { updateEvidence } = await import("@/lib/db/queries/integrity/03-cases/case-evidence");
      await updateEvidence(c, caseId, evidenceNo, input);
    },
    buildOps: async () => ({
      ops: [
        {
          kind: "patchWhere",
          table: "evidence",
          where: { case_id: caseId, evidence_no: evidenceNo },
          data: { description: input.description, collected_date: input.collectedDate },
        },
      ],
      result: undefined,
    }),
  });
}

export async function removeEvidenceWithFailover(caseId: number, evidenceNo: number): Promise<void> {
  await writeWithFailover({
    label: `integrity.removeEvidence(${caseId},${evidenceNo})`,
    oracleDirect: async (c) => {
      const { removeEvidence } = await import("@/lib/db/queries/integrity/03-cases/case-evidence");
      await removeEvidence(c, caseId, evidenceNo);
    },
    buildOps: async () => ({
      ops: [
        {
          kind: "patchWhere",
          table: "evidence",
          where: { case_id: caseId, evidence_no: evidenceNo },
          data: { is_deleted: 1 },
        },
      ],
      result: undefined,
    }),
  });
}

export async function upsertFindingWithFailover(input: UpsertFindingInput): Promise<void> {
  await writeWithFailover({
    label: `integrity.upsertFinding(${input.caseId},${input.playerId})`,
    oracleDirect: async (c) => {
      const { upsertInvestigationFinding } = await import("@/lib/db/queries/integrity/04-findings/findings");
      await upsertInvestigationFinding(c, input);
    },
    buildOps: async () => ({
      ops: [
        {
          kind: "upsert",
          table: "investigation_finding",
          key: { person_id: input.playerId, case_id: input.caseId },
          data: {
            conclusion: input.conclusion,
            finding_description: input.description,
            recommendation: input.recommendation,
            submitted_at: new Date().toISOString(),
            review_status: "PENDING",
            reviewed_by_admin_id: null,
            reviewed_at: null,
            manager_comment: null,
            is_deleted: 0,
          },
          insertDefaults: {
            submitted_by_admin_id: input.adminId,
          },
        },
      ],
      result: undefined,
    }),
  });
}

export async function reviewFindingWithFailover(
  input: ReviewFindingInput,
  caseFollowUp?: { action: "refer"; authority: string } | { action: "close" },
): Promise<boolean> {
  return writeWithFailover({
    label: `integrity.reviewFinding(${input.caseId},${input.playerId})`,
    oracleDirect: async (c) => {
      const { reviewInvestigationFinding } = await import("@/lib/db/queries/integrity/04-findings/findings");
      const { referCase, transitionCaseStatus } = await import(
        "@/lib/db/queries/integrity/03-cases/case-lifecycle"
      );
      const updated = await reviewInvestigationFinding(c, input);
      if (!updated) return false;
      if (caseFollowUp?.action === "refer") await referCase(c, input.caseId, caseFollowUp.authority);
      else if (caseFollowUp?.action === "close") await transitionCaseStatus(c, input.caseId, "close");
      return true;
    },
    buildOps: async ({ readActive }) => {
      const exists = await readActive(
        `integrity.checkFinding(${input.caseId},${input.playerId})`,
        async (c) => {
          const { listCaseFindings } = await import("@/lib/db/queries/integrity/04-findings/findings");
          const rows = await listCaseFindings(c, input.caseId);
          return rows.some((f) => Number(f.playerId) === input.playerId);
        },
        async (db) => {
          const row = await db.collection("investigation_finding").findOne({
            case_id: input.caseId,
            person_id: input.playerId,
            is_deleted: 0,
          });
          return Boolean(row);
        },
      );

      if (!exists) return { ops: null, result: false };

      const ops: WriteOp[] = [
        {
          kind: "patch",
          table: "investigation_finding",
          key: { person_id: input.playerId, case_id: input.caseId },
          data: {
            review_status: input.reviewStatus,
            reviewed_by_admin_id: input.reviewerId,
            reviewed_at: new Date().toISOString(),
            manager_comment: input.managerComment,
          },
        },
      ];

      if (caseFollowUp?.action === "refer") {
        ops.push({
          kind: "patchWhere",
          table: "case_record",
          where: { case_id: input.caseId },
          data: { referral_status: "REFERRED", referred_to_authority: caseFollowUp.authority },
        });
      } else if (caseFollowUp?.action === "close") {
        ops.push({
          kind: "patchWhere",
          table: "case_record",
          where: { case_id: input.caseId },
          data: { status: "CLOSED" },
        });
      }

      return { ops, result: true };
    },
  });
}

export async function setIntegrityOfficerScopeWithFailover(params: {
  adminId: number;
  scope: IntegrityScope;
  assignedByAdminId: number;
  replacementInvestigatorId?: number;
}): Promise<{ reassignedCount: number }> {
  return writeWithFailover({
    label: `superAdmin.setScope(${params.adminId},${params.scope})`,
    oracleDirect: async (c) => {
      const {
        findAssignableInvestigator,
        getActiveInvestigationCount,
        getActiveIntegrityScope,
        reassignInvestigatorAssignments,
        setIntegrityOfficerScope,
      } = await import("@/lib/db/queries/integrity/07-access/integrity-access");

      const currentScope = await getActiveIntegrityScope(c, params.adminId);
      if (currentScope === params.scope) return { reassignedCount: 0 };

      let reassignedCount = 0;
      if (currentScope === "INVESTIGATOR" && params.scope === "MANAGER") {
        const activeCount = await getActiveInvestigationCount(c, params.adminId);
        if (activeCount > 0) {
          if (!params.replacementInvestigatorId) {
            throw new Error(`Reassign ${activeCount} active assignment(s) before changing this officer to Manager.`);
          }
          if (params.replacementInvestigatorId === params.adminId) {
            throw new Error("Replacement investigator must be a different officer.");
          }
          const replacement = await findAssignableInvestigator(c, params.replacementInvestigatorId);
          if (!replacement) {
            throw new Error("Selected replacement officer must be an active Investigator.");
          }
          reassignedCount = await reassignInvestigatorAssignments(c, params.adminId, params.replacementInvestigatorId);
        }
      }

      await setIntegrityOfficerScope(c, params.adminId, params.scope, params.assignedByAdminId);
      return { reassignedCount };
    },
    buildOps: async ({ readActive }) => {
      const state = await readActive(
        `superAdmin.inspectScope(${params.adminId})`,
        async (c) => {
          const { findAssignableInvestigator, getActiveIntegrityScope, queryRows } = await import(
            "@/lib/db/queries/integrity/07-access/integrity-access"
          ).then(async (mod) => ({ ...mod, queryRows: (await import("@/lib/db/oracle")).queryRows }));
          const currentScope = await getActiveIntegrityScope(c, params.adminId);
          const eligibleRows = await queryRows<{ CNT: number }>(
            c,
            `SELECT COUNT(*) AS CNT FROM admin WHERE person_id = :adminId AND designation = 'Integrity & Compliance Officer' AND is_deleted = 0`,
            { adminId: params.adminId },
          );
          const activePairs = await queryRows<{ PERSON_ID: number; CASE_ID: number; STATUS: string }>(
            c,
            `SELECT i.person_id, i.case_id, c.status FROM investigates i JOIN case_record c ON c.case_id = i.case_id AND c.is_deleted = 0 WHERE i.admin_id = :adminId AND i.is_deleted = 0 AND c.status <> 'CLOSED'`,
            { adminId: params.adminId },
          );
          const replacementOk = params.replacementInvestigatorId
            ? Boolean(await findAssignableInvestigator(c, params.replacementInvestigatorId))
            : false;
          return {
            eligible: Number(eligibleRows[0]?.CNT ?? 0) === 1,
            currentScope,
            activePairs: activePairs.map((r) => ({ personId: r.PERSON_ID, caseId: r.CASE_ID, status: r.STATUS })),
            replacementOk,
          };
        },
        async (db) => {
          const [adminDoc, currentScope, invRows, caseRows, assignables] = await Promise.all([
            db.collection("admin").findOne({
              person_id: params.adminId,
              designation: "Integrity & Compliance Officer",
              is_deleted: 0,
            }),
            mongoGetActiveIntegrityScope(db, params.adminId),
            db.collection<{ person_id: number; case_id: number }>("investigates").find({ admin_id: params.adminId, is_deleted: 0 }).toArray(),
            db.collection<{ case_id: number; status: string }>("case_record").find({ is_deleted: 0 }).toArray(),
            mongoListAssignableInvestigators(db),
          ]);
          const caseMap = new Map(caseRows.map((c) => [c.case_id, c.status]));
          const activePairs = invRows
            .filter((r) => {
              const st = caseMap.get(r.case_id);
              return st !== undefined && st !== "CLOSED";
            })
            .map((r) => ({ personId: r.person_id, caseId: r.case_id, status: caseMap.get(r.case_id)! }));
          return {
            eligible: Boolean(adminDoc),
            currentScope,
            activePairs,
            replacementOk: params.replacementInvestigatorId
              ? assignables.some((a) => a.investigatorId === params.replacementInvestigatorId)
              : false,
          };
        },
      );

      if (!state.eligible) {
        throw new Error("Selected admin is not an active Integrity & Compliance Officer.");
      }

      if (state.currentScope === params.scope) {
        return { ops: null, result: { reassignedCount: 0 } };
      }

      const ops: WriteOp[] = [];
      let reassignedCount = 0;

      if (state.currentScope === "INVESTIGATOR" && params.scope === "MANAGER") {
        const unresolvedCount = state.activePairs.filter((p) => ["OPEN", "UNDER_INVESTIGATION", "REFERRED"].includes(p.status)).length;
        if (unresolvedCount > 0) {
          if (!params.replacementInvestigatorId) {
            throw new Error(
              `Reassign ${unresolvedCount} active assignment(s) before changing this officer to Manager.`,
            );
          }
          if (params.replacementInvestigatorId === params.adminId) {
            throw new Error("Replacement investigator must be a different officer.");
          }
          if (!state.replacementOk) {
            throw new Error("Selected replacement officer must be an active Investigator.");
          }
          const updatedCases = new Set<number>();
          for (const pair of state.activePairs) {
            ops.push({
              kind: "upsert",
              table: "investigates",
              key: { person_id: pair.personId, case_id: pair.caseId },
              data: { admin_id: params.replacementInvestigatorId, is_deleted: 0 },
            });
            if (pair.status === "OPEN" && !updatedCases.has(pair.caseId)) {
              updatedCases.add(pair.caseId);
              ops.push({
                kind: "patch",
                table: "case_record",
                key: { case_id: pair.caseId },
                data: { status: "UNDER_INVESTIGATION" },
              });
            }
            reassignedCount += 1;
          }
        }
      }

      ops.push({
        kind: "upsert",
        table: "integrity_officer_access",
        key: { admin_id: params.adminId },
        data: {
          access_scope: params.scope,
          assigned_by_admin_id: params.assignedByAdminId,
          assigned_at: new Date().toISOString(),
          is_deleted: 0,
        },
      });

      return { ops, result: { reassignedCount } };
    },
  });
}
