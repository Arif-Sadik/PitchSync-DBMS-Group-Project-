import { NextResponse } from "next/server";
import { z } from "zod";
import { paginationMetadata, paginationSchema } from "@/lib/api/pagination";
import { apiError, logServerError } from "@/lib/api/responses";
import { isGuestSession } from "@/lib/auth/server";
import { mongoListTeams } from "@/lib/db/failover/mongo-core-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { listTeams } from "@/lib/db/queries/teams";

export const runtime = "nodejs";

const teamListSchema = paginationSchema.extend({
  q: z.string().trim().max(100).optional(),
  ownership: z.enum(["franchise", "board"]).optional(),
  sort: z.enum(["name", "id", "category"]).default("name"),
});

export async function GET(request: Request) {
  const parsed = teamListSchema.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!parsed.success) return apiError("Invalid team registry filters.", 400);
  if (await isGuestSession()) {
    return NextResponse.json({ data: [], pagination: paginationMetadata(parsed.data.page, parsed.data.pageSize, 0) });
  }
  try {
    const result = await readWithFailover({
      label: "teams.list",
      oracle: (connection) => listTeams(connection, parsed.data),
      mongo: (db) => mongoListTeams(db, parsed.data),
    });
    return NextResponse.json({ data: result.data, pagination: paginationMetadata(parsed.data.page, parsed.data.pageSize, result.totalItems) });
  } catch (error) {
    logServerError("team registry", error);
    return apiError("Unable to load the team registry.");
  }
}
