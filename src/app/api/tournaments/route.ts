import { NextResponse } from "next/server";
import { z } from "zod";
import { paginationMetadata, paginationSchema } from "@/lib/api/pagination";
import { apiError, logServerError } from "@/lib/api/responses";
import { isGuestSession } from "@/lib/auth/server";
import { mongoListTournaments } from "@/lib/db/failover/mongo-core-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { listTournaments } from "@/lib/db/queries/tournaments";

export const runtime = "nodejs";

const listSchema = paginationSchema.extend({ q: z.string().trim().max(100).optional(), tier: z.string().trim().max(20).optional(), sort: z.enum(["name", "id", "season"]).default("season") });

export async function GET(request: Request) {
  const parsed = listSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return apiError("Invalid tournament registry filters.", 400);
  if (await isGuestSession()) {
    return NextResponse.json({ data: [], pagination: paginationMetadata(parsed.data.page, parsed.data.pageSize, 0) });
  }
  try {
    const result = await readWithFailover({
      label: "tournaments.list",
      oracle: (connection) => listTournaments(connection, parsed.data),
      mongo: (db) => mongoListTournaments(db, parsed.data),
    });
    return NextResponse.json({ data: result.data, pagination: paginationMetadata(parsed.data.page, parsed.data.pageSize, result.totalItems) });
  } catch (error) {
    logServerError("tournament registry", error);
    return apiError("Unable to load the tournament registry.");
  }
}
