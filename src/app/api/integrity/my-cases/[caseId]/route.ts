import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireAssignedInvestigator } from "@/lib/auth/integrity-access";
import { getServerSession } from "@/lib/auth/server";
import { requireAssignedInvestigatorWithFailover } from "@/lib/db/failover/integrity-repository";
import { mongoGetAssignedCaseForInvestigator } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { getAssignedCaseForInvestigator } from "@/lib/db/queries/integrity/03-cases/investigator-cases";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ caseId: string }> },
) {
  const { caseId } = await params;
  if (!/^\d+$/.test(caseId)) {
    return apiError("Invalid case reference.", 400);
  }

  const session = await getServerSession();
  const numericCaseId = Number(caseId);

  try {
    const investigator = await requireAssignedInvestigatorWithFailover(session, numericCaseId);
    if (!investigator) {
      return apiError("You are not authorized to view this case.", 403);
    }
    const adminId = Number(investigator.personId);

    const data = await readWithFailover({
      label: `integrity.myCases.find(${numericCaseId})`,
      oracle: async (connection) => {
        const checked = await requireAssignedInvestigator(connection, session, numericCaseId);
        if (!checked) return null;
        return getAssignedCaseForInvestigator(connection, adminId, numericCaseId);
      },
      mongo: (db) => mongoGetAssignedCaseForInvestigator(db, adminId, numericCaseId),
    });

    if (!data) {
      return apiError(
        "You are not authorized to view this case.",
        403,
      );
    }

    return NextResponse.json({ data });
  } catch (error) {
    logServerError("investigator case detail", error);
    return apiError("Unable to load this integrity case.");
  }
}