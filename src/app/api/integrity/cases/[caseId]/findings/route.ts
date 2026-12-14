import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireIntegrityManagerOrGuest } from "@/lib/auth/server";
import { mongoListCaseFindings } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { listCaseFindings } from "@/lib/db/queries/integrity/04-findings/findings";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ caseId: string }> },
) {
  const session = await requireIntegrityManagerOrGuest();

  if (!session) {
    return apiError("Integrity Manager access is required.", 403);
  }

  const { caseId } = await params;

  if (!/^\d+$/.test(caseId)) {
    return apiError("Invalid case reference.", 400);
  }

  if (session.role === "guest") {
    return NextResponse.json({ data: [] });
  }

  try {
    const findings = await readWithFailover({
      label: `integrity.cases.findings(${caseId})`,
      oracle: (connection) => listCaseFindings(connection, Number(caseId)),
      mongo: (db) => mongoListCaseFindings(db, Number(caseId)),
    });

    return NextResponse.json({ data: findings });
  } catch (error) {
    logServerError("integrity manager case findings", error);
    return apiError("Unable to load the findings for this case.");
  }
}