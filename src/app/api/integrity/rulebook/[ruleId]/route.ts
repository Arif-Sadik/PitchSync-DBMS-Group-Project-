import { NextResponse } from "next/server";

import { apiError, logServerError } from "@/lib/api/responses";
import {
  requireIntegrityInvestigator,
  requireIntegrityManagerOrGuest,
} from "@/lib/auth/server";
import { mongoFindRuleById } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { findRuleById } from "@/lib/db/queries/integrity/05-rulebook/rulebook";

export const runtime = "nodejs";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ ruleId: string }> },
) {
  const { ruleId } = await params;
  if (!/^\d+$/.test(ruleId)) {
    return apiError("Invalid rule reference.", 400);
  }

  const manager = await requireIntegrityManagerOrGuest();
  const investigator = await requireIntegrityInvestigator();

  if (!manager && !investigator) {
    return apiError("Integrity access is required.", 403);
  }

  if (manager?.role === "guest" && !investigator) {
    return apiError("Rulebook record not found.", 404);
  }

  try {
    const data = await readWithFailover({
      label: `integrity.rulebook.find(${ruleId})`,
      oracle: (connection) => findRuleById(connection, Number(ruleId)),
      mongo: (db) => mongoFindRuleById(db, Number(ruleId)),
    });

    if (!data) {
      return apiError(
        "Rulebook record not found.",
        404,
      );
    }

    return NextResponse.json({ data });
  } catch (error) {
    logServerError("rulebook detail", error);
    return apiError(
      "Unable to load this rulebook record.",
    );
  }
}
