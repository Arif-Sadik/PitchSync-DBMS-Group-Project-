import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import {
  requireIntegrityInvestigator,
  requireIntegrityManagerOrGuest,
} from "@/lib/auth/server";
import {
  mongoFindCaseById,
  mongoHasActiveInvestigationAssignment,
} from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import {
  hasActiveInvestigationAssignment,
} from "@/lib/db/queries/integrity/07-access/integrity-access";
import { findCaseById } from "@/lib/db/queries/integrity/03-cases/case-details";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ caseId: string }> },
) {
  const { caseId } = await params;
  if (!/^\d+$/.test(caseId)) {
    return apiError("Invalid case reference.", 400);
  }

  const numericCaseId = Number(caseId);
  const managerSession = await requireIntegrityManagerOrGuest();
  const isManager = Boolean(managerSession);
  let isAuthorized = isManager;

  let investigatorPersonId: number | null = null;

  if (!isAuthorized) {
    const investigatorSession =
      await requireIntegrityInvestigator();

    if (investigatorSession) {
      const personId = Number(investigatorSession.personId);
      const assigned = await readWithFailover({
        label: `integrity.cases.checkAssign(${numericCaseId})`,
        oracle: (connection) =>
          hasActiveInvestigationAssignment(connection, personId, numericCaseId),
        mongo: (db) => mongoHasActiveInvestigationAssignment(db, personId, numericCaseId),
      });

      isAuthorized = assigned;
      investigatorPersonId = assigned ? personId : null;
    }
  }

  if (!isAuthorized) {
    return apiError(
      "You are not authorized to view this case.",
      403,
    );
  }

  if (managerSession?.role === "guest") {
    return apiError("Integrity case not found.", 404);
  }

  try {
    const record = await readWithFailover({
      label: `integrity.cases.find(${numericCaseId})`,
      oracle: (connection) => findCaseById(connection, numericCaseId),
      mongo: (db) => mongoFindCaseById(db, numericCaseId),
    });

    const data = !record
      ? null
      : investigatorPersonId === null
        ? record
        : {
            caseId: record.caseId,
            status: record.status,
            dateOpened: record.dateOpened,
            referralStatus: record.referralStatus,
            referredToAuthority: record.referredToAuthority,
            complaints: record.complaints,
            rules: record.rules,
            evidence: record.evidence,
            involvedPlayers: record.involvedPlayers.filter((assignment) =>
              assignment.investigatorIds.includes(String(investigatorPersonId)),
            ),
          };

    if (!data) {
      return apiError("Integrity case not found.", 404);
    }

    return NextResponse.json({ data });
  } catch (error) {
    logServerError("integrity case detail", error);
    return apiError("Unable to load this integrity case.");
  }
}
