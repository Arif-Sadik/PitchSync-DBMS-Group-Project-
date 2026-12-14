import { NextResponse } from "next/server";
import { apiError, logServerError } from "@/lib/api/responses";
import { isGuestSession } from "@/lib/auth/server";
import { mongoFindTournamentById } from "@/lib/db/failover/mongo-core-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { findTournamentById } from "@/lib/db/queries/tournaments";

export const runtime = "nodejs";

export async function GET(_request: Request, { params }: { params: Promise<{ tournamentId: string }> }) {
  const { tournamentId } = await params;
  if (!/^\d+$/.test(tournamentId)) return apiError("Invalid tournament reference.", 400);
  if (await isGuestSession()) return apiError("Tournament record not found.", 404);
  try {
    const data = await readWithFailover({
      label: `tournaments.find(${tournamentId})`,
      oracle: (connection) => findTournamentById(connection, Number(tournamentId)),
      mongo: (db) => mongoFindTournamentById(db, Number(tournamentId)),
    });
    if (!data) return apiError("Tournament record not found.", 404);
    return NextResponse.json({ data });
  } catch (error) {
    logServerError("tournament detail", error);
    return apiError("Unable to load this tournament record.");
  }
}
