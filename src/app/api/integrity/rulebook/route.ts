import { NextResponse } from "next/server";
import { z } from "zod";
import { paginationMetadata, paginationSchema } from "@/lib/api/pagination";
import { apiError, logServerError } from "@/lib/api/responses";
import {
  requireIntegrityInvestigator,
  requireIntegrityManagerOrGuest,
} from "@/lib/auth/server";
import { mongoListRules } from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { listRules } from "@/lib/db/queries/integrity/05-rulebook/rulebook";

export const runtime = "nodejs";
const listSchema = paginationSchema.extend({ q: z.string().trim().max(100).optional(), category: z.string().trim().max(50).optional(), sort: z.enum(["clause", "id", "category"]).default("clause") });

export async function GET(request: Request) {
  const manager = await requireIntegrityManagerOrGuest();
  const investigator = await requireIntegrityInvestigator();

  if (!manager && !investigator) {
    return apiError("Integrity access is required.", 403);
  }

  const parsed = listSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return apiError("Invalid rulebook filters.", 400);
  if (manager?.role === "guest" && !investigator) {
    return NextResponse.json({ data: [], pagination: paginationMetadata(parsed.data.page, parsed.data.pageSize, 0) });
  }

  try {
    const result = await readWithFailover({
      label: "integrity.rulebook.list",
      oracle: (connection) => listRules(connection, parsed.data),
      mongo: (db) => mongoListRules(db, parsed.data),
    });
    return NextResponse.json({ data: result.data, pagination: paginationMetadata(parsed.data.page, parsed.data.pageSize, result.totalItems) });
  } catch (error) {
    logServerError("rulebook registry", error);
    return apiError("Unable to load the rulebook.");
  }
}
