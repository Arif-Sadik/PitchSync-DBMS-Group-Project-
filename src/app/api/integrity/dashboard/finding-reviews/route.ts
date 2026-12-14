import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireIntegrityManager } from "@/lib/auth/server";
import { mongoListPendingFindingReviews } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { listPendingFindingReviews } from "@/lib/db/queries/integrity/04-findings/findings";

export const runtime = "nodejs";

export async function GET() {
  const session = await requireIntegrityManager();

  if (!session) {
    return apiError(
      "Integrity Manager access is required.",
      403,
    );
  }

  try {
    const findings = await readWithFailover({
      label: "integrity.findingReviews",
      oracle: listPendingFindingReviews,
      mongo: mongoListPendingFindingReviews,
    });

    return NextResponse.json({ data: findings });
  } catch (error) {
    logServerError("pending finding reviews", error);
    return apiError(
      "Unable to load pending finding reviews.",
    );
  }
}