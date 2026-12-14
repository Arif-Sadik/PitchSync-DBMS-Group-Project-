import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireIntegrityManagerOrGuest } from "@/lib/auth/server";
import { mongoFindComplaintById } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { findComplaintById } from "@/lib/db/queries/integrity/02-complaints/complaints";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ complaintId: string }> },
) {
  const { complaintId } = await params;
  if (!/^\d+$/.test(complaintId)) {
    return apiError("Invalid complaint reference.", 400);
  }

  const session = await requireIntegrityManagerOrGuest();

  if (!session) {
    return apiError(
      "Integrity Manager access is required.",
      403,
    );
  }

  if (session.role === "guest") {
    return apiError("Complaint record not found.", 404);
  }

  try {
    const data = await readWithFailover({
      label: `integrity.complaints.find(${complaintId})`,
      oracle: (connection) => findComplaintById(connection, Number(complaintId)),
      mongo: (db) => mongoFindComplaintById(db, Number(complaintId)),
    });

    if (!data) {
      return apiError("Complaint record not found.", 404);
    }

    return NextResponse.json({ data });
  } catch (error) {
    logServerError("complaint detail", error);
    return apiError("Unable to load this complaint record.");
  }
}
