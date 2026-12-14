import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, logServerError } from "@/lib/api/responses";
import { getServerSession } from "@/lib/auth/server";
import {
  addEvidenceWithFailover,
  requireAssignedInvestigatorWithFailover,
} from "@/lib/db/failover/integrity-repository";

export const runtime = "nodejs";

const evidenceSchema = z.object({
  description: z.string().trim().min(1).max(2000),
  collectedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export async function POST(
  _request: Request,
  { params }: { params: Promise<{ caseId: string }> },
) {
  const session = await getServerSession();
  const { caseId } = await params;

  if (!/^\d+$/.test(caseId)) {
    return apiError("Invalid case reference.", 400);
  }

  const parsed = evidenceSchema.safeParse(
    await _request.json().catch(() => null),
  );

  if (!parsed.success) {
    return apiError("Provide a description and a collected date.", 400);
  }

  try {
    const numericCaseId = Number(caseId);
    const officer = await requireAssignedInvestigatorWithFailover(session, numericCaseId);
    if (!officer) {
      return apiError("You are not authorized to modify this case.", 403);
    }

    const evidenceNumber = await addEvidenceWithFailover(numericCaseId, {
      description: parsed.data.description,
      collectedDate: parsed.data.collectedDate,
    });

    return NextResponse.json(
      { data: { evidenceNumber: String(evidenceNumber) } },
      { status: 201 },
    );
  } catch (error) {
    logServerError("integrity add case evidence", error);
    return apiError("Unable to add this evidence to the case.");
  }
}