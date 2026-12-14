import { NextResponse } from "next/server";
import { apiError, logServerError } from "@/lib/api/responses";
import { requireServerSession } from "@/lib/auth/server";
import { mongoGetDashboardOverview } from "@/lib/db/failover/mongo-core-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import { getDashboardOverview } from "@/lib/db/queries/dashboard";

export const runtime = "nodejs";

export async function GET() {
  const session = await requireServerSession();
  if (!session) return apiError("Authentication required.", 401);
  if (session.role === "guest") {
    return NextResponse.json({
      data: {
        metricValues: [0, 0, 0, 0],
        primaryRows: [],
        secondaryRows: [],
        tertiaryRows: [],
      },
    });
  }
  try {
    const personId = Number(session.personId);
    const data = await readWithFailover({
      label: `dashboard.overview(${session.role})`,
      oracle: (connection) => getDashboardOverview(connection, session.role, personId),
      mongo: (db) => mongoGetDashboardOverview(db, session.role, personId),
    });
    return NextResponse.json({ data });
  } catch (error) {
    logServerError("dashboard overview", error);
    return apiError("Unable to load the dashboard overview.");
  }
}
