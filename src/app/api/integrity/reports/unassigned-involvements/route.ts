import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireIntegrityManagerOrGuest } from "@/lib/auth/server";
import { mongoGetUnassignedInvolvements } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import {
  getUnassignedInvolvements,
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
    const involvements = await readWithFailover({
      label: "integrity.reports.unassignedInvolvements",
      oracle: getUnassignedInvolvements,
      mongo: mongoGetUnassignedInvolvements,
    });

    return NextResponse.json({ data: involvements });
  } catch (error) {
    logServerError(
      "unassigned involvements report",
      error,
    );
    return apiError(
      "Unable to load unassigned involvements.",
    );
  }
}
