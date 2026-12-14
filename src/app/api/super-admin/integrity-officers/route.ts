import { NextResponse } from "next/server";

import {
  apiError,
  logServerError,
} from "@/lib/api/responses";
import { requireServerSession } from "@/lib/auth/server";
import {
  mongoListAssignableInvestigators,
  mongoListIntegrityOfficers,
} from "@/lib/db/failover/mongo-integrity-readers";
import { readWithFailover } from "@/lib/db/failover/route-helper";
import {
  listAssignableInvestigators,
} from "@/lib/db/queries/integrity/07-access/assignable-investigators";
import { listIntegrityOfficers } from "@/lib/db/queries/integrity/07-access/integrity-access";

export const runtime = "nodejs";

export async function GET() {
  const session = await requireServerSession([
    "super-admin",
    "guest",
  ]);

  if (!session) {
    return apiError(
      "Super Administrator access is required.",
      403,
    );
  }

  if (session.role === "guest") {
    return NextResponse.json({
      data: [],
      assignableInvestigators: [],
    });
  }

  try {
    const result = await readWithFailover({
      label: "superAdmin.integrityOfficers",
      oracle: async (connection) => {
        const officers = await listIntegrityOfficers(connection);
        const assignableInvestigators = await listAssignableInvestigators(connection);
        return { officers, assignableInvestigators };
      },
      mongo: async (db) => {
        const [officers, assignableInvestigators] = await Promise.all([
          mongoListIntegrityOfficers(db),
          mongoListAssignableInvestigators(db),
        ]);
        return { officers, assignableInvestigators };
      },
    });

    return NextResponse.json({
      data: result.officers,
      assignableInvestigators:
        result.assignableInvestigators,
    });
  } catch (error) {
    logServerError(
      "load integrity officers",
      error,
    );

    return apiError(
      "Unable to load Integrity Officers.",
    );
  }
}