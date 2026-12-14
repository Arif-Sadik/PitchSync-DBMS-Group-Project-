import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireIntegrityManager } from "@/lib/auth/server";
import { removePlayerFromCaseWithFailover } from "@/lib/db/failover/integrity-repository";

export const runtime = "nodejs";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ caseId: string; playerId: string }> },
) {
  const session = await requireIntegrityManager();

  if (!session) {
    return apiError("Integrity Manager access is required.", 403);
  }

  const { caseId, playerId } = await params;

  if (!/^\d+$/.test(caseId) || !/^\d+$/.test(playerId)) {
    return apiError("Invalid case or player reference.", 400);
  }

  try {
    await removePlayerFromCaseWithFailover(Number(caseId), Number(playerId));

    return NextResponse.json({ data: { removed: true } });
  } catch (error) {
    logServerError("integrity remove case player", error);
    return apiError("Unable to remove this player from the case.");
  }
}