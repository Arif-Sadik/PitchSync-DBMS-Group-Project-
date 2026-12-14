import { NextResponse } from "next/server";
import { z } from "zod";
import { paginationMetadata, paginationSchema } from "@/lib/api/pagination";
import { apiError, logServerError } from "@/lib/api/responses";
import { isGuestSession } from "@/lib/auth/server";
import { mongoListPlayerPerformance } from "@/lib/db/failover/mongo-core-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { listPlayerPerformance } from "@/lib/db/queries/performance";

export const runtime = "nodejs";
const listSchema = paginationSchema.extend({ q: z.string().trim().max(100).optional(), tier: z.string().trim().max(20).optional(), format: z.string().trim().max(20).optional(), sort: z.enum(["name", "matches", "id"]).default("name") });
export async function GET(request: Request) {
  const parsed = listSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return apiError("Invalid performance registry filters.", 400);
  if (await isGuestSession()) {
    return NextResponse.json({ data: [], pagination: paginationMetadata(parsed.data.page, parsed.data.pageSize, 0) });
  }
  try {
    const result = await readWithFailover({
      label: "performance.list",
      oracle: (connection) => listPlayerPerformance(connection, parsed.data),
      mongo: (db) => mongoListPlayerPerformance(db, parsed.data),
    });
    return NextResponse.json({ data: result.data, pagination: paginationMetadata(parsed.data.page, parsed.data.pageSize, result.totalItems) });
  } catch (error) {
    logServerError("player performance registry", error);
    return apiError("Unable to load player performance records.");
  }
}
