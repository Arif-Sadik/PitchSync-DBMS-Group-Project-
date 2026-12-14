import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireIntegrityInvestigator } from "@/lib/auth/server";
import { mongoGetInvestigatorDashboardMetrics } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { getInvestigatorDashboardMetrics } from "@/lib/db/queries/integrity/01-dashboard/investigator-metrics";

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
    const metrics = await readWithFailover({
      label: `integrity.investigatorDashboard(${adminId})`,
      oracle: (connection) => getInvestigatorDashboardMetrics(connection, adminId),
      mongo: (db) => mongoGetInvestigatorDashboardMetrics(db, adminId),
    });

    return NextResponse.json({ data: metrics });
  } catch (error) {
    logServerError("investigator dashboard metrics", error);
    return apiError(
      "Unable to load dashboard metrics.",
    );
  }
}