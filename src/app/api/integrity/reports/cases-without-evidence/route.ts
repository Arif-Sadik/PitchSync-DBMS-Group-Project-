import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireIntegrityManagerOrGuest } from "@/lib/auth/server";
import { mongoGetCasesWithoutEvidence } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import {
  getCasesWithoutEvidence,
} from "@/lib/db/queries/integrity/06-reports/reports";

export const runtime = "nodejs";

export async function GET() {
  const session = await requireIntegrityManagerOrGuest();

  if (!session) {
    return apiError(
      "Integrity Manager access is required.",
      403,
    );
  }

  if (session.role === "guest") {
    return NextResponse.json({ data: [] });
  }

  try {
    const cases = await readWithFailover({
      label: "integrity.reports.casesWithoutEvidence",
      oracle: getCasesWithoutEvidence,
      mongo: mongoGetCasesWithoutEvidence,
    });

    return NextResponse.json({ data: cases });
  } catch (error) {
    logServerError("cases without evidence report", error);
    return apiError(
      "Unable to load cases without evidence.",
    );
  }
}
