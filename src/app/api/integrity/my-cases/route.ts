import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireIntegrityInvestigator } from "@/lib/auth/server";
import { mongoGetMyAssignedCases } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import {
  getMyAssignedCases,
} from "@/lib/db/queries/integrity/03-cases/assigned-cases";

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
    const cases = await readWithFailover({
      label: `integrity.myCases(${adminId})`,
      oracle: (connection) => getMyAssignedCases(connection, adminId),
      mongo: (db) => mongoGetMyAssignedCases(db, adminId),
    });

    return NextResponse.json({ data: cases });
  } catch (error) {
    logServerError("my assigned cases", error);
    return apiError(
      "Unable to load assigned cases.",
    );
  }
}
