import { NextResponse } from "next/server";
import { apiError, logServerError } from "@/lib/api/responses";
import { isGuestSession } from "@/lib/auth/server";
import { mongoFindTeamById } from "@/lib/db/failover/mongo-core-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { findTeamById } from "@/lib/db/queries/teams";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ teamId: string }> }) {
  const { teamId } = await params;
  if (!/^\d+$/.test(teamId)) return apiError("Invalid team reference.", 400);
  if (await isGuestSession()) return apiError("Team record not found.", 404);
  try {
    const data = await readWithFailover({
      label: `teams.find(${teamId})`,
      oracle: (connection) => findTeamById(connection, Number(teamId)),
      mongo: (db) => mongoFindTeamById(db, Number(teamId)),
    });
    if (!data) return apiError("Team record not found.", 404);
    return NextResponse.json({ data });
  } catch (error) {
    logServerError("team detail", error);
    return apiError("Unable to load this team record.");
  }
}
