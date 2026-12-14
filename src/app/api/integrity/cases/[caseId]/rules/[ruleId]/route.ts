import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import { getServerSession } from "@/lib/auth/server";
import {
  requireAssignedInvestigatorWithFailover,
  unlinkRuleFromCaseWithFailover,
} from "@/lib/db/failover/integrity-repository";

export const runtime = "nodejs";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ caseId: string; ruleId: string }> },
) {
  const session = await getServerSession();
  const { caseId, ruleId } = await params;

  if (!/^\d+$/.test(caseId) || !/^\d+$/.test(ruleId)) {
    return apiError("Invalid case or rule reference.", 400);
  }

  try {
    const numericCaseId = Number(caseId);
    const officer = await requireAssignedInvestigatorWithFailover(session, numericCaseId);
    if (!officer) {
      return apiError("You are not authorized to modify this case.", 403);
    }

    await unlinkRuleFromCaseWithFailover(numericCaseId, Number(ruleId));

    return NextResponse.json({ data: { removed: true } });
  } catch (error) {
    logServerError("integrity unlink case rule", error);
    return apiError("Unable to unlink this rule from the case.");
  }
}