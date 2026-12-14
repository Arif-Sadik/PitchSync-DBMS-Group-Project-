import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireAssignedInvestigator } from "@/lib/auth/integrity-access";
import { getServerSession } from "@/lib/auth/server";
import { requireAssignedInvestigatorWithFailover } from "@/lib/db/failover/integrity-repository";
import { mongoListInvestigatorFindings } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { listInvestigatorFindings } from "@/lib/db/queries/integrity/04-findings/findings";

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
      return apiError("You are not authorized to view findings for this case.", 403);
    }
    const adminId = Number(investigator.personId);

    const data = await readWithFailover({
      label: `integrity.myCases.findings(${numericCaseId})`,
      oracle: async (connection) => {
        const checked = await requireAssignedInvestigator(connection, session, numericCaseId);
        if (!checked) return null;
        return listInvestigatorFindings(connection, adminId, numericCaseId);
      },
      mongo: (db) => mongoListInvestigatorFindings(db, adminId, numericCaseId),
    });

    if (!data) {
      return apiError(
        "You are not authorized to view findings for this case.",
        403,
      );
    }

    return NextResponse.json({ data });
  } catch (error) {
    logServerError("investigator case findings", error);
    return apiError("Unable to load the findings for this case.");
  }
}