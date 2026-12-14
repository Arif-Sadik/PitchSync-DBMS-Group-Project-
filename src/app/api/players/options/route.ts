import { NextResponse } from "next/server";
import { apiError, logServerError } from "@/lib/api/responses";
import { isGuestSession } from "@/lib/auth/server";
import { listPlayerTeamOptionsWithFailover } from "@/lib/db/failover/players-repository";

export const runtime = "nodejs";

export async function GET() {
  if (await isGuestSession()) {
    return NextResponse.json({ data: [] });
  }
  try {
    const data = await listPlayerTeamOptionsWithFailover();
    return NextResponse.json({ data });
  } catch (error) {
    logServerError("player filter options", error);
    return apiError("Unable to load player filter options.");
  }
}
