import { NextResponse } from "next/server";
import oracledb from "oracledb";

import { apiError, logServerError } from "@/lib/api/responses";
import { requireServerSession } from "@/lib/auth/server";
import {
  getFailoverCoordinator,
  getSharedMongoStore,
  getSharedOracleStore,
  isFailoverEnabled,
} from "@/lib/db/failover";
import { queryRows, withOracleConnection } from "@/lib/db/oracle";

export const runtime = "nodejs";

type HealthRow = {
  SESSION_USER: string;
  CONTAINER_NAME: string;
};

const healthSql = `
  SELECT SYS_CONTEXT('USERENV', 'SESSION_USER') AS session_user,
         SYS_CONTEXT('USERENV', 'CON_NAME') AS container_name
  FROM dual
`;

export async function GET() {
  if (!isFailoverEnabled()) {
    try {
      const health = await withOracleConnection(async (connection) => {
        const [row] = await queryRows<HealthRow>(connection, healthSql);
        return row;
      });

      if (!health) return apiError("Database health information is unavailable.", 503);

      return NextResponse.json({
        data: {
          status: "ok",
          sessionUser: health.SESSION_USER,
          containerName: health.CONTAINER_NAME,
        },
      });
    } catch (error) {
      logServerError("database health check failed", error);
      return apiError("Database connection is unavailable.", 503);
    }
  }

  try {
    const coordinator = await getFailoverCoordinator();
    const oracleState = await coordinator.health.check("oracle");
    const mongoState = await coordinator.health.check("mongo");

    if (oracleState !== "up" && mongoState !== "up") {
      return NextResponse.json(
        {
          error: "Neither Oracle 19c nor MongoDB is reachable.",
          data: {
            status: "unavailable",
            activeReadTarget: null,
            failover: coordinator.getStatus(),
          },
        },
        { status: 503 },
      );
    }

    const result = await coordinator.read<{
      engine: "oracle" | "mongo";
      sessionUser: string | null;
      containerName: string | null;
    }>({
      label: "health.database",
      oracle: () =>
        getSharedOracleStore().withConnection(async (connection) => {
          const res = await connection.execute<HealthRow>(healthSql, {}, { outFormat: oracledb.OUT_FORMAT_OBJECT });
          const row = res.rows?.[0];
          return {
            engine: "oracle" as const,
            sessionUser: row?.SESSION_USER ?? null,
            containerName: row?.CONTAINER_NAME ?? null,
          };
        }, coordinator.config.health.timeoutMs),
      mongo: async () => {
        const db = await getSharedMongoStore(coordinator.config).getDb();
        await db.command({ ping: 1 });
        return {
          engine: "mongo" as const,
          sessionUser: null,
          containerName: coordinator.config.mongo.dbName,
        };
      },
    });

    const degraded = oracleState !== "up" || mongoState !== "up";
    return NextResponse.json({
      data: {
        status: degraded ? "degraded" : "ok",
        activeReadTarget: result.source,
        sessionUser: result.data.sessionUser,
        containerName: result.data.containerName,
        failover: coordinator.getStatus(),
      },
    });
  } catch (error) {
    logServerError("failover database health check failed", error);
    return apiError("Database connection is unavailable.", 503);
  }
}

export async function POST() {
  if (!isFailoverEnabled()) {
    return apiError("Dual-database failover is disabled.", 400);
  }
  const session = await requireServerSession(["super-admin", "board-admin"]);
  if (!session) return apiError("You are not authorized to trigger deferred sync.", 403);

  try {
    const coordinator = await getFailoverCoordinator();
    const report = await coordinator.syncNow();
    return NextResponse.json({
      data: {
        sync: report,
        failover: coordinator.getStatus(),
      },
    });
  } catch (error) {
    logServerError("manual failover sync failed", error);
    return apiError("Unable to complete deferred sync.");
  }
}
