import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireIntegrityManagerOrGuest } from "@/lib/auth/server";
import { mongoGetInvestigatorWorkload } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import {
  getInvestigatorWorkload,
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
    const workload = await readWithFailover({
      label: "integrity.reports.investigatorWorkload",
      oracle: getInvestigatorWorkload,
      mongo: mongoGetInvestigatorWorkload,
    });

    return NextResponse.json({ data: workload });
  } catch (error) {
    logServerError("investigator workload report", error);
    return apiError(
      "Unable to load investigator workload.",
    );
  }
}
