import { NextResponse } from "next/server";
import { apiError, logServerError } from "@/lib/api/responses";
import { isGuestSession } from "@/lib/auth/server";
import { mongoFindPlayerPerformance } from "@/lib/db/failover/mongo-core-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { findPlayerPerformance } from "@/lib/db/queries/performance";

export const runtime = "nodejs";
export async function GET(_request: Request, { params }: { params: Promise<{ playerId: string }> }) {
  const { playerId } = await params;
  if (!/^\d+$/.test(playerId)) return apiError("Invalid player reference.", 400);
  if (await isGuestSession()) return apiError("Player performance record not found.", 404);
  try {
    const data = await readWithFailover({
      label: `performance.find(${playerId})`,
      oracle: (connection) => findPlayerPerformance(connection, Number(playerId)),
      mongo: (db) => mongoFindPlayerPerformance(db, Number(playerId)),
    });
    if (!data) return apiError("Player performance record not found.", 404);
    return NextResponse.json({ data });
  } catch (error) {
    logServerError("player performance detail", error);
    return apiError("Unable to load this performance record.");
  }
}
