import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireIntegrityInvestigator } from "@/lib/auth/server";
import { mongoListFindingsNeedingRevision } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { listFindingsNeedingRevision } from "@/lib/db/queries/integrity/01-dashboard/investigator-metrics";

export const runtime = "nodejs";

export async function GET() {
  const session = await requireIntegrityInvestigator();

  if (!session) {
    return apiError(
      "Investigator access is required.",
      403,
    );
  }

  try {
    const adminId = Number(session.personId);
    const findings = await readWithFailover({
      label: `integrity.investigatorNeedsRevision(${adminId})`,
      oracle: (connection) => listFindingsNeedingRevision(connection, adminId),
      mongo: (db) => mongoListFindingsNeedingRevision(db, adminId),
    });

    return NextResponse.json({ data: findings });
  } catch (error) {
    logServerError("needs revision findings", error);
    return apiError(
      "Unable to load findings needing revision.",
    );
  }
}