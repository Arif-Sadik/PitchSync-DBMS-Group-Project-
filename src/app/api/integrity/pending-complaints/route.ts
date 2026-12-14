import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireIntegrityManager } from "@/lib/auth/server";
import { mongoGetPendingComplaints } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import {
  getPendingComplaints,
} from "@/lib/db/queries/integrity/02-complaints/pending-complaints";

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
    const complaints = await readWithFailover({
      label: "integrity.pendingComplaints",
      oracle: getPendingComplaints,
      mongo: mongoGetPendingComplaints,
    });

    return NextResponse.json({ data: complaints });
  } catch (error) {
    logServerError("pending complaints", error);
    return apiError(
      "Unable to load pending complaints.",
    );
  }
}
