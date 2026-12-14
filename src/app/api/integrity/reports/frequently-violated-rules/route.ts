import { NextResponse } from "next/server";
import { z } from "zod";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireIntegrityManagerOrGuest } from "@/lib/auth/server";
import { mongoGetFrequentlyViolatedRules } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import {
  getFrequentlyViolatedRules,
} from "@/lib/db/queries/integrity/06-reports/reports";

export const runtime = "nodejs";

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const querySchema = z.object({
  minimum_cases: z.coerce.number().int().min(1).optional(),
  from_date: dateSchema.optional(),
  to_date: dateSchema.optional(),
});

export async function GET(request: Request) {
  const session = await requireIntegrityManagerOrGuest();

  if (!session) {
    return apiError(
      "Integrity Manager access is required.",
      403,
    );
  }

  const parsed = querySchema.safeParse(
    Object.fromEntries(new URL(request.url).searchParams),
  );

  if (!parsed.success) {
    return apiError("Invalid report filters.", 400);
  }

  if (session.role === "guest") {
    return NextResponse.json({ data: [] });
  }

  const filterInput = {
    minimumCases: parsed.data.minimum_cases,
    fromDate: parsed.data.from_date,
    toDate: parsed.data.to_date,
  };

  try {
    const rules = await readWithFailover({
      label: "integrity.reports.frequentlyViolatedRules",
      oracle: (connection) => getFrequentlyViolatedRules(connection, filterInput),
      mongo: (db) => mongoGetFrequentlyViolatedRules(db, filterInput),
    });

    return NextResponse.json({ data: rules });
  } catch (error) {
    logServerError(
      "frequently violated rules report",
      error,
    );
    return apiError(
      "Unable to load frequently violated rules.",
    );
  }
}
